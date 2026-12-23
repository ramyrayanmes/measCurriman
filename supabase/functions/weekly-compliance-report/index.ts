// supabase/functions/weekly-compliance-report/index.ts
//
// Weekly report, per course (department + grade):
//   - which assigned teachers submitted a weekly lesson plan covering the
//     Sunday-Thursday week,
//   - retroactive submissions (plans created during the report week whose
//     dates fall in an earlier week),
//   - named curriculum versions saved during the week.
//
// Recipients: stage heads (their stage), heads of department (their courses),
// and meas.curricula@mes.edu.eg (everything). Inactive users are skipped.
//
// Two ways to call it:
//   1. Cron:  header  x-cron-secret: <CRON_SECRET>   (always sends for real unless body.mode = "test")
//   2. Admin or reviewer: login token, body { mode: "preview" | "test" | "send", week_start?: "YYYY-MM-DD" }
//        preview = return the report as JSON, send nothing
//        test    = deliver test emails only to the caller
//        send    = admins send to reviewers and the central address; heads send
//                  only their scoped report to themselves
//
// Deploy with:  supabase functions deploy weekly-compliance-report --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { isCourseInReviewScope, teacherCompliance } from "./compliance.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUMMARY_ADDRESS = "meas.curricula@mes.edu.eg";
const TZ = "Africa/Cairo";

// ---------------- date helpers (dates are 'YYYY-MM-DD' strings) ----------------

function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayOfWeek(dateStr: string): number {
  return new Date(dateStr + "T00:00:00Z").getUTCDay(); // 0 = Sunday
}

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

// The most recent Sunday whose Thursday has already passed.
function defaultWeekStart(): string {
  const today = cairoToday();
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, -i);
    if (dayOfWeek(d) === 0 && addDays(d, 4) <= today) return d;
  }
  return addDays(today, -6);
}

// The instant (ISO, UTC) that is 00:00 Cairo time on the given date,
// accounting for Egypt's daylight saving offset on that date.
function cairoMidnightUtc(dateStr: string): string {
  const probe = new Date(dateStr + "T12:00:00Z");
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(probe);
  const raw = parts.find(p => p.type === "timeZoneName")?.value ?? "GMT+02:00";
  const m = raw.match(/GMT([+-])(\d{2}):(\d{2})/);
  const offset = m ? `${m[1]}${m[2]}:${m[3]}` : "+02:00";
  return new Date(`${dateStr}T00:00:00${offset}`).toISOString();
}

