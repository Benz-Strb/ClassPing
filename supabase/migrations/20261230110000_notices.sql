-- แจ้งเตือนในแอปนักศึกษา

-- เครื่องที่จะส่งไป ลงทะเบียนใหม่ทุกครั้งที่เปิดแอป
create table public.push_devices (
  token text primary key check (length(token) between 10 and 200),
  user_id uuid not null references public.users (id) on delete cascade,
  language text not null check (language in ('th', 'en', 'zh')),
  updated_at timestamptz not null default now()
);
create index push_devices_user on public.push_devices (user_id);

-- งานที่รอส่ง key เดียวกันมีได้งานเดียว แก้ซ้ำก่อนส่งแค่เลื่อนเวลาออกไป
create table public.notice_jobs (
  id bigint generated always as identity primary key,
  key text unique,
  kind text not null check (kind in ('checkin', 'leave', 'class', 'exam', 'exam_tomorrow')),
  payload jsonb not null,
  send_at timestamptz not null,
  tries smallint not null default 0
);
create index notice_jobs_send_at on public.notice_jobs (send_at);

-- รายการที่แต่ละคนเห็นในแอป เก็บข้อมูลไว้ประกอบข้อความตามภาษาที่เลือก
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  key text not null,
  kind text not null check (kind in ('checkin', 'leave', 'class', 'exam', 'exam_tomorrow')),
  course_id uuid references public.courses (id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now(),
  -- ว่าง = ยังไม่ได้ส่งไปที่เครื่อง
  pushed_at timestamptz,
  seen_at timestamptz,
  unique (user_id, key)
);
create index notices_user_created on public.notices (user_id, created_at desc);
create index notices_course on public.notices (course_id);
create index notices_waiting on public.notices (key) where pushed_at is null;

alter table public.push_devices enable row level security;
alter table public.notice_jobs enable row level security;
alter table public.notices enable row level security;
revoke all on public.push_devices, public.notice_jobs, public.notices from anon, authenticated;
grant all on public.push_devices, public.notice_jobs, public.notices to service_role;

-- เรื่องที่ปิดไม่ให้เด้ง ในรายการยังเห็นอยู่
alter table public.users
  add column notices_off text[] not null default '{}'
  check (notices_off <@ array['checkin', 'leave', 'class', 'exam']);

-- payload ของครั้งแรกคือสภาพก่อนแก้ จึงไม่ทับ มีแค่ ids ที่ต่อเพิ่ม
create function public.queue_notice(p_key text, p_kind text, p_payload jsonb, p_send_at timestamptz)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.notice_jobs as job (key, kind, payload, send_at)
  values (p_key, p_kind, p_payload, p_send_at)
  on conflict (key) do update set
    send_at = excluded.send_at,
    payload = case when excluded.payload ? 'ids'
      then jsonb_set(job.payload, '{ids}', (job.payload -> 'ids') || (excluded.payload -> 'ids'))
      else job.payload end;
$$;

-- หยิบงานที่ถึงเวลา ล้าง key เพื่อให้เรื่องที่แก้หลังจากนี้เป็นงานใหม่
-- เลื่อนเวลาไว้ 5 นาที ถ้าเซิร์ฟเวอร์ดับกลางทางจะได้หยิบมาทำใหม่
create function public.claim_notice_jobs(p_now timestamptz, p_limit int)
returns table (id bigint, kind text, payload jsonb, tries smallint)
language sql
security invoker
set search_path = ''
as $$
  update public.notice_jobs as job
  set key = null, tries = job.tries + 1, send_at = p_now + interval '5 minutes'
  where job.id in (
    select due.id from public.notice_jobs as due
    where due.send_at <= p_now
    order by due.send_at, due.id
    limit p_limit
    for update skip locked
  )
  returning job.id, job.kind, job.payload, job.tries;
$$;

-- เครื่องหนึ่งเป็นของคนที่ login ล่าสุด คนหนึ่งเก็บไว้ไม่เกิน 5 เครื่อง
create function public.set_push_device(p_user_id uuid, p_token text, p_language text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.push_devices (token, user_id, language, updated_at)
  values (p_token, p_user_id, p_language, clock_timestamp())
  on conflict (token) do update set
    user_id = excluded.user_id, language = excluded.language, updated_at = excluded.updated_at;

  delete from public.push_devices
  where token in (
    select token from public.push_devices
    where user_id = p_user_id
    order by updated_at desc, token
    offset 5
  );
end;
$$;

revoke all on function public.queue_notice(text, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_notice_jobs(timestamptz, int) from public, anon, authenticated;
revoke all on function public.set_push_device(uuid, text, text) from public, anon, authenticated;
grant execute on function public.queue_notice(text, text, jsonb, timestamptz) to service_role;
grant execute on function public.claim_notice_jobs(timestamptz, int) to service_role;
grant execute on function public.set_push_device(uuid, text, text) to service_role;
