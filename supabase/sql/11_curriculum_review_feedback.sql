-- Run after 10. Review feedback remains attached to the version reviewed.
create table if not exists public.curriculum_section_comments (
  id bigint generated always as identity primary key,
  version_id uuid not null references public.curriculum_versions(id) on delete cascade,
  section_key text not null check (section_key in (
    'meta', 'courseDescription', 'courseObjectives', 'learningOutcomes', 'courseMaterials',
    'courseContent', 'teachingMethods', 'projects', 'trips', 'internships', 'gradingCriteria',
    'curriculumOutlineSemesterOne', 'curriculumOutlineSemesterTwo', 'notes'
  )),
  author_id uuid not null references public.profiles(id),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists curriculum_section_comments_version_idx
  on public.curriculum_section_comments (version_id, section_key, created_at);
alter table public.curriculum_section_comments enable row level security;
drop policy if exists section_comments_read on public.curriculum_section_comments;
create policy section_comments_read on public.curriculum_section_comments for select to authenticated
  using (public.is_active() and exists (
    select 1 from public.curriculum_versions v
    where v.id = curriculum_section_comments.version_id
      and (v.author_id = auth.uid() or public.can_review(v.course_id))
  ));
drop policy if exists section_comments_insert on public.curriculum_section_comments;
create policy section_comments_insert on public.curriculum_section_comments for insert to authenticated
  with check (author_id = auth.uid() and exists (
    select 1 from public.curriculum_versions v
    join public.curriculum_reviews r on r.version_id = v.id
    join public.courses c on c.id = v.course_id
    where v.id = curriculum_section_comments.version_id and r.status = 'pending' and c.archived_at is null
      and public.can_decide_curriculum_review(v.course_id)
  ));
revoke all on public.curriculum_section_comments from public, anon, authenticated;
grant select, insert on public.curriculum_section_comments to authenticated;
grant usage, select on sequence public.curriculum_section_comments_id_seq to authenticated;

alter table public.curriculum_versions
  add column if not exists reviewed_from uuid references public.curriculum_versions(id) on delete restrict,
  add column if not exists edited_by_reviewer uuid references public.profiles(id);

create or replace function public.guard_reviewer_version_attribution()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.reviewed_from is distinct from old.reviewed_from
       or new.edited_by_reviewer is distinct from old.edited_by_reviewer then
      raise exception 'Reviewer version attribution cannot be changed';
    end if;
  elsif new.reviewed_from is not null or new.edited_by_reviewer is not null then
    if new.edited_by_reviewer is distinct from auth.uid() or not public.can_decide_curriculum_review(new.course_id)
       or not exists (
         select 1 from public.curriculum_versions v
         join public.curriculum_reviews r on r.version_id = v.id
         where v.id = new.reviewed_from and v.course_id = new.course_id
           and v.author_id = new.author_id and r.status = 'pending'
       ) then raise exception 'Invalid reviewer version attribution'; end if;
  end if;
  return new;
end $$;
drop trigger if exists curriculum_reviewer_version_actor on public.curriculum_versions;
create trigger curriculum_reviewer_version_actor before insert or update on public.curriculum_versions
  for each row execute function public.guard_reviewer_version_attribution();

create or replace function public.notify_new_version()
returns trigger language plpgsql security definer set search_path = public as $$
declare who text; actor uuid := coalesce(new.edited_by_reviewer, new.created_by_admin, new.author_id);
begin
  select coalesce(full_name, email, 'A user') into who from public.profiles where id = actor;
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
  select r, 'new_version', 'New curriculum version saved',
    who || ' saved version "' || new.name || '".', new.course_id, 'curriculum_versions', new.id
  from public.course_reviewer_ids(new.course_id) r where r <> actor and r <> new.author_id;
  return new;
end $$;

create or replace function public.prevent_superseded_review_resubmission()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'pending' and old.status = 'returned' and exists (
    select 1 from public.curriculum_versions where reviewed_from = new.version_id
  ) then raise exception 'This version was superseded by a reviewer-edited version'; end if;
  return new;
end $$;
drop trigger if exists prevent_superseded_review_resubmission on public.curriculum_reviews;
create trigger prevent_superseded_review_resubmission before update on public.curriculum_reviews
  for each row execute function public.prevent_superseded_review_resubmission();

create or replace function public.save_reviewed_curriculum(
  p_version uuid, p_content jsonb, p_name text, p_note text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v public.curriculum_versions%rowtype; r public.curriculum_reviews%rowtype; new_id uuid;
begin
  select * into v from public.curriculum_versions where id = p_version for update;
  if not found then raise exception 'Version not found'; end if;
  if not public.can_decide_curriculum_review(v.course_id) then raise exception 'Not allowed to review this course'; end if;
  if exists (select 1 from public.courses where id = v.course_id and archived_at is not null) then
    raise exception 'Cannot review an archived course';
  end if;
  if nullif(trim(p_name), '') is null then raise exception 'Version name is required'; end if;
  if jsonb_typeof(p_content) is distinct from 'object' then raise exception 'Invalid curriculum content'; end if;
  select * into r from public.curriculum_reviews where version_id = p_version for update;
  if not found or r.status <> 'pending' then raise exception 'Version is no longer awaiting review'; end if;

  insert into public.curriculum_versions
    (course_id, name, content, author_id, change_note, reviewed_from, edited_by_reviewer)
  values (v.course_id, trim(p_name), p_content, v.author_id, nullif(trim(p_note), ''), v.id, auth.uid())
  returning id into new_id;
  update public.curriculum_reviews set status = 'returned', reviewed_at = now(), reviewer_id = auth.uid(),
    review_note = 'Superseded by a reviewer-edited version.' where version_id = v.id;
  insert into public.curriculum_review_events (version_id, action, actor_id, note)
    values (v.id, 'returned', auth.uid(), 'Superseded by a reviewer-edited version.');
  insert into public.curriculum_reviews (version_id, status) values (new_id, 'pending');
  insert into public.curriculum_review_events (version_id, action, actor_id, note)
    values (new_id, 'submitted', auth.uid(), 'Reviewer-edited version.');
  insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
    select v.author_id, 'review_submitted', 'Reviewer edited your curriculum',
      'A reviewer saved a revised version of "' || v.name || '".', v.course_id, 'curriculum_versions', new_id
    where v.author_id <> auth.uid() and exists (select 1 from public.profiles where id = v.author_id and active);
  return new_id;
end $$;
revoke all on function public.save_reviewed_curriculum(uuid, jsonb, text, text) from public, anon;
grant execute on function public.save_reviewed_curriculum(uuid, jsonb, text, text) to authenticated;
