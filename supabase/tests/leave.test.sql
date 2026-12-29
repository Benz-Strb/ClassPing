begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local'),
  ('a0000000-0000-4000-8000-000000000002', 'other@test.local'),
  ('b0000000-0000-4000-8000-000000000001', 'one@test.local'),
  ('b0000000-0000-4000-8000-000000000002', 'two@test.local');
insert into public.users (id, email, role, student_id) values
  ('a0000000-0000-4000-8000-000000000001', 'teacher@test.local', 'teacher', null),
  ('a0000000-0000-4000-8000-000000000002', 'other@test.local', 'teacher', null),
  ('b0000000-0000-4000-8000-000000000001', 'one@test.local', 'student', '66000001'),
  ('b0000000-0000-4000-8000-000000000002', 'two@test.local', 'student', '66000002')
on conflict (id) do update set role = excluded.role, student_id = excluded.student_id;
insert into public.rooms (id, name) values ('c0000000-0000-4000-8000-000000000001', 'ห้องทดสอบ SQL');
insert into public.courses (id, code, name, teacher_id) values
  ('d0000000-0000-4000-8000-000000000001', 'TS101', 'วิชาทดสอบ', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002', 'TS102', 'วิชาที่ไม่ได้ลง', 'a0000000-0000-4000-8000-000000000002');
insert into public.enrollments (course_id, student_code) values
  ('d0000000-0000-4000-8000-000000000001', '66000001'),
  ('d0000000-0000-4000-8000-000000000001', '66000002');
-- คาบ 1-4 ของวิชาที่ลง คาบ 5 ถูกยกเลิก คาบ 6 เป็นวิชาที่ไม่ได้ลง
insert into public.sessions (id, course_id, room_id, starts_at, ends_at, on_date, cancelled_at)
select ('e0000000-0000-4000-8000-00000000000' || n)::uuid,
  case when n = 6 then 'd0000000-0000-4000-8000-000000000002'::uuid else 'd0000000-0000-4000-8000-000000000001'::uuid end,
  'c0000000-0000-4000-8000-000000000001',
  timestamptz '2027-01-04 09:00+07' + n * interval '1 day', timestamptz '2027-01-04 12:00+07' + n * interval '1 day',
  date '2027-01-04' + n, case when n = 5 then now() end
from generate_series(1, 6) n;

create function pg_temp.ask(session_no int, student_no int default 1) returns uuid language sql as $$
  insert into public.leave_requests (student_id, session_id, reason)
  values (('b0000000-0000-4000-8000-00000000000' || student_no)::uuid, ('e0000000-0000-4000-8000-00000000000' || session_no)::uuid, 'ป่วย')
  returning id;
$$;
create function pg_temp.review(request uuid, decision text, teacher_no int default 1) returns void language sql as $$
  select public.review_leave_request(request, ('a0000000-0000-4000-8000-00000000000' || teacher_no)::uuid, decision, 'หมายเหตุ');
$$;
create function pg_temp.batch(variadic sessions int[]) returns setof uuid language sql as $$
  select id from public.submit_leave_batch(
    'b0000000-0000-4000-8000-000000000001',
    (select array_agg(('e0000000-0000-4000-8000-00000000000' || n)::uuid order by place) from unnest(sessions) with ordinality as s(n, place)),
    'ไปแข่งขัน', '{"startDate":"2027-01-05"}', 'b1/file.pdf', 'file.pdf', 'application/pdf', 1000);
$$;
create temp table req (name text primary key, id uuid);

-- อนุมัติ
insert into req values ('แรก', pg_temp.ask(1));
select throws_ok($$ select pg_temp.review(gen_random_uuid(), 'approved') $$, 'P0001', 'LEAVE_REQUEST_NOT_FOUND', 'ไม่มีคำขอนี้');
select throws_ok($$ select pg_temp.review(id, 'approved', 2) from req where name = 'แรก' $$, 'P0001', 'LEAVE_REQUEST_FORBIDDEN', 'อาจารย์วิชาอื่นอนุมัติไม่ได้');
select throws_ok($$ select pg_temp.review(id, 'maybe') from req where name = 'แรก' $$, 'P0001', 'LEAVE_REQUEST_INVALID_DECISION', 'ผลต้องเป็นอนุมัติหรือไม่อนุมัติ');
select throws_ok($$ select pg_temp.review(id, null) from req where name = 'แรก' $$, 'P0001', 'LEAVE_REQUEST_INVALID_DECISION', 'ไม่ส่งผลมาก็ไม่ผ่าน');
select throws_ok($$ select pg_temp.review(id, 'pending') from req where name = 'แรก' $$, 'P0001', 'LEAVE_REQUEST_NOT_PENDING', 'สั่งกลับไปรอตรวจไม่ได้');
select is((select status::text from public.leave_requests where id = (select id from req where name = 'แรก')), 'pending', 'ผลที่ไม่ผ่านไม่แตะคำขอ');
select lives_ok($$ select pg_temp.review(id, 'approved') from req where name = 'แรก' $$, 'อาจารย์ประจำวิชาอนุมัติได้');
select is(
  (select row(status::text, reviewed_by, review_note, reviewed_at is not null)::text from public.leave_requests where id = (select id from req where name = 'แรก')),
  row('approved', 'a0000000-0000-4000-8000-000000000001', 'หมายเหตุ', true)::text, 'จดผล คนตรวจ และหมายเหตุ');
select is((select status::text from public.attendance where session_id = 'e0000000-0000-4000-8000-000000000001'), 'leave', 'อนุมัติแล้วผลเช็กชื่อเป็นลา');
select throws_ok($$ select pg_temp.review(id, 'rejected') from req where name = 'แรก' $$, 'P0001', 'LEAVE_REQUEST_NOT_PENDING', 'อนุมัติแล้วเปลี่ยนกลับไม่ได้');

-- ใบลาที่อนุมัติแล้วกันไม่ให้ผลเช็กชื่อถูกทับ
select throws_ok(
  $$ update public.attendance set status = 'absent' where session_id = 'e0000000-0000-4000-8000-000000000001' $$,
  'P0001', 'ATTENDANCE_HAS_APPROVED_LEAVE', 'แก้ลาที่อนุมัติแล้วเป็นขาดไม่ได้');
select throws_ok(
  $$ insert into public.attendance (session_id, student_id, status) values ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'present')
     on conflict (session_id, student_id) do update set status = 'present' $$,
  'P0001', 'ATTENDANCE_HAS_APPROVED_LEAVE', 'กล้องเห็นหน้าก็ไม่ทับใบลา');
