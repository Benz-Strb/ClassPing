import { useEffect, useState } from 'react';

const STEP = 15_000;

// เวลาเดินเองระหว่างเปิดหน้านี้ค้างไว้ คาบถัดไปกับเวลาที่เหลือจะได้ตรง
export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    // เพิ่งออกไปแป๊บเดียว เวลาบนจอยังใช้ได้ กลับมาแล้วไม่ต้องวาดหน้าซ้ำ
    setNow(last => Date.now() - last < STEP ? last : Date.now());
    const timer = setInterval(() => setNow(Date.now()), STEP);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