function fmtDate(dateStr: string): string {
  return new Date(dateStr + "T00:00:00Z").toLocaleDateString("en-GB", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
}

function fmtCreated(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
}

// Short, plain-ASCII range for email subjects.
function shortRange(start: string, end: string): string {
  const a = new Date(start + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
  const b = new Date(end + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return `${a} - ${b}`;
}

function asciiOnly(s: string): string {
  return s.replace(/[\u2012-\u2015]/g, "-").replace(/[^\x20-\x7E]/g, "");
}

// The mail library mangles any line that ends in whitespace (it shows up as a
// stray "=20" in the email). So strip formatting whitespace out of the HTML
// before sending, and trim trailing spaces from the plain-text version.
function compactHtml(h: string): string {
  return h.replace(/\n\s*/g, "");
}

function cleanText(t: string): string {
  return t.replace(/[ \t]+$/gm, "");
}

function esc(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------------- report building ----------------

async function fetchAll(query: any) {
  const rows: any[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await query.range(start, start + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

async function buildReport(admin: any, weekStart: string, scope: { role: string; userId: string } | null) {
  const weekEnd = addDays(weekStart, 4); // Thursday
  const createdFrom = cairoMidnightUtc(weekStart);
  const createdTo = cairoMidnightUtc(addDays(weekStart, 7));

  const [allCourses, assigns, profiles] = await Promise.all([
    fetchAll(admin.from("courses")
      .select("id, name, stage, departments(name, sort_order), grades(name, sort_order)")
      .is("archived_at", null).order("id")),
    fetchAll(admin.from("course_assignments").select("user_id, course_id, kind")
      .order("course_id").order("user_id").order("kind")),
    fetchAll(admin.from("profiles").select("id, full_name, email, role, active").order("id")),
  ]);
  const courses = scope ? allCourses.filter((c: any) => isCourseInReviewScope(c, scope, assigns)) : allCourses;

  const profileById = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));
  const isActive = (id: string) => profileById.get(id)?.active !== false;

  const planCols = "id, course_id, teacher_id, week_number, semester, date_from, date_to, created_at";

  // Plans whose date range overlaps the Sunday-Thursday week
  const weekPlans = await fetchAll(admin
    .from("weekly_plans").select(planCols)
    .lte("date_from", weekEnd).gte("date_to", weekStart).order("id"));

  // Retroactive: created during the report week, but dates entirely before it
  const retroPlans = await fetchAll(admin
    .from("weekly_plans").select(planCols)
    .gte("created_at", createdFrom).lt("created_at", createdTo)
    .lt("date_to", weekStart).order("id"));

  // Named versions saved during the report week
  const weekVersions = await fetchAll(admin
    .from("curriculum_versions")
    .select("course_id, version_number, name, author_id, change_summary, created_at")
    .gte("created_at", createdFrom).lt("created_at", createdTo)
    .order("created_at").order("id"));

  const person = (id: string) => {
    const p = profileById.get(id);
    return { id, name: p?.full_name || p?.email || "(unknown)", email: p?.email ?? "" };
  };

  const sorted = [...(courses ?? [])].sort((a: any, b: any) =>
    (a.departments?.sort_order ?? 0) - (b.departments?.sort_order ?? 0) ||
    String(a.departments?.name ?? "").localeCompare(String(b.departments?.name ?? "")) ||
    (a.grades?.sort_order ?? 0) - (b.grades?.sort_order ?? 0));

  const reports = sorted.map((c: any) => {
    const title = `${c.departments?.name ?? ""} - ${c.grades?.name ?? c.name ?? ""}`;
    const forCourse = (kind: string) =>
      (assigns ?? []).filter((a: any) => a.course_id === c.id && a.kind === kind && isActive(a.user_id));

    const teachers = forCourse("teacher").map((a: any) => {
      const plans = (weekPlans ?? []).filter((w: any) => w.course_id === c.id && w.teacher_id === a.user_id);
      return {
        ...person(a.user_id),
        submitted: plans.length > 0,
        plans: plans.map((w: any) => ({
          week_number: w.week_number, semester: w.semester, date_from: w.date_from, date_to: w.date_to, course_title: title,
        })),
      };
    });

    const retroactive = (retroPlans ?? [])
      .filter((w: any) => w.course_id === c.id)
      .map((w: any) => ({
        teacher: person(w.teacher_id).name,
        week_number: w.week_number, semester: w.semester,
        date_from: w.date_from, date_to: w.date_to,
        created_at: w.created_at,
      }));

    const versions = (weekVersions ?? [])
      .filter((v: any) => v.course_id === c.id)
      .map((v: any) => ({
        version_number: v.version_number, name: v.name, author: person(v.author_id).name,
        created_at: v.created_at, changed: v.change_summary ?? [],
      }));

    // Reviewers: the stage head(s) plus heads of this department/grade
    const headIds = new Set<string>();
    for (const p of profiles ?? []) {
      if (p.active !== false && p.role === `head_${c.stage}`) headIds.add(p.id);
    }
    for (const a of forCourse("dept_head")) headIds.add(a.user_id);

    return {
      course_id: c.id, title, stage: c.stage,
      heads: [...headIds].map(person), teachers, retroactive, versions,
      course_plans: (weekPlans ?? []).filter((w: any) => w.course_id === c.id)
        .map((w: any) => ({
          teacher_id: w.teacher_id, course_title: title, week_number: w.week_number,
          semester: w.semester, date_from: w.date_from, date_to: w.date_to,
        })),
    };
  }).filter((r: any) => r.teachers.length > 0 || r.retroactive.length > 0 || r.versions.length > 0 || r.course_plans.length > 0);

  return { weekEnd, reports };
}

// ---------------- rendering ----------------

function planLabel(p: any): string {
  return `${p.course_title ? `${p.course_title}: ` : ""}Week ${p.week_number} (Sem ${p.semester}): ${p.date_from} to ${p.date_to}`;
}

function versionLabel(v: any): string {
  return `v${v.version_number} "${v.name}" by ${v.author}, ${fmtCreated(v.created_at)}`;
}

function renderCourseHtml(r: any, showHeads: boolean): string {
  const submittedCount = r.teachers.filter((t: any) => t.submitted).length;
  const rows = r.teachers.map((t: any) => `
    <tr>
      <td>${esc(t.name)}</td>
      <td style="color:${t.submitted ? "#16a34a" : "#dc2626"}">${t.submitted ? "&#10003; Submitted" : "&#10007; Not submitted"}</td>
      <td>${t.submitted ? t.plans.map((p: any) => esc(planLabel(p))).join("<br>") : "-"}</td>
    </tr>`).join("");

  const heads = showHeads
    ? `<p style="color:#666;margin:2px 0 8px">Reviewer(s): ${r.heads.length ? r.heads.map((h: any) => esc(h.name)).join(", ") : "none assigned"}</p>`
    : "";

  const retro = r.retroactive.length
    ? `<p style="margin:12px 0 4px"><strong>Retroactive submissions</strong> (created this week for earlier weeks):</p>
       <ul style="margin:0">${r.retroactive.map((x: any) =>
         `<li>${esc(x.teacher)} - ${esc(planLabel(x))} - created ${esc(fmtCreated(x.created_at))}</li>`).join("")}</ul>`
    : "";

  const versions = r.versions.length
    ? `<p style="margin:12px 0 4px"><strong>Curriculum versions saved this week</strong></p>
       <ul style="margin:0">${r.versions.map((v: any) => `<li>${esc(versionLabel(v))}</li>`).join("")}</ul>`
    : "";

  const table = r.teachers.length
    ? `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-size:14px">
         <tr style="background:#f3f4f6"><th align="left">Teacher</th><th align="left">Status</th><th align="left">Plan(s) covering this week</th></tr>
         ${rows}
       </table>`
    : `<p style="color:#666">No teachers assigned to this course.</p>`;

  return `<h3 style="margin:20px 0 4px">${esc(r.title)} - ${submittedCount} of ${r.teachers.length} submitted</h3>
    ${heads}${table}${retro}${versions}`;
}

function renderCourseText(r: any, showHeads: boolean): string {
  const submittedCount = r.teachers.filter((t: any) => t.submitted).length;
  const lines = [`${r.title} - ${submittedCount} of ${r.teachers.length} submitted`];
  if (showHeads) lines.push(`  Reviewer(s): ${r.heads.length ? r.heads.map((h: any) => h.name).join(", ") : "none assigned"}`);
  for (const t of r.teachers) {
    lines.push(`  ${t.submitted ? "[x]" : "[ ]"} ${t.name}${t.submitted ? " - " + t.plans.map(planLabel).join("; ") : " - not submitted"}`);
  }
  if (r.retroactive.length) {
    lines.push("  Retroactive submissions (created this week for earlier weeks):");
    for (const x of r.retroactive) lines.push(`    - ${x.teacher} - ${planLabel(x)} - created ${fmtCreated(x.created_at)}`);
  }
  if (r.versions.length) {
    lines.push("  Curriculum versions saved this week:");
    for (const v of r.versions) lines.push(`    - ${versionLabel(v)}`);
  }
  return lines.join("\n");
}

function planEmails(reports: any[], weekStart: string, weekEnd: string, scoped = false) {
  const label = `${fmtDate(weekStart)} - ${fmtDate(weekEnd)}`;
  const subject = `CurriMan weekly report: ${shortRange(weekStart, weekEnd)}`;
  const wrap = (intro: string, body: string) =>
    `<div style="font-family:Arial,sans-serif">
       <p style="margin:0;font-size:13px;font-weight:bold;color:#1a56db">CurriMan</p>
       <h2 style="margin-bottom:4px">Weekly lesson plan and curriculum report</h2>
       <p style="color:#666;margin-top:0">${esc(label)} (Sunday-Thursday). ${esc(intro)}</p>
       ${body}
     </div>`;

  const emails: any[] = [];

  // One email per reviewer, covering all of their courses
  const byHead = new Map<string, { name: string; email: string; reports: any[] }>();
  for (const r of reports) {
    for (const h of r.heads) {
      if (!h.email) continue;
      const entry = byHead.get(h.id) ?? { name: h.name, email: h.email, reports: [] };
      entry.reports.push(r);
      byHead.set(h.id, entry);
    }
  }
  for (const h of byHead.values()) {
    const scopedReports = teacherCompliance(h.reports);
    emails.push({
      to: h.email,
      subject,
      subjects_count: h.reports.length,
      html: wrap("One plan within your scope counts per teacher.", scopedReports.map(r => renderCourseHtml(r, false)).join("")),
      text: `CurriMan - Weekly report - ${label}\nOne plan within your scope counts per teacher.\n\n` + scopedReports.map(r => renderCourseText(r, false)).join("\n\n"),
    });
  }

  // One consolidated email for meas.curricula
  if (reports.length > 0) {
    const allReports = teacherCompliance(reports);
    emails.push({
      to: SUMMARY_ADDRESS,
      subject: `${subject} (${scoped ? "your courses" : "all courses"})`,
      subjects_count: reports.length,
      html: wrap(scoped ? "Your courses; one plan within your scope counts per teacher." : "Consolidated report; one plan in the school counts per teacher.", allReports.map(r => renderCourseHtml(r, true)).join("")),
      text: `CurriMan - Weekly report - ${label} (${scoped ? "your courses" : "all courses"})\nOne plan in this scope counts per teacher.\n\n` + allReports.map(r => renderCourseText(r, true)).join("\n\n"),
    });
  }

  return emails;
}

// ---------------- handler ----------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Use POST" }), { status: 405, headers: corsHeaders });
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return new Response(JSON.stringify({ error: "Request body must be valid JSON" }), { status: 400, headers: corsHeaders });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return new Response(JSON.stringify({ error: "Request body must be a JSON object" }), { status: 400, headers: corsHeaders });
    }
    const mode: string = body.mode ?? "send";
    let testRecipient: string | null = null;
    let scope: { role: string; userId: string } | null = null;
    let scheduled = false;

    const cronSecret = Deno.env.get("CRON_SECRET");
    const providedSecret = req.headers.get("x-cron-secret");

    if (cronSecret && providedSecret && providedSecret === cronSecret) {
      // Scheduled/cron path
      scheduled = mode === "send";
      testRecipient = body.test_recipient ?? null;
    } else {
      // Admin path
      const authHeader = req.headers.get("Authorization") ?? "";
      const userClient = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } }
      );
      const { data: { user }, error: userError } = await userClient.auth.getUser();
      if (userError || !user) {
        return new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401, headers: corsHeaders });
      }
      const { data: profile, error: profileError } = await userClient.from("profiles").select("role, email, active").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (!profile.active) {
        return new Response(JSON.stringify({ error: "Account is inactive" }), { status: 403, headers: corsHeaders });
      }
      if (profile.role !== "admin") {
        const { data: assignments, error: assignmentError } = await userClient.from("course_assignments")
          .select("course_id").eq("user_id", user.id).eq("kind", "dept_head").limit(1);
        if (assignmentError) throw assignmentError;
        if (!["head_kindergarten", "head_elementary", "head_middle", "head_high", "head_department"].includes(profile.role) && !assignments.length) {
          return new Response(JSON.stringify({ error: "Only reviewers may run this report" }), { status: 403, headers: corsHeaders });
        }
        scope = { role: profile.role, userId: user.id };
      }
      testRecipient = profile.email ?? user.email ?? null;
    }

    if (!["preview", "test", "send"].includes(mode)) {
      return new Response(JSON.stringify({ error: "mode must be preview, test, or send" }), { status: 400, headers: corsHeaders });
    }
    if ((mode === "test" || scope) && !testRecipient) {
      return new Response(JSON.stringify({ error: "This mode needs an email recipient" }), { status: 400, headers: corsHeaders });
    }

    const weekStart: string = body.week_start ?? defaultWeekStart();
    const date = new Date(`${weekStart}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== weekStart || dayOfWeek(weekStart) !== 0) {
      return new Response(JSON.stringify({ error: "week_start must be a Sunday, formatted YYYY-MM-DD" }), { status: 400, headers: corsHeaders });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    if (scheduled) {
      const { data: settings, error: settingsError } = await admin.from("notification_settings")
        .select("automatic_enabled").eq("id", true).single();
      if (settingsError) throw settingsError;
      if (!settings.automatic_enabled) {
        return new Response(JSON.stringify({ skipped: "automatic notifications paused" }), { status: 200, headers: corsHeaders });
      }
    }

    const { weekEnd, reports } = await buildReport(admin, weekStart, scope);
    const planned = planEmails(reports, weekStart, weekEnd, Boolean(scope));
    const emails = scope
      ? planned.filter(e => e.to === SUMMARY_ADDRESS).map(e => ({ ...e, to: testRecipient }))
      : planned;

    if (mode === "preview") {
      return new Response(
        JSON.stringify({
          week_start: weekStart, week_end: weekEnd, courses: teacherCompliance(reports),
          emails: emails.map(e => ({ to: e.to, subject: e.subject, subjects_count: e.subjects_count })),
        }),
        { status: 200, headers: corsHeaders }
      );
    }

    if (emails.length === 0) {
      return new Response(
        JSON.stringify({ week_start: weekStart, week_end: weekEnd, mode, courses: teacherCompliance(reports), emails: [] }),
        { status: 200, headers: corsHeaders }
      );
    }

    const client = new SMTPClient({
      connection: {
        hostname: "smtp.gmail.com",
        port: 465,
        tls: true,
        auth: {
          username: Deno.env.get("GMAIL_ADDRESS")!,
          password: Deno.env.get("GMAIL_APP_PASSWORD")!,
        },
      },
    });

    const sent: any[] = [];
    for (const e of emails) {
      const actualTo = mode === "test" ? testRecipient! : e.to;
      const subject = asciiOnly(mode === "test" ? `[TEST] ${e.subject}` : e.subject);
      const rawHtml = mode === "test"
        ? `<p style="background:#fef9c3;padding:8px;font-family:Arial,sans-serif"><strong>TEST EMAIL</strong> - this would normally have been sent to: ${esc(e.to)}</p>${e.html}`
        : e.html;
      const rawText = mode === "test"
        ? `*** TEST EMAIL - this would normally have been sent to: ${e.to} ***\n\n${e.text}`
        : e.text;
      const html = compactHtml(rawHtml);
      const text = cleanText(rawText);
      try {
        await client.send({ from: Deno.env.get("GMAIL_ADDRESS")!, to: actualTo, subject, content: text, html });
        sent.push({ to: e.to, delivered_to: actualTo, status: "sent", subjects_count: e.subjects_count });
      } catch (err) {
        console.error("Failed to send to", actualTo, err);
        sent.push({ to: e.to, delivered_to: actualTo, status: "failed", error: String(err) });
      }
    }
    try {
      await client.close();
    } catch (err) {
      console.error("Failed to close report email connection:", err);
    }

    return new Response(
      JSON.stringify({ week_start: weekStart, week_end: weekEnd, mode, courses: teacherCompliance(reports), emails: sent }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err) {
    console.error(err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: corsHeaders });
  }
});
