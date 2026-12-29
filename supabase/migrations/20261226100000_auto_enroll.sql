-- นักศึกษาเข้าวิชาเองเมื่อตารางเรียนตรงกับคาบของอาจารย์

-- คนที่อาจารย์เอาออกจากวิชาแล้ว ระบบจะไม่ดึงกลับเข้ามาเอง
create table public.enrollment_removals (
  course_id uuid not null references public.courses (id) on delete cascade,
  student_code text not null check (student_code ~ '^[0-9]+$'),
  removed_at timestamptz not null default now(),
  primary key (course_id, student_code)
);

alter table public.enrollment_removals enable row level security;
revoke all on public.enrollment_removals from anon, authenticated;
grant all on public.enrollment_removals to service_role;

-- หาวิชาของนักศึกษาหนึ่งคน คีย์หลักขึ้นต้นด้วยวิชาจึงช่วยไม่ได้
create index enrollments_student_code on public.enrollments (student_code);
create index enrollment_removals_student_code on public.enrollment_removals (student_code);

-- เอาออกกับจำว่าเอาออก ต้องสำเร็จหรือไม่สำเร็จพร้อมกัน
create function public.remove_enrollment(p_course_id uuid, p_student_code text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.enrollments
  where course_id = p_course_id and student_code = p_student_code;
  if not found then
    return false;
  end if;

  insert into public.enrollment_removals (course_id, student_code)
  values (p_course_id, p_student_code)
  on conflict (course_id, student_code) do update set removed_at = now();
  return true;
end;
$$;

revoke all on function public.remove_enrollment(uuid, text) from public, anon, authenticated;
grant execute on function public.remove_enrollment(uuid, text) to service_role;

-- นักศึกษาที่บันทึกตารางไว้และมีวิชาเหล่านี้ รหัสวิชาเทียบแบบเดียวกับ normalizeCode ใน API
create function public.saved_timetables_with(p_codes text[])
returns table (user_id uuid, student_code text, rows jsonb, ownership_proof text)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.user_id, u.student_id, t.rows, t.ownership_proof
  from public.saved_timetables t
  join public.users u on u.id = t.user_id
  where t.expires_at > now()
    and t.ownership_proof is not null
    and u.role = 'student'
    and u.student_id is not null
    and exists (
      select 1
      from jsonb_array_elements(t.rows) as r
      where upper(regexp_replace(normalize(r ->> 'courseCode', nfkc), '\s', '', 'g')) = any (p_codes)
    );
$$;

revoke all on function public.saved_timetables_with(text[]) from public, anon, authenticated;
grant execute on function public.saved_timetables_with(text[]) to service_role;
