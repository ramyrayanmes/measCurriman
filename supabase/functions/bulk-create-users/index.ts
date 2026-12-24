// supabase/functions/bulk-create-users/index.ts
//
// POST body: { rows: [ { full_name, email, role, stage, courses, department_head_of }, ... ] }
// - role: "admin" | "teacher" | "auditor" | "head_department" | "head"
// - stage: "kindergarten" | "elementary" | "middle" | "high" — required only when role is "head" (head of stage)
// - courses: semicolon-separated "Department/Grade" pairs (teacher/auditor access, or the
//   courses a head_department oversees),
//   e.g. "English/Grade 2;Math/Grade 3". Electives use "Department/Elective name".
// - department_head_of: semicolon-separated "Department/Grade" pairs (any role)
//
// Existing users (matched by email) are UPDATED (name, role, and their
// course assignments are fully replaced by what's in the row).
// New users are CREATED and sent a password setup link. A row that fails
// validation is skipped — the rest of the file still processes — and
// every row's outcome is returned in the results summary.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { accountSetupUrl, sendPasswordSetup } from "../_shared/accountEmail.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_STAGES = ["kindergarten", "elementary", "middle", "high"];

function resolveRole(roleRaw: string, stageRaw: string): string {
  const role = (roleRaw ?? "").trim().toLowerCase();
  if (role === "head") {
    const stage = (stageRaw ?? "").trim().toLowerCase();
    if (!VALID_STAGES.includes(stage)) {
      throw new Error(`Invalid or missing stage "${stageRaw}" for role "head" (must be one of ${VALID_STAGES.join(", ")})`);
    }
    return `head_${stage}`;
  }
  if (["head_department", "dept_head", "department_head"].includes(role)) return "head_department";
  if (!["admin", "teacher", "auditor"].includes(role)) {
    throw new Error(`Invalid role "${roleRaw}" (must be admin, teacher, auditor, head_department, or head)`);
  }
  return role;
}

function splitNames(raw: string): string[] {
  return (raw ?? "").split(";").map(s => s.trim()).filter(Boolean);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Use POST" }), { status: 405, headers: corsHeaders });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const { rows } = await req.json();

    if (!Array.isArray(rows) || rows.length === 0) {
      return new Response(JSON.stringify({ error: "No rows provided" }), { status: 400, headers: corsHeaders });
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401, headers: corsHeaders });
    }

    const { data: callerProfile, error: callerError } = await userClient
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (callerError || callerProfile?.role !== "admin") {
      return new Response(JSON.stringify({ error: "Only admins may bulk-create users" }), { status: 403, headers: corsHeaders });
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const redirectTo = accountSetupUrl();

    // Build "department/grade" -> course id lookup, once. Electives use "department/elective name".
    const [{ data: depts }, { data: grades }, { data: courses }] = await Promise.all([
      adminClient.from("departments").select("id, name"),
      adminClient.from("grades").select("id, name"),
      adminClient.from("courses").select("id, department_id, grade_id, name"),
    ]);
    const deptName = new Map((depts ?? []).map(d => [d.id, d.name]));
    const gradeName = new Map((grades ?? []).map(g => [g.id, g.name]));
    const courseIdByKey = new Map((courses ?? []).map(c => [
      `${deptName.get(c.department_id) ?? ""}/${c.name ?? gradeName.get(c.grade_id) ?? ""}`.trim().toLowerCase(),
      c.id,
    ]));

    function resolveCourseIds(names: string[]): string[] {
      const ids: string[] = [];
      for (const name of names) {
        const id = courseIdByKey.get(name.toLowerCase().replace(/\s*\/\s*/g, "/"));
        if (!id) throw new Error(`Unknown course "${name}" (use Department/Grade, e.g. English/Grade 2)`);
        ids.push(id);
      }
      return ids;
    }

    const results: any[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2; // +2: 1-indexed plus header row
      let createdUserId: string | null = null;

      try {
        const fullName = (row.full_name ?? "").trim();
        const email = (row.email ?? "").trim().toLowerCase();
        if (!fullName || !email) throw new Error("full_name and email are required");

        const role = resolveRole(row.role, row.stage);
        const courseIds = resolveCourseIds(splitNames(row.courses));
        const deptHeadIds = resolveCourseIds(splitNames(row.department_head_of));

        // Does a user with this email already exist?
        const { data: existingProfile } = await adminClient
          .from("profiles")
          .select("id")
          .eq("email", email)
          .maybeSingle();

        let userId: string;
        let status: string;

        if (existingProfile) {
          userId = existingProfile.id;
          const { error: updateError } = await adminClient
            .from("profiles")
            .update({ full_name: fullName, role })
            .eq("id", userId);
          if (updateError) throw updateError;
          status = "updated";
        } else {
          const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
            email,
            email_confirm: true,
            user_metadata: { full_name: fullName },
          });
          if (createError) throw createError;
          userId = newUser.user.id;
          createdUserId = userId;
          if (role !== "teacher") {
            const { error: roleError } = await adminClient.from("profiles").update({ role }).eq("id", userId);
            if (roleError) throw roleError;
          }
          status = "created";
        }

        // Replace course assignments with what's in this row.
        const { error: deleteError } = await adminClient.from("course_assignments").delete().eq("user_id", userId);
        if (deleteError) throw deleteError;
        const rowsToInsert = [
          ...(role === "teacher" || role === "auditor"
            ? courseIds.map(course_id => ({ user_id: userId, course_id, kind: role }))
            : []),
          ...(role === "head_department"
            ? courseIds.map(course_id => ({ user_id: userId, course_id, kind: "dept_head" }))
            : []),
          ...deptHeadIds.map(course_id => ({ user_id: userId, course_id, kind: "dept_head" })),
        ];
        if (rowsToInsert.length > 0) {
          const { error: assignError } = await adminClient.from("course_assignments").insert(rowsToInsert);
          if (assignError) throw assignError;
        }

        let emailError: string | null = null;
        if (status === "created") {
          try {
            await sendPasswordSetup(adminClient, email, redirectTo);
          } catch (error) {
            console.error("Account created, but password setup email request failed", error);
            emailError = error instanceof Error ? error.message : String(error);
          }
        }
        results.push({ row: rowNum, email, status, email_requested: status === "created" && !emailError, email_error: emailError });
      } catch (err) {
        results.push({
          row: rowNum, email: row.email ?? "", status: createdUserId ? "created" : "skipped",
          error: `${createdUserId ? "Account created, but setup is incomplete and no email was requested. " : ""}${String(err.message ?? err)}`,
        });
      }
    }

    return new Response(JSON.stringify({ results }), { status: 200, headers: corsHeaders });
  } catch (err) {
    console.error(err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: corsHeaders });
  }
});