select lives_ok(
  $$ insert into public.attendance (session_id, student_id, status) values ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'present') $$,
  'คนอื่นในคาบเดียวกันเช็กชื่อได้ปกติ');

-- ไม่อนุมัติ แล้วยื่นใหม่
insert into req values ('ไม่ผ่าน', pg_temp.ask(2));
select throws_ok($$ select pg_temp.ask(2) $$, '23505', null, 'ยื่นซ้ำคาบเดิมระหว่างรอตรวจไม่ได้');
select lives_ok($$ select pg_temp.review(id, 'rejected') from req where name = 'ไม่ผ่าน' $$, 'ไม่อนุมัติได้');
select is_empty($$ select 1 from public.attendance where session_id = 'e0000000-0000-4000-8000-000000000002' $$, 'ไม่อนุมัติแล้วไม่มีผลเช็กชื่อเพิ่ม');
insert into req values ('ยื่นใหม่', pg_temp.ask(2));
select throws_ok($$ select pg_temp.review(id, 'approved') from req where name = 'ไม่ผ่าน' $$, '23505', null, 'มีคำขอใหม่แล้ว กลับไปอนุมัติใบเก่าไม่ได้');
select lives_ok($$ select pg_temp.review(id, 'approved') from req where name = 'ยื่นใหม่' $$, 'อนุมัติใบที่ยื่นใหม่ได้');

