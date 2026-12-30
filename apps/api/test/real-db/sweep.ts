import { connect, loadEnv, removeTestData } from './real-db.js';

async function removeOld() {
  const { db } = await connect();
  const { people, rooms } = await removeTestData(db);
  if (people || rooms) console.log(`ลบข้อมูลทดสอบที่ค้างอยู่: บัญชี ${people} ห้อง ${rooms}`);
}

// รอบก่อนถูกปิดกลางคันอาจทิ้งข้อมูลทดสอบไว้ เก็บทั้งก่อนเริ่มและหลังจบ
export default async function sweep() {
  loadEnv();
  await removeOld();
  return removeOld;
}
