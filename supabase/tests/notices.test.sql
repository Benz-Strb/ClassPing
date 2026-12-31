begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', '66000001@test.local'),
  ('a0000000-0000-4000-8000-000000000002', '66000002@test.local');
insert into public.users (id, email, role) values
  ('a0000000-0000-4000-8000-000000000001', '66000001@test.local', 'student'),
  ('a0000000-0000-4000-8000-000000000002', '66000002@test.local', 'student')
on conflict (id) do nothing;

-- แก้ซ้ำก่อนส่ง
select public.queue_notice('class:1', 'class', '{"before": "ห้อง 1"}', '2026-01-01 09:03+07');
select public.queue_notice('class:1', 'class', '{"before": "ห้อง 2"}', '2026-01-01 09:05+07');
select is((select count(*)::int from public.notice_jobs), 1, 'แก้ซ้ำแล้วยังเป็นงานเดียว');
select is((select payload ->> 'before' from public.notice_jobs), 'ห้อง 1', 'จำสภาพก่อนแก้ครั้งแรก');
select is((select send_at from public.notice_jobs), '2026-01-01 09:05+07'::timestamptz, 'เลื่อนเวลาส่งตามครั้งล่าสุด');

select public.queue_notice('leave:1', 'leave', '{"studentId": "x", "ids": ["a"]}', '2026-01-01 09:10+07');
select public.queue_notice('leave:1', 'leave', '{"studentId": "x", "ids": ["b"]}', '2026-01-01 09:12+07');
select is((select payload from public.notice_jobs where key = 'leave:1'), '{"studentId": "x", "ids": ["a", "b"]}'::jsonb, 'ใบลาหลายใบรวมเป็นงานเดียว');

-- หยิบงาน
select is((select count(*)::int from public.claim_notice_jobs('2026-01-01 09:04+07', 10)), 0, 'ยังไม่ถึงเวลา ไม่หยิบ');
select is((select kind || tries from public.claim_notice_jobs('2026-01-01 09:05+07', 10)), 'class1', 'ถึงเวลาแล้วหยิบ');
select is((select count(*)::int from public.claim_notice_jobs('2026-01-01 09:06+07', 10)), 0, 'กำลังทำอยู่ ไม่หยิบซ้ำ');
select public.queue_notice('class:1', 'class', '{"before": "ห้อง 3"}', '2026-01-01 09:20+07');
select is((select count(*)::int from public.notice_jobs where kind = 'class'), 2, 'แก้หลังจากหยิบไปแล้วเป็นงานใหม่');
select is((select kind || tries from public.claim_notice_jobs('2026-01-01 09:10+07', 1)), 'class2', 'ทำค้างไว้ 5 นาที หยิบมาทำใหม่ และหยิบไม่เกินที่ขอ');

-- เครื่อง
select public.set_push_device('a0000000-0000-4000-8000-000000000001', 'ExponentPushToken[one]', 'th');
select public.set_push_device('a0000000-0000-4000-8000-000000000002', 'ExponentPushToken[one]', 'en');
select is((select user_id::text || language from public.push_devices), 'a0000000-0000-4000-8000-000000000002en', 'เปลี่ยนคนใช้ เครื่องเป็นของคนใหม่');
select public.set_push_device('a0000000-0000-4000-8000-000000000002', 'ExponentPushToken[' || n || ']', 'th') from generate_series(2, 6) n;
select is((select count(*)::int from public.push_devices), 5, 'เก็บไม่เกิน 5 เครื่อง');
select is((select count(*)::int from public.push_devices where token = 'ExponentPushToken[one]'), 0, 'เครื่องที่ไม่ได้ใช้นานสุดออกก่อน');
select throws_ok($$ select public.set_push_device('a0000000-0000-4000-8000-000000000002', 'ExponentPushToken[x]', 'jp') $$, '23514', null, 'ภาษาที่ไม่มีในแอปบันทึกไม่ได้');

-- เรื่องที่ปิด
select is((select notices_off from public.users where id = 'a0000000-0000-4000-8000-000000000001'), '{}'::text[], 'ไม่ได้ตั้งไว้คือเปิดทุกเรื่อง');
select throws_ok($$ update public.users set notices_off = '{absent}' $$, '23514', null, 'ปิดเรื่องที่ไม่มีไม่ได้');

-- รายการของแต่ละคน
insert into public.notices (user_id, key, kind, data) values ('a0000000-0000-4000-8000-000000000001', 'checkin:1', 'checkin', '{}');
select throws_ok($$ insert into public.notices (user_id, key, kind, data) values ('a0000000-0000-4000-8000-000000000001', 'checkin:1', 'checkin', '{}') $$, '23505', null, 'เรื่องเดียวกันมีได้ครั้งเดียวต่อคน');
delete from auth.users;
select is((select count(*)::int from public.notices) + (select count(*)::int from public.push_devices), 0, 'ลบบัญชีแล้วรายการและเครื่องหายตาม');

select * from finish();
rollback;