-- ผลเช็กชื่อเดิมตอนอนุมัติ
insert into public.attendance (session_id, student_id, status, first_seen_at, confidence, image_path, review_reason) values
  ('e0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'pending', now(), 0.4, 'a.jpg', 'spoof'),
  ('e0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000002', 'absent', now(), 0.9, 'b.jpg', null);
select lives_ok($$ select pg_temp.review(pg_temp.ask(3, n), 'approved') from generate_series(1, 2) n $$, 'อนุมัติทับผลเดิมได้');
select is(
  (select row(status::text, image_path, first_seen_at, confidence, review_reason)::text from public.attendance where image_path is null and session_id = 'e0000000-0000-4000-8000-000000000003'),
  row('leave', null, null, null, null)::text, 'ผลที่รอตรวจถูกล้างรูปกับคะแนนที่ไม่แน่ใจ');
select is((select status::text from public.attendance where image_path = 'b.jpg'), 'leave', 'ผลที่แน่ใจแล้วยังเก็บรูปไว้');

-- ลาหลายคาบ
select throws_ok($$ select * from pg_temp.batch(4) $$, '22023', 'INVALID_SESSION_COUNT', 'ลาหลายคาบต้อง 2 คาบขึ้นไป');
select throws_ok(
  $$ select * from public.submit_leave_batch('b0000000-0000-4000-8000-000000000001', array_fill(gen_random_uuid(), array[31]), 'x', '{}', 'p', 'f', 'm', 1) $$,
  '22023', 'INVALID_SESSION_COUNT', 'เกิน 30 คาบไม่ได้');
select throws_ok(
  $$ select * from public.submit_leave_batch('b0000000-0000-4000-8000-000000000001', null, 'x', '{}', 'p', 'f', 'm', 1) $$,
  '22023', 'INVALID_SESSION_COUNT', 'ไม่ส่งคาบมาเลยก็ไม่ผ่าน');
select throws_ok($$ select * from pg_temp.batch(4, 6) $$, 'P0002', 'SESSION_NOT_FOUND', 'มีคาบของวิชาที่ไม่ได้ลง');
select throws_ok($$ select * from pg_temp.batch(4, 5) $$, 'P0002', 'SESSION_NOT_FOUND', 'มีคาบที่ถูกยกเลิก');
select throws_ok($$ select * from pg_temp.batch(4, 4) $$, '23505', null, 'ส่งคาบเดียวกันซ้ำ');
select throws_ok($$ select * from pg_temp.batch(4, 1) $$, '23505', null, 'มีคาบที่ลาไปแล้ว');
select is_empty($$ select 1 from public.leave_requests where session_id = 'e0000000-0000-4000-8000-000000000004' $$, 'พลาดคาบเดียว ไม่เหลือคำขอค้าง');

update public.sessions set cancelled_at = null where id = 'e0000000-0000-4000-8000-000000000005';
create temp table sent as select row_number() over () as place, b as id from pg_temp.batch(5, 4) b;
select is(
  (select array_agg(right(r.session_id::text, 1) order by s.place) from sent s join public.leave_requests r on r.id = s.id),
  array['5', '4'], 'ส่งได้ และคืนลำดับเดียวกับที่เลือก');
select is((select count(*)::int from public.leave_attachments a join sent on sent.id = a.leave_request_id where a.storage_path = 'b1/file.pdf'), 2, 'ทุกคาบมีหลักฐานไฟล์เดียวกัน');
select is((select count(*)::int from public.leave_requests r join sent using (id) where r.status = 'pending' and r.ocr_status = 'pending'), 2, 'เริ่มที่รอตรวจและรออ่านเอกสาร');

-- ลบคาบแล้วของในคาบหายตาม
delete from public.sessions where id = 'e0000000-0000-4000-8000-000000000004';
select is((select count(*)::int from public.leave_requests r join sent using (id)), 1, 'ลบคาบแล้วคำขอของคาบนั้นหายตาม');
select is((select count(*)::int from public.leave_attachments a join sent on sent.id = a.leave_request_id), 1, 'หลักฐานของคาบอื่นยังอยู่');

select * from finish();
rollback;
