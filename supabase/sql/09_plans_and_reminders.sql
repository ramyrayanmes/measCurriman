-- Run after 08. Re-runnable; the scheduler is configured separately.
create or replace function public.duplicate_weekly_plan(
  p_source uuid, p_semester integer, p_week integer, p_date_from date, p_date_to date,
  p_grade_level text, p_include_reflection boolean
)
returns setof public.weekly_plans language plpgsql security definer set search_path = public as $$
declare source public.weekly_plans%rowtype; copied public.weekly_plans%rowtype;
begin
  select * into source from public.weekly_plans where id = p_source;
  if not found or source.teacher_id <> auth.uid() or not public.can_edit(source.course_id) then
    raise exception 'Only your own accessible plans may be duplicated';
  end if;
  if p_date_from is null or p_date_to is null or p_date_to < p_date_from or p_week is null or p_week < 1 then
    raise exception 'Enter valid week details and dates';
  end if;
  insert into public.weekly_plans (course_id, teacher_id, semester, week_number, date_from, date_to, grade_level)
    values (source.course_id, auth.uid(), p_semester, p_week, p_date_from, p_date_to, p_grade_level)
    returning * into copied;
  insert into public.lesson_periods (weekly_plan_id, class_section, lesson_date, learning_objectives,
    description_of_lesson, book_pages, blooms_levels, materials_resources, differentiation, reflection, classwork, homework)
  select copied.id, class_section, case when lesson_date is null then null else lesson_date + (p_date_from - source.date_from) end,
    learning_objectives, description_of_lesson, book_pages, blooms_levels, materials_resources, differentiation,
    case when p_include_reflection then reflection else null end, classwork, homework
  from public.lesson_periods where weekly_plan_id = source.id;
  return next copied;
end $$;
revoke all on function public.duplicate_weekly_plan(uuid, integer, integer, date, date, text, boolean) from public, anon;
grant execute on function public.duplicate_weekly_plan(uuid, integer, integer, date, date, text, boolean) to authenticated;

create table if not exists public.notification_settings (
  id boolean primary key default true check (id),
  automatic_enabled boolean not null default true
);
insert into public.notification_settings (id) values (true) on conflict do nothing;
alter table public.notification_settings enable row level security;
drop policy if exists notification_settings_read on public.notification_settings;
create policy notification_settings_read on public.notification_settings for select to authenticated using (public.is_admin());
drop policy if exists notification_settings_write on public.notification_settings;
create policy notification_settings_write on public.notification_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, update on public.notification_settings to authenticated;

create or replace function public.gate_automatic_notifications()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select automatic_enabled from public.notification_settings where id), false) then return null; end if;
  return new;
end $$;
drop trigger if exists gate_automatic_notifications on public.notifications;
create trigger gate_automatic_notifications before insert on public.notifications
  for each row execute function public.gate_automatic_notifications();

create table if not exists public.reminder_deliveries (
  reminder_key text primary key,
  created_at timestamptz not null default now()
);
revoke all on public.reminder_deliveries from public, anon, authenticated;

-- Call hourly by pg_cron. Work runs at 08:00 Cairo time, including across DST.
create or replace function public.send_scheduled_reminders()
returns void language plpgsql security definer set search_path = public as $$
declare local_now timestamp := now() at time zone 'Africa/Cairo';
  upcoming date; item record; v_reminder_key text;
begin
  if not coalesce((select automatic_enabled from public.notification_settings where id), false)
     or extract(hour from local_now) <> 8 then return; end if;

  if extract(dow from local_now) = 5 then
    upcoming := local_now::date + 2;
    for item in
      select a.user_id, min(a.course_id::text)::uuid as course_id
      from public.course_assignments a
      join public.profiles p on p.id = a.user_id and p.active
      join public.courses c on c.id = a.course_id and c.archived_at is null
      join public.departments d on d.id = c.department_id and d.archived_at is null
      left join public.grades g on g.id = c.grade_id
      where a.kind = 'teacher' and (c.grade_id is null or g.archived_at is null)
        and not exists (
          select 1 from public.weekly_plans w
          join public.course_assignments wa on wa.course_id = w.course_id and wa.user_id = w.teacher_id and wa.kind = 'teacher'
          join public.courses wc on wc.id = w.course_id and wc.archived_at is null
          join public.departments wd on wd.id = wc.department_id and wd.archived_at is null
          left join public.grades wg on wg.id = wc.grade_id
          where w.teacher_id = a.user_id and w.date_from <= upcoming + 4 and w.date_to >= upcoming
            and (wc.grade_id is null or wg.archived_at is null)
        )
      group by a.user_id
    loop
      v_reminder_key := 'teacher:' || item.user_id || ':' || upcoming;
      insert into public.reminder_deliveries (reminder_key) values (v_reminder_key) on conflict do nothing;
      if found then
        insert into public.notifications (recipient_id, type, title, message, course_id)
        values (item.user_id, 'plan_reminder', 'Weekly plan due tomorrow',
          'Your plan for the week starting ' || upcoming || ' is due Saturday at 8:00 AM Cairo time.', item.course_id);
      end if;
    end loop;
  end if;

  for item in
    select r.version_id, r.submitted_at, v.course_id, v.name, reviewer.id as recipient_id,
      floor(extract(epoch from (now() - r.submitted_at - interval '2 days')) / 604800)::integer as period
    from public.curriculum_reviews r
    join public.curriculum_versions v on v.id = r.version_id
    join public.courses c on c.id = v.course_id and c.archived_at is null
    cross join lateral public.curriculum_review_recipient_ids(v.course_id) reviewer(id)
    where r.status = 'pending' and r.submitted_at <= now() - interval '2 days'
      and reviewer.id <> v.author_id
  loop
    v_reminder_key := 'review:' || item.version_id || ':' || item.submitted_at || ':' || item.recipient_id || ':' || item.period;
    insert into public.reminder_deliveries (reminder_key) values (v_reminder_key) on conflict do nothing;
    if found then
      insert into public.notifications (recipient_id, type, title, message, course_id, related_table, related_id)
      values (item.recipient_id, 'review_reminder', 'Curriculum review reminder',
        'Version "' || item.name || '" is waiting for review.', item.course_id, 'curriculum_versions', item.version_id);
    end if;
  end loop;
end $$;
revoke all on function public.send_scheduled_reminders() from public, anon, authenticated;
