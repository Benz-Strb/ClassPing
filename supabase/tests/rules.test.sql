begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, email) values ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local');
insert into public.users (id, email, role) values ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local', 'teacher')
on conflict (id) do update set role = excluded.role;
insert into public.courses (id, code, name, teacher_id) values
  ('d0000000-0000-4000-8000-000000000001', 'TS101', 'วิชาทดสอบ', 'a0000000-0000-4000-8000-000000000001');

-- ขาดและลาได้กี่ครั้งก่อนหมดสิทธิ์สอบ
insert into public.attendance_rules (course_id) values ('d0000000-0000-4000-8000-000000000001');
select is((select max_missed from public.attendance_rules), null::int, 'ไม่ได้ตั้งไว้คือไม่จำกัด');
select lives_ok($$ update public.attendance_rules set max_missed = 0 $$, 'ห้ามขาดเลยก็ตั้งได้');
select lives_ok($$ update public.attendance_rules set max_missed = 100 $$, 'ตั้งได้มากสุด 100 ครั้ง');
select throws_ok($$ update public.attendance_rules set max_missed = -1 $$, '23514', null, 'ติดลบไม่ได้');
select throws_ok($$ update public.attendance_rules set max_missed = 101 $$, '23514', null, 'เกิน 100 ครั้งไม่ได้');

select * from finish();
rollback;
