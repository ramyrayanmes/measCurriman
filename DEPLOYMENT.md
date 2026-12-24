# Deployment checklist (CurriMan 6.0.0)

Run in this order. Skip steps already done on your project. `01` and `02` reset data, so run them only on a fresh project.

## 1. Database (Supabase SQL editor, in order)
1. `supabase/sql/01_reset_v5.sql` – deletes v5 data
2. `02_core_structure.sql` – deletes departments, courses, grades and assignments
3. `03_curriculum_and_plans.sql`
4. `04_rls.sql`
5. `05_admin_tools.sql`
6. `06_user_status.sql`
7. `07_manage_courses.sql` – enables permanent course deletion
8. `08_curriculum_review.sql` – adds review submissions and migrates existing non-Official versions to pending (no migration emails)
9. `09_plans_and_reminders.sql` – adds atomic weekly-plan duplication, notification settings and scheduled reminders.
10. `10_curriculum_workflow.sql` – restricts review and publication, enables admin draft editing and detects concurrent edits. Existing official curricula remain visible.
11. `11_curriculum_review_feedback.sql` – adds section feedback and reviewer-edited versions.

On an existing installation, run `10_curriculum_workflow.sql` first, then re-run the updated `09_plans_and_reminders.sql` so review reminders use the new recipients. Deploy the updated frontend together with migration 10: older clients cannot save working copies after the migration. Redeploy `create-user` and `send-notification-email` after migration 10 for the new version attribution.

For this update, run migration 11 before deploying the frontend and redeploy `create-user`, `bulk-create-users`, and `send-notification-email`. Reviewer edits create a new pending version without changing the original; section feedback stays on the version reviewed.

After the migrations, run `supabase/sql/verify_installation.sql` in a new SQL Editor query. It reports `PASS` or `CHECK` for database objects and selected definitions; the smoke tests below are still needed.

Curriculum review goes to assigned active department heads, or to administrators when none is assigned. Administrators may also review any submission; only an administrator may publish an approved version. Stage heads retain their existing viewing access but cannot approve unless they are assigned as a department head. Administrators may edit an existing teacher working copy; concurrent edits are rejected rather than overwritten.

Word imports use the school template; Markdown imports use the numbered curriculum specification format. Markdown formatting becomes plain text, and unmapped table columns are added to Notes & Changes. Both imports preview changes before replacing the working copy.

## 2. Edge functions
```
supabase functions deploy create-user
supabase functions deploy bulk-create-users
supabase functions deploy export-document
supabase functions deploy send-notification-email
supabase functions deploy weekly-compliance-report --no-verify-jwt
```
Secrets (`supabase secrets set NAME=value`): `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `CRON_SECRET`, `WEBHOOK_SECRET`, and `APP_URL` (required for account setup and reset emails).

Account emails use **Supabase Auth**, not the Gmail notification webhook. Configure a custom SMTP provider in Supabase Auth for delivery to users outside the project team and sufficient sending limits for bulk uploads. Set `APP_URL` to the HTTPS app URL and allow the resulting URL with `?account_setup=1` in Supabase Auth URL Configuration. Configure the Auth password recovery email template to link to `{{ .ConfirmationURL }}`. New accounts and administrator resets request a recovery email; the recipient chooses their own password. A successful request does not guarantee delivery. If sending fails after account creation, correct the configuration and use Reset password to retry. Reset requests do not invalidate the current password until the recipient changes it.

## 3. Database webhook (notification emails)
Database > Webhooks > Create: table `notifications`, event `Insert`, Supabase Edge Function `send-notification-email`, with HTTP header `x-webhook-secret` set to the `WEBHOOK_SECRET` value.

## 4. Weekly report schedule
A cron job must call `weekly-compliance-report` every Saturday morning (Cairo time) with header `x-cron-secret: <CRON_SECRET>` and body `{"mode":"send"}`.

Enable the Supabase `pg_cron` extension and, using a privileged SQL editor connection, run the following once to schedule reminder checks hourly. The function itself runs reminders at 08:00 Cairo time, accounting for daylight saving time:

```sql
select cron.schedule('curriman-reminders', '0 * * * *', 'select public.send_scheduled_reminders()');
```

Teachers without a plan for the upcoming week are reminded Friday at 08:00; pending reviewers are reminded after two days and weekly thereafter. Existing imported pending versions use their original saved date. Manage > Automatic notifications pauses automatic reminder/review notifications, scheduled reports and auditor download emails; manual reports and download logging remain available.

## 5. Web app
```
cd app
npm install
npm run build
```
Deploy the `app/dist` output (Cloudflare). Logo: `app/src/branding.js` (`LOGO_URL`). Version: `app/src/version.js`.

## 6. Smoke test
- Admin: Manage (departments, courses), Users (create, deactivate, delete), Reports (Preview, Send test).
- Manage: edit departments, grades, regular courses and electives. Deleting a grade is blocked while courses use it; deleting a course permanently removes its associated content.
- Teacher: open the read-only official curriculum, create/edit a working copy, import Word and Markdown, save a version, export Word and PDF, create a weekly plan.
- Weekly plans: edit or delete a week, duplicate a period, and duplicate your own week with and without reflections. Administrators can edit or delete other teachers' weeks.
- Department head: compare versions, return or approve a submitted version, including their own. Confirm that stage heads without a department-head assignment cannot approve.
- Department head and admin: add section feedback, save a reviewer-edited version, then approve it while viewing it; verify the original remains in history and its author can read the feedback. Confirm only an admin can publish.
- Create users individually and by CSV and reset an existing user's password. Confirm each email link opens the password setup form, expires correctly, and allows sign-in with the new password. Verify failure messages and retry with Reset password.
- Admin: edit a teacher's working copy, save a new version, submit/approve it, and publish it. Confirm concurrent edits are rejected, and only approved versions can be made official.
- Teacher and reviewer: submit, return with a comment, resubmit, and approve a version. Confirm courses without a department head notify administrators.
- Reports: confirm each head sees only their assigned courses and a head's on-demand email is sent only to that head.
- Auditor: sees only Official versions, PDF only, download is logged.
- Inactive user: cannot sign in.
