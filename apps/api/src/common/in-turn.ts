import { dbError } from './db-error.js';

// ฐานข้อมูลไม่ตอบ งานก่อนหน้าอาจค้างหลายนาที คนที่รออยู่ให้ไปลองใหม่ ไม่ต้องรอจนจบ
const MAX_WAIT_MS = 15_000;

// ทำทีละงานตามลำดับที่เข้ามา งานก่อนหน้าพังก็ทำงานถัดไปต่อ
// งานที่ค้างยังอาจบันทึกได้อยู่ จึงไม่ให้งานอื่นแทรกจนกว่าจะจบ
export function inTurn() {
  let last: Promise<void> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      let gaveUp = false;
      const timer = setTimeout(() => {
        gaveUp = true;
        reject(dbError());
      }, MAX_WAIT_MS);
      last = last.then(async () => {
        if (gaveUp) return;
        clearTimeout(timer);
        try {
          resolve(await job());
        } catch (error) {
          reject(error);
        }
      });
    });
}
