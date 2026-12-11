// ใส่กล้องหน้าห้องไว้เดโม แล้วเขียน token ลง services/camera/.env (รันซ้ำ = ออก token ใหม่)
// ใช้: npm run db:seed:camera -- "ห้องทดลอง 1"
// ใส่ --door = กล้องประตูของห้อง เขียน DOOR_CAMERA_TOKEN แทน (ไม่แตะ CAMERA_TOKEN)
// ใส่ --overview = กล้องภาพรวมของห้อง (ภาพสดอย่างเดียว) เขียน CAMERA_TOKEN
// ใส่ --to-overview = เปลี่ยนกล้อง front เดิมของห้องเป็น overview (คง id ประวัติวิดีโอยังอยู่)
//   แล้วออก token กล้อง front ใหม่ (บอร์ด) เขียน CAMERA_TOKEN
//   ทำได้ครั้งเดียวต่อห้อง รันซ้ำจะไม่เปลี่ยนอีก (ถ้าสร้าง front ใหม่พลาด สคริปต์คืนชนิดเดิมให้)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
// @ts-expect-error node รันไฟล์ .ts ตรง ๆ จึงต้องชี้นามสกุลจริง
import { hashToken, newToken } from '../src/camera/camera-token.ts';

const args = process.argv.slice(2);
const flags = ['--door', '--overview', '--to-overview'];
const isDoor = args.includes('--door');
const isOverview = args.includes('--overview');
const toOverview = args.includes('--to-overview');
if (flags.filter((flag) => args.includes(flag)).length > 1) {
  console.error('ใช้ได้ทีละอย่าง: --door, --overview หรือ --to-overview');
  process.exit(1);
}
const kind = isDoor ? 'door' : isOverview ? 'overview' : 'front';
const tokenName = isDoor ? 'DOOR_CAMERA_TOKEN' : 'CAMERA_TOKEN';
const roomName = args.find((arg) => !flags.includes(arg))?.trim() || 'ห้องทดลอง 1';
const envPath = resolve(import.meta.dirname, '../../../services/camera/.env');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('ยังไม่ได้ตั้งค่า SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ใน apps/api/.env');
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const { data: room, error: roomError } = await db
  .from('rooms')
  .select('id')
  .eq('name', roomName)
  .maybeSingle();
if (roomError) fail(`อ่านห้องไม่สำเร็จ: ${roomError.message}`);
if (!room) fail(`ไม่พบห้อง ${roomName} (ใส่ห้องก่อนด้วย npm run db:seed:rooms)`);

const token = newToken();
// แถวกล้องชนิดนี้ของห้อง (ใน --to-overview คือแถว front ที่จะเปลี่ยนเป็น overview)
const { data: existing, error: findError } = await db
  .from('cameras')
  .select('id')
  .eq('room_id', room!.id)
  .eq('kind', kind)
  .limit(1)
  .maybeSingle();
if (findError) fail(`อ่านกล้องไม่สำเร็จ: ${findError.message}`);

if (toOverview) {
  if (!existing) fail(`ห้อง ${roomName} ยังไม่มีกล้อง front ให้เปลี่ยน`);
  const { data: already, error: overviewError } = await db
    .from('cameras')
    .select('id')
    .eq('room_id', room!.id)
    .eq('kind', 'overview')
    .limit(1)
    .maybeSingle();
  if (overviewError) fail(`อ่านกล้องไม่สำเร็จ: ${overviewError.message}`);
  if (already) fail(`ห้อง ${roomName} มีกล้อง overview อยู่แล้ว (ไม่เปลี่ยนซ้ำ)`);
  // คง id และ token เดิมของกล้องนี้ไว้ เปลี่ยนแค่ชนิด
  const { error: convertError } = await db
    .from('cameras')
    .update({ kind: 'overview' })
    .eq('id', existing!.id);
  if (convertError) fail(`เปลี่ยนชนิดกล้องไม่สำเร็จ: ${convertError.message}`);
}

// --to-overview: front เดิมกลายเป็น overview ไปแล้ว จึงสร้างแถว front ใหม่เสมอ
const { error: saveError } = existing && !toOverview
  ? await db
      .from('cameras')
      .update({ token_hash: hashToken(token) })
      .eq('id', existing.id)
  : await db.from('cameras').insert({ room_id: room!.id, kind, token_hash: hashToken(token) });
if (saveError && toOverview) {
  // สร้าง front ใหม่ไม่ได้ ต้องคืนชนิดเดิม ไม่งั้นห้องจะเหลือ overview ไม่มี front
  const { error: revertError } = await db
    .from('cameras')
    .update({ kind: 'front' })
    .eq('id', existing!.id);
  console.error(
    revertError
      ? `คืนชนิดกล้องไม่สำเร็จ (${revertError.message}) กล้อง id ${existing!.id} ยังเป็น overview ต้องแก้ kind เป็น front เอง`
      : 'สร้างกล้อง front ใหม่ไม่สำเร็จ คืนกล้องเดิมเป็น front แล้ว',
  );
}
if (saveError) fail(`บันทึกกล้องไม่สำเร็จ: ${saveError.message}`);

// แทนเฉพาะบรรทัดของเรา ค่าอื่นในไฟล์คงไว้
const values: Record<string, string> = {
  [tokenName]: token,
  API_URL: 'http://127.0.0.1:3001',
};
const lines = existsSync(envPath) ? readFileSync(envPath, 'utf8').split('\n').filter(Boolean) : [];
for (const [name, value] of Object.entries(values)) {
  const index = lines.findIndex((line) => line.startsWith(`${name}=`));
  // API_URL ที่ตั้งไว้เองแล้วไม่ทับ
  if (name === 'API_URL' && index >= 0) continue;
  if (index >= 0) lines[index] = `${name}=${value}`;
  else lines.push(`${name}=${value}`);
}
mkdirSync(dirname(envPath), { recursive: true });
writeFileSync(envPath, `${lines.join('\n')}\n`, { mode: 0o600 });

if (toOverview) console.log(`เปลี่ยนกล้อง front เดิมของ ${roomName} เป็น overview แล้ว (คง id เดิม)`);
const label = isDoor ? 'ประตู' : isOverview ? 'ภาพรวม' : toOverview ? 'หน้าห้อง (บอร์ดใหม่)' : '';
console.log(`บันทึก token กล้อง${label}ของ ${roomName} แล้ว`);
