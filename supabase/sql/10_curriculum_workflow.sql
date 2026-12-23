-- Run after 09. Existing official versions remain official.
alter table public.curriculum_working_copies
  add column if not exists revision bigint not null default 0,
  add column if not exists updated_by uuid references public.profiles(id) on delete set null;
alter table public.curriculum_versions
  add column if not exists created_by_admin uuid references public.profiles(id);
create sequence if not exists public.curriculum_working_copy_revision_seq;
revoke all on sequence public.curriculum_working_copy_revision_seq from public, anon, authenticated;

create or replace function public.guard_curriculum_version_admin_actor()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.created_by_admin is distinct from old.created_by_admin then
    raise exception 'Version attribution cannot be changed';
  end if;
  if tg_op = 'INSERT' and new.created_by_admin is not null
     and (new.created_by_admin is distinct from auth.uid() or not public.is_admin()) then
    raise exception 'Invalid administrator attribution';
  end if;
  return new;
end $$;
drop trigger if exists curriculum_version_admin_actor on public.curriculum_versions;
create trigger curriculum_version_admin_actor before insert or update on public.curriculum_versions
  for each row execute function public.guard_curriculum_version_admin_actor();

create or replace function public.notify_new_version()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text; actor uuid := coalesce(new.created_by_admin, new.author_id);
begin
  select coalesce(full_name, email, 'A user') into who from public.profiles where id = actor;
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
  select r, 'new_version', 'New curriculum version saved',
    who || ' saved version "' || new.name || '".', new.course_id, 'curriculum_versions', new.id
  from public.course_reviewer_ids(new.course_id) r where r <> actor and r <> new.author_id;
  return new;
end $$;

drop policy if exists working_copies_own on public.curriculum_working_copies;
drop policy if exists working_copies_read on public.curriculum_working_copies;
create policy working_copies_read on public.curriculum_working_copies for select to authenticated
  using (public.is_admin() or (user_id = auth.uid() and public.can_edit(course_id)));
revoke insert, update, delete on public.curriculum_working_copies from public, anon, authenticated;

create or replace function public.save_curriculum_working_copy(
  p_course uuid, p_owner uuid, p_content jsonb, p_based_on uuid, p_revision bigint
)
returns public.curriculum_working_copies
language plpgsql security definer set search_path = public as $$
declare result public.curriculum_working_copies%rowtype;
begin
  if not public.is_active() or not (public.is_admin() or (p_owner = auth.uid() and public.can_edit(p_course))) then
    raise exception 'Not allowed to edit this working copy';
  end if;
  if exists (select 1 from public.courses where id = p_course and archived_at is not null) then
    raise exception 'Cannot edit an archived course';
  end if;
  if p_based_on is not null and not exists (
    select 1 from public.curriculum_versions where id = p_based_on and course_id = p_course
  ) and not exists (
    select 1 from public.curriculum_working_copies
    where user_id = p_owner and course_id = p_course and based_on = p_based_on
  ) then raise exception 'Base version does not belong to this course'; end if;
  if p_revision is null then
    if p_owner <> auth.uid() then raise exception 'The teacher has no working copy'; end if;
    insert into public.curriculum_working_copies (course_id, user_id, content, based_on, revision, updated_by)
    values (p_course, p_owner, p_content, p_based_on, nextval('public.curriculum_working_copy_revision_seq'), auth.uid())
    on conflict (user_id, course_id) do nothing returning * into result;
  else
    update public.curriculum_working_copies set content = p_content, based_on = p_based_on,
      revision = nextval('public.curriculum_working_copy_revision_seq'), updated_by = auth.uid()
    where course_id = p_course and user_id = p_owner and revision = p_revision returning * into result;
  end if;
  if result.user_id is null then
    raise exception 'Working copy changed elsewhere. Reload before saving; copy your unsaved changes first.';
  end if;
  return result;
end $$;

