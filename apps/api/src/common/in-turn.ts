// ฐานข้อมูลไม่ตอบ คำขอหนึ่งอาจค้างหลายนาที คนอื่นที่ต่อคิวอยู่ไม่ต้องรอนานขนาดนั้น
const MAX_WAIT_MS = 15_000;

// ทำทีละงานตามลำดับที่เข้ามา งานก่อนหน้าพังก็ทำงานถัดไปต่อ
export function inTurn() {
  let last: Promise<void> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    let done = () => {};
    const run = last.then(async () => {
      const timer = setTimeout(done, MAX_WAIT_MS);
      try {
        return await job();
      } finally {
        clearTimeout(timer);
        done();
      }
    });
    last = new Promise<void>((resolve) => (done = resolve));
    return run;
  };
}
