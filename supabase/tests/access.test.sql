-- repo นี้เป็นสาธารณะ และ publishable key อยู่ในแอป คนนอกต้องอ่านหรือเขียนตารางเองไม่ได้
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'ทุกตารางเปิด RLS'
);
select is_empty(
  $$ select tablename, policyname from pg_policies where schemaname = 'public' $$,
  'ไม่มี policy ที่เปิดให้คนนอกอ่านตารางตรงๆ ทุกอย่างผ่าน API'
);
select is_empty(
  $$ select relname from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('v', 'm')
       and (has_table_privilege('anon', oid, 'select') or has_table_privilege('authenticated', oid, 'select')) $$,
  'ไม่มี view ที่เลี่ยง RLS ให้คนนอกอ่านได้'
);
-- ฟังก์ชันของ trigger เรียกตรงๆ ไม่ได้อยู่แล้ว
select is_empty(
  $$ select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) $$,
  'คนนอกเรียกฟังก์ชันในฐานข้อมูลไม่ได้'
);
select is_empty(
  $$ select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and not coalesce(p.proconfig, '{}') @> array['search_path=""'] $$,
  'ฟังก์ชันที่ใช้สิทธิ์เจ้าของล็อก search_path'
);
select is_empty(
  $$ select id from storage.buckets where public $$,
  'รูปใบหน้า บัตร และหลักฐานใบลาไม่เปิดสาธารณะ'
);
select is_empty(
  $$ select tablename, policyname from pg_policies where schemaname = 'storage' $$,
  'ไม่มี policy ที่ให้คนนอกอ่านหรือเขียนไฟล์เอง'
);

select * from finish();
rollback;