create or replace function public.reset_curriculum_working_copy(p_course uuid, p_owner uuid, p_revision bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() or not (public.is_admin() or (p_owner = auth.uid() and public.can_edit(p_course))) then
    raise exception 'Not allowed to reset this working copy';
  end if;
  if exists (select 1 from public.courses where id = p_course and archived_at is not null) then
    raise exception 'Cannot edit an archived course';
  end if;
  if p_owner <> auth.uid() then raise exception 'Only the owner can reset their working copy'; end if;
  if p_revision is null then
    if exists (select 1 from public.curriculum_working_copies where user_id = p_owner and course_id = p_course) then
      raise exception 'Working copy changed elsewhere. Reload before resetting.';
    end if;
    return;
  end if;
  delete from public.curriculum_working_copies
    where user_id = p_owner and course_id = p_course and revision = p_revision;
  if not found then raise exception 'Working copy changed elsewhere. Reload before resetting.'; end if;
end $$;

create or replace function public.save_curriculum_copy_version(
  p_course uuid, p_owner uuid, p_revision bigint, p_name text, p_note text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare copy public.curriculum_working_copies%rowtype; new_id uuid;
begin
  if not public.is_active() or not (public.is_admin() or (p_owner = auth.uid() and public.can_edit(p_course))) then
    raise exception 'Not allowed';
  end if;
  if nullif(trim(p_name), '') is null then raise exception 'Version name is required'; end if;
  if exists (select 1 from public.courses where id = p_course and archived_at is not null) then
    raise exception 'Cannot save a version for an archived course';
  end if;
  select * into copy from public.curriculum_working_copies
    where course_id = p_course and user_id = p_owner and revision = p_revision for update;
  if not found then raise exception 'Working copy changed elsewhere. Reload before saving a version.'; end if;
  insert into public.curriculum_versions (course_id, name, content, author_id, change_note, created_by_admin)
    values (p_course, trim(p_name), copy.content, p_owner, nullif(trim(p_note), ''),
      case when p_owner <> auth.uid() then auth.uid() else null end)
    returning id into new_id;
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
    select p_owner, 'new_version', 'Administrator saved a curriculum version',
      'An administrator saved version "' || trim(p_name) || '" from your working copy.',
      p_course, 'curriculum_versions', new_id
    where p_owner <> auth.uid() and exists (select 1 from public.profiles where id = p_owner and active);
  return new_id;
end $$;

create or replace function public.can_decide_curriculum_review(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_active() and exists (
    select 1 from public.course_assignments
    where user_id = auth.uid() and course_id = p_course and kind = 'dept_head'
  ))
$$;

create or replace function public.curriculum_review_recipient_ids(p_course uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  with heads as (
    select a.user_id as id from public.course_assignments a
    join public.profiles p on p.id = a.user_id and p.active
    where a.course_id = p_course and a.kind = 'dept_head'
  )
  select id from heads
  union
  select p.id from public.profiles p
    where p.active and p.role = 'admin' and not exists (select 1 from heads)
$$;
revoke all on function public.curriculum_review_recipient_ids(uuid) from public, anon, authenticated;

create or replace function public.submit_curriculum_review(p_version uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.curriculum_versions%rowtype; r public.curriculum_reviews%rowtype;
begin
  select * into v from public.curriculum_versions where id = p_version for update;
  if not found then raise exception 'Version not found'; end if;
  if not public.is_admin() and (v.author_id <> auth.uid() or not public.can_edit(v.course_id)) then
    raise exception 'Only the author or an administrator can submit this version';
  end if;
  if exists (select 1 from public.courses where id = v.course_id and archived_at is not null) then
    raise exception 'Cannot submit an archived course';
  end if;
  select * into r from public.curriculum_reviews where version_id = p_version;
  if found and r.status <> 'returned' then raise exception 'Version is already submitted or approved'; end if;
  insert into public.curriculum_reviews (version_id, status, submitted_at, reviewed_at, reviewer_id, review_note, migrated)
    values (p_version, 'pending', now(), null, null, null, false)
    on conflict (version_id) do update set status = 'pending', submitted_at = now(),
      reviewed_at = null, reviewer_id = null, review_note = null, migrated = false;
  insert into public.curriculum_review_events (version_id, action, actor_id)
    values (p_version, 'submitted', auth.uid());
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
    select id, 'review_submitted', 'Curriculum submitted for review',
      'Version "' || v.name || '" is ready for review.', v.course_id, 'curriculum_versions', v.id
    from public.curriculum_review_recipient_ids(v.course_id) id where id <> auth.uid();
end $$;

create or replace function public.decide_curriculum_review(p_version uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v public.curriculum_versions%rowtype; r public.curriculum_reviews%rowtype;
begin
  if p_decision not in ('approved', 'returned') or p_decision is null then raise exception 'Invalid review decision'; end if;
  if p_decision = 'returned' and nullif(trim(p_note), '') is null then raise exception 'A return comment is required'; end if;
  select * into v from public.curriculum_versions where id = p_version for update;
  if not found then raise exception 'Version not found'; end if;
  if not public.can_decide_curriculum_review(v.course_id) then raise exception 'Not allowed to review this course'; end if;
  if exists (select 1 from public.courses where id = v.course_id and archived_at is not null) then
    raise exception 'Cannot review an archived course';
  end if;
  select * into r from public.curriculum_reviews where version_id = p_version for update;
  if not found or r.status <> 'pending' then raise exception 'Version is not awaiting review'; end if;
  update public.curriculum_reviews set status = p_decision, reviewed_at = now(),
    reviewer_id = auth.uid(), review_note = nullif(trim(p_note), '') where version_id = p_version;
  insert into public.curriculum_review_events (version_id, action, actor_id, note)
    values (p_version, p_decision, auth.uid(), nullif(trim(p_note), ''));
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
    select id, 'review_' || p_decision,
      case when p_decision = 'approved' then 'Curriculum review approved' else 'Curriculum returned for changes' end,
      'Version "' || v.name || '" was ' || p_decision || '.' ||
        case when nullif(trim(p_note), '') is null then '' else ' Comment: ' || trim(p_note) end,
      v.course_id, 'curriculum_versions', v.id
    from (
      select v.author_id as id
      union select p.id from public.profiles p where p.active and p.role = 'admin' and p_decision = 'approved'
    ) recipients
    where id <> auth.uid() and exists (select 1 from public.profiles where profiles.id = recipients.id and active);
end $$;

create or replace function public.set_official_version(p_version uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v record; uid uuid := auth.uid();
begin
  select id, course_id, name, author_id into v from public.curriculum_versions where id = p_version;
  if v.id is null then raise exception 'Version not found'; end if;
  if not public.is_admin() then raise exception 'Only administrators may publish official curricula'; end if;
  if not exists (select 1 from public.curriculum_reviews where version_id = p_version and status = 'approved') then
    raise exception 'The version must be approved before publication';
  end if;
  if exists (select 1 from public.courses where id = v.course_id and archived_at is not null) then
    raise exception 'Cannot publish an archived course';
  end if;
  insert into public.official_versions (course_id, version_id, set_by)
    values (v.course_id, v.id, uid)
    on conflict (course_id) do update set version_id = excluded.version_id, set_by = excluded.set_by, set_at = now();
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
    select r.id, 'official_set', 'New official curriculum version',
      'Version "' || v.name || '" is now the official curriculum.', v.course_id, 'curriculum_versions', v.id
    from (
      select v.author_id as id
      union select * from public.course_reviewer_ids(v.course_id)
      union select user_id from public.course_assignments where course_id = v.course_id and kind = 'teacher'
    ) r where r.id <> uid;
end $$;

revoke all on function public.save_curriculum_working_copy(uuid, uuid, jsonb, uuid, bigint) from public, anon;
revoke all on function public.reset_curriculum_working_copy(uuid, uuid, bigint) from public, anon;
revoke all on function public.save_curriculum_copy_version(uuid, uuid, bigint, text, text) from public, anon;
grant execute on function public.save_curriculum_working_copy(uuid, uuid, jsonb, uuid, bigint) to authenticated;
grant execute on function public.reset_curriculum_working_copy(uuid, uuid, bigint) to authenticated;
grant execute on function public.save_curriculum_copy_version(uuid, uuid, bigint, text, text) to authenticated;
