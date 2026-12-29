begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local'), ('b0000000-0000-4000-8000-000000000001', 'one@test.local');
insert into public.users (id, email, role, student_id) values
  ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local', 'teacher', null),
  ('b0000000-0000-4000-8000-000000000001', 'one@test.local', 'student', '66000001')
on conflict (id) do update set role = excluded.role, student_id = excluded.student_id;
insert into public.rooms (id, name) values ('c0000000-0000-4000-8000-000000000001', 'ห้องทดสอบ SQL');
insert into public.courses (id, code, name, teacher_id) values
  ('d0000000-0000-4000-8000-000000000001', 'TS101', 'วิชาทดสอบ', 'a0000000-0000-4000-8000-000000000001');
insert into public.schedules (id, course_id, weekday, start_time, end_time, room_id) values
  ('f0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 1, '09:00', '12:00', 'c0000000-0000-4000-8000-000000000001');
create function pg_temp.open(start_at timestamptz, schedule uuid default null, session_kind text default 'class', session_title text default null, late int default null, outside int default null) returns uuid language sql as $$
  insert into public.sessions (course_id, room_id, schedule_id, starts_at, ends_at, on_date, kind, title, late_after_min, out_of_room_limit_min)
  values ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', schedule, start_at, start_at + interval '3 hours',
    (start_at at time zone 'Asia/Bangkok')::date, session_kind, session_title, late, outside) returning id;
$$;

-- API หลายตัวสร้างคาบพร้อมกันได้ ฐานข้อมูลต้องกันคาบซ้ำ
create temp table made as select pg_temp.open('2027-01-04 09:00+07', 'f0000000-0000-4000-8000-000000000001') as id;
select throws_ok($$ select pg_temp.open('2027-01-04 09:00+07') $$, '23505', null, 'วิชาเดียวกันเริ่มเวลาเดียวกันสองคาบไม่ได้');
select throws_ok($$ select pg_temp.open('2027-01-04 10:00+07', 'f0000000-0000-4000-8000-000000000001') $$, '23505', null, 'ตารางเดียวกันวันเดียวกันได้คาบเดียว');
update public.sessions set cancelled_at = now() where id = (select id from made);
select lives_ok($$ select pg_temp.open('2027-01-04 09:00+07', 'f0000000-0000-4000-8000-000000000001') $$, 'ลบคาบแล้วสร้างใหม่เวลาเดิมได้');
delete from public.schedules;
select is((select count(*)::int from public.sessions where schedule_id is null), 2, 'ลบตารางแล้วคาบที่เรียนไปยังอยู่');

-- คาบสอบมีกฎของตัวเอง คาบเรียนใช้กฎของวิชา
select lives_ok($$ select pg_temp.open('2027-01-05 09:00+07', null, 'exam', 'กลางภาค', 15, 10) $$, 'คาบสอบ');
select throws_ok($$ select pg_temp.open('2027-01-06 09:00+07', null, 'exam', null, 15, 10) $$, '23514', null, 'คาบสอบต้องมีชื่อ');
select throws_ok($$ select pg_temp.open('2027-01-06 09:00+07', null, 'exam', 'กลางภาค', 15, 0) $$, '23514', null, 'เวลาออกนอกห้องต้องอย่างน้อย 1 นาที');
select throws_ok($$ select pg_temp.open('2027-01-06 09:00+07', null, 'class', null, 15) $$, '23514', null, 'คาบเรียนตั้งกฎเองไม่ได้');

-- เหตุผลที่รอตรวจ
insert into public.attendance (session_id, student_id, status, review_reason)
select id, 'b0000000-0000-4000-8000-000000000001', 'pending', 'spoof' from made;
select is((select review_reason from public.attendance), 'spoof', 'รอตรวจเพราะสงสัยว่าเป็นรูป');
update public.attendance set status = 'present';
select is((select review_reason from public.attendance), null, 'ตรวจแล้วเหตุผลถูกล้าง');
update public.attendance set status = 'pending';
select throws_ok($$ update public.attendance set review_reason = 'other' $$, '23514', null, 'เหตุผลอื่นยังไม่มี');
select throws_ok(
  $$ insert into public.attendance (session_id, student_id, status) select id, 'b0000000-0000-4000-8000-000000000001', 'present' from made $$,
  '23505', null, 'คนละแถวเดียวต่อคาบ');

-- ออกนอกห้อง
insert into public.door_trips (session_id, student_id, status, out_at)
select id, 'b0000000-0000-4000-8000-000000000001', 'confirmed', '2027-01-04 10:00+07' from made;
select throws_ok(
  $$ insert into public.door_trips (session_id, student_id, status, out_at) select id, 'b0000000-0000-4000-8000-000000000001', 'confirmed', '2027-01-04 10:05+07' from made $$,
  '23505', null, 'ยังไม่กลับ ออกซ้อนอีกรอบไม่ได้');
select throws_ok($$ update public.door_trips set back_at = '2027-01-04 09:59+07', back_by = 'front' $$, '23514', null, 'กลับก่อนออกไม่ได้');
select throws_ok($$ update public.door_trips set back_at = '2027-01-04 10:10+07' $$, '23514', null, 'กลับแล้วต้องรู้ว่าใครเป็นคนบอก');
update public.door_trips set back_at = '2027-01-04 10:10+07', back_by = 'front';
select lives_ok(
  $$ insert into public.door_trips (session_id, student_id, status, out_at) select id, 'b0000000-0000-4000-8000-000000000001', 'confirmed', '2027-01-04 10:20+07' from made $$,
  'กลับแล้วออกรอบใหม่ได้');

-- ลบวิชา
delete from public.courses;
select is((select count(*)::int from public.sessions) + (select count(*)::int from public.attendance) + (select count(*)::int from public.door_trips), 0, 'ลบวิชาแล้วคาบกับผลเช็กชื่อหายตาม');

select * from finish();
rollback;
