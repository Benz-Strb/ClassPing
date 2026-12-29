begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email)
select ('b0000000-0000-4000-8000-00000000000' || n)::uuid, n || '@test.local' from generate_series(0, 6) n;
insert into public.users (id, email, role, student_id)
select ('b0000000-0000-4000-8000-00000000000' || n)::uuid, n || '@test.local',
  (case when n in (0, 6) then 'teacher' else 'student' end)::public.user_role, case when n between 1 and 4 then '6600000' || n end
from generate_series(0, 6) n
on conflict (id) do update set role = excluded.role, student_id = excluded.student_id;
insert into public.courses (id, code, name, teacher_id) values
  ('d0000000-0000-4000-8000-000000000001', 'TS101', 'วิชาทดสอบ', 'b0000000-0000-4000-8000-000000000000');
insert into public.enrollments (course_id, student_code) values ('d0000000-0000-4000-8000-000000000001', '66000001');

-- เอาออกจากวิชา
select is(public.remove_enrollment('d0000000-0000-4000-8000-000000000001', '66000009'), false, 'ไม่มีคนนี้ในวิชา');
select is_empty('select 1 from public.enrollment_removals', 'ไม่มีให้เอาออกก็ไม่จด');
select is(public.remove_enrollment('d0000000-0000-4000-8000-000000000001', '66000001'), true, 'เอาออกได้');
select is_empty('select 1 from public.enrollments', 'ออกจากรายชื่อแล้ว');
select is((select student_code from public.enrollment_removals), '66000001', 'จำไว้ว่าเอาออก');
update public.enrollment_removals set removed_at = now() - interval '1 day';
insert into public.enrollments (course_id, student_code) values ('d0000000-0000-4000-8000-000000000001', '66000001');
select is(public.remove_enrollment('d0000000-0000-4000-8000-000000000001', '66000001'), true, 'เพิ่มกลับแล้วเอาออกอีกรอบได้');
select is((select count(*)::int from public.enrollment_removals where removed_at = now()), 1, 'จดแถวเดิม เวลาใหม่');
select throws_ok(
  $$ insert into public.enrollments (course_id, student_code) values ('d0000000-0000-4000-8000-000000000001', '6600-0001') $$,
  '23514', null, 'รหัสนักศึกษาต้องเป็นตัวเลขล้วน');

-- ตารางที่บันทึกไว้ 1 ตรง 2 เขียนรหัสคนละแบบ 3 หมดอายุ 4 ยังไม่ยืนยันว่าเป็นของตัวเอง 5 ไม่มีรหัส 6 ไม่ใช่นักศึกษา
insert into public.saved_timetables (user_id, rows, saved_at, expires_at, ownership_proof)
select ('b0000000-0000-4000-8000-00000000000' || n)::uuid,
  jsonb_build_array(jsonb_build_object('courseCode', case when n = 2 then ' ts１０１ ' else 'TS101' end), jsonb_build_object('courseCode', 'ZZ999')),
  now() - interval '2 days', now() + case when n = 3 then interval '-1 day' else interval '1 day' end, case when n <> 4 then 'proof' end
from generate_series(1, 6) n;
select results_eq(
  $$ select student_code from public.saved_timetables_with(array['TS101']) order by 1 $$, array['66000001', '66000002'],
  'ได้เฉพาะตารางที่ยังไม่หมดอายุ ยืนยันแล้ว และเป็นนักศึกษาที่มีรหัส');
select results_eq(
  $$ select student_code from public.saved_timetables_with(array['ZZ999', 'TS101']) order by 1 $$, array['66000001', '66000002'],
  'ตรงหลายวิชาก็ได้คนละแถวเดียว');
select is_empty($$ select 1 from public.saved_timetables_with(array['TS10']) $$, 'รหัสวิชาต้องตรงทั้งตัว');
select is_empty($$ select 1 from public.saved_timetables_with('{}') $$, 'ไม่ส่งวิชามาก็ไม่ได้ใคร');
select throws_ok(
  $$ update public.saved_timetables set rows = '[]' $$, '23514', null, 'บันทึกตารางเปล่าไม่ได้');

-- สิทธิ์ผู้ใช้
delete from public.users where role = 'admin';
update public.users set role = 'admin' where id = 'b0000000-0000-4000-8000-000000000006';
select throws_ok(
  $$ select public.admin_change_user_role('b0000000-0000-4000-8000-000000000006', 'teacher') $$, 'P0001', 'LAST_ADMIN', 'แอดมินคนสุดท้ายลดสิทธิ์ไม่ได้');
select lives_ok(
  $$ select public.admin_change_user_role('b0000000-0000-4000-8000-000000000006', 'admin') $$, 'ตั้งเป็นแอดมินเหมือนเดิมได้');
select throws_ok(
  $$ select public.admin_change_user_role(gen_random_uuid(), 'teacher') $$, 'P0002', 'USER_NOT_FOUND', 'ไม่มีผู้ใช้นี้');
select lives_ok(
  $$ select public.admin_change_user_role('b0000000-0000-4000-8000-000000000000', 'admin') $$, 'เพิ่มแอดมินได้');
select lives_ok(
  $$ select public.admin_change_user_role('b0000000-0000-4000-8000-000000000006', 'teacher') $$, 'มีแอดมินสองคนแล้วลดได้หนึ่งคน');
select is((select string_agg(right(id::text, 1), '') from public.users where role = 'admin'), '0', 'เหลือแอดมินคนที่ตั้งใหม่');

select * from finish();
rollback;
