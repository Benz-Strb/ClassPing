-- กล้องภาพรวม (overview) และโซนของกล้องบอร์ด
-- ค่า 'overview' ยังใช้ในไฟล์นี้ไม่ได้ (enum ใหม่ใช้ได้หลัง commit)
alter type camera_kind add value if not exists 'overview';

alter table cameras add column rest_preset text;

create table camera_zones (
  id uuid primary key default gen_random_uuid(),
  camera_id uuid not null references cameras (id) on delete cascade,
  position int not null,
  name text not null,
  wide_preset text not null,
  unique (camera_id, position)
);

-- กรอบเป็นสัดส่วน 0-1 บนภาพมุมกว้างของโซน
create table camera_zoom_presets (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references camera_zones (id) on delete cascade,
  position int not null,
  name text not null,
  preset text not null,
  x1 real not null,
  y1 real not null,
  x2 real not null,
  y2 real not null,
  check (x1 >= 0 and x1 < x2 and x2 <= 1),
  check (y1 >= 0 and y1 < y2 and y2 <= 1),
  unique (zone_id, position)
);

alter table camera_zones enable row level security;
alter table camera_zoom_presets enable row level security;

revoke all on public.camera_zones, public.camera_zoom_presets from anon, authenticated;
grant all on public.camera_zones, public.camera_zoom_presets to service_role;
