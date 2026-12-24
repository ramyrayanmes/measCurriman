-- Read-only checks for the CurriMan database after migrations 03–11.
-- These checks inspect the schema and selected function definitions; they do
-- not prove that the deployed frontend, email, or every permission works.
with required_tables(name) as (
  values
    ('profiles'), ('grades'), ('departments'), ('courses'), ('course_assignments'),
    ('curriculum_working_copies'), ('curriculum_versions'), ('official_versions'),
    ('curriculum_reviews'), ('curriculum_review_events'), ('curriculum_section_comments'), ('version_comments'),
    ('weekly_plans'), ('lesson_periods'), ('notifications'), ('downloads_log'),
    ('notification_settings'), ('reminder_deliveries')
),
required_columns(table_name, column_name) as (
  values
    ('profiles', 'active'),
    ('curriculum_working_copies', 'revision'),
    ('curriculum_working_copies', 'updated_by'),
    ('curriculum_versions', 'created_by_admin'),
    ('curriculum_versions', 'reviewed_from'),
    ('curriculum_versions', 'edited_by_reviewer')
),
required_foreign_keys(source_table, source_column, target_table, target_column) as (
  values
    ('curriculum_working_copies', 'user_id', 'profiles', 'id'),
    ('curriculum_working_copies', 'course_id', 'courses', 'id'),
    ('curriculum_versions', 'course_id', 'courses', 'id'),
    ('curriculum_versions', 'author_id', 'profiles', 'id'),
    ('official_versions', 'course_id', 'courses', 'id'),
    ('official_versions', 'version_id', 'curriculum_versions', 'id'),
    ('curriculum_reviews', 'version_id', 'curriculum_versions', 'id'),
    ('curriculum_review_events', 'version_id', 'curriculum_versions', 'id'),
    ('curriculum_section_comments', 'version_id', 'curriculum_versions', 'id'),
    ('curriculum_versions', 'reviewed_from', 'curriculum_versions', 'id'),
    ('weekly_plans', 'course_id', 'courses', 'id'),
    ('lesson_periods', 'weekly_plan_id', 'weekly_plans', 'id')
),
required_functions(signature, caller_access) as (
  values
    ('public.save_curriculum_working_copy(uuid,uuid,jsonb,uuid,bigint)', true),
    ('public.reset_curriculum_working_copy(uuid,uuid,bigint)', true),
    ('public.save_curriculum_copy_version(uuid,uuid,bigint,text,text)', true),
    ('public.save_reviewed_curriculum(uuid,jsonb,text,text)', true),
    ('public.submit_curriculum_review(uuid)', true),
    ('public.decide_curriculum_review(uuid,text,text)', true),
    ('public.set_official_version(uuid)', true),
    ('public.duplicate_weekly_plan(uuid,integer,integer,date,date,text,boolean)', true),
    ('public.can_decide_curriculum_review(uuid)', false),
    ('public.curriculum_review_recipient_ids(uuid)', false),
    ('public.send_scheduled_reminders()', false)
),
function_info as (
  select signature, caller_access, to_regprocedure(signature) as oid
  from required_functions
),
definitions as (
  select
    coalesce(pg_get_functiondef(to_regprocedure('public.set_official_version(uuid)')), '') as publish,
    coalesce(pg_get_functiondef(to_regprocedure('public.can_decide_curriculum_review(uuid)')), '') as reviewer,
    coalesce(pg_get_functiondef(to_regprocedure('public.curriculum_review_recipient_ids(uuid)')), '') as recipients,
    coalesce(pg_get_functiondef(to_regprocedure('public.decide_curriculum_review(uuid,text,text)')), '') as decision,
    coalesce(pg_get_functiondef(to_regprocedure('public.save_curriculum_working_copy(uuid,uuid,jsonb,uuid,bigint)')), '') as save_copy,
    coalesce(pg_get_functiondef(to_regprocedure('public.send_scheduled_reminders()')), '') as reminders
),
checks(section, check_name, passed) as (
  select 1, 'Table: ' || name, to_regclass('public.' || name) is not null
  from required_tables
  union all
  select 2, 'Column: ' || table_name || '.' || column_name,
    exists (select 1 from information_schema.columns c
            where c.table_schema = 'public' and c.table_name = r.table_name and c.column_name = r.column_name)
  from required_columns r
  union all
  select 3, 'Foreign key: ' || source_table || '.' || source_column || ' → ' || target_table || '.' || target_column,
    exists (
      select 1 from pg_constraint c
      join pg_attribute src on src.attrelid = c.conrelid and src.attnum = c.conkey[1]
      join pg_attribute dst on dst.attrelid = c.confrelid and dst.attnum = c.confkey[1]
      where c.contype = 'f' and array_length(c.conkey, 1) = 1
        and c.conrelid = to_regclass('public.' || f.source_table)
        and c.confrelid = to_regclass('public.' || f.target_table)
        and src.attname = f.source_column and dst.attname = f.target_column
    )
  from required_foreign_keys f
  union all
  select 4, 'Row-level security: ' || name,
    coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || name)), false)
  from required_tables
  where name not in ('reminder_deliveries')
  union all
  select 5, 'Function exists: ' || signature, oid is not null
  from function_info
  union all
  select 6, 'Function permissions: ' || signature,
    coalesce((select p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and not has_function_privilege('anon', p.oid, 'EXECUTE')
      from pg_proc p where p.oid = f.oid), false)
  from function_info f where caller_access
  union all
  select 7, 'Official publication checks admin and approved status',
    position('public.is_admin()' in publish) > 0 and position('status = ''approved''' in publish) > 0
  from definitions
  union all
  select 7, 'Review decisions use the department-head/admin check',
    position('public.can_decide_curriculum_review' in decision) > 0
      and position('public.is_admin()' in reviewer) > 0 and position('dept_head' in reviewer) > 0
  from definitions
  union all
  select 7, 'Review recipient fallback and reminders use the new routing',
    position('not exists' in recipients) > 0 and position('admin' in recipients) > 0
      and position('public.curriculum_review_recipient_ids' in reminders) > 0
  from definitions
  union all
  select 7, 'Working-copy saves check the revision',
    position('revision = p_revision' in save_copy) > 0
  from definitions
  union all
  select 7, 'Authenticated users cannot directly write working copies',
    to_regclass('public.curriculum_working_copies') is not null
      and not coalesce(has_table_privilege('authenticated', to_regclass('public.curriculum_working_copies'), 'INSERT'), true)
      and not coalesce(has_table_privilege('authenticated', to_regclass('public.curriculum_working_copies'), 'UPDATE'), true)
      and not coalesce(has_table_privilege('authenticated', to_regclass('public.curriculum_working_copies'), 'DELETE'), true)
  union all
  select 7, 'Official versions have no direct authenticated write policy',
    to_regclass('public.official_versions') is not null
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = 'official_versions'
          and p.cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE')
          and ('authenticated'::name = any(p.roles) or 'public'::name = any(p.roles))
      )
)
select check_name, case when passed then 'PASS' else 'CHECK' end as result
from checks
order by section, check_name;
