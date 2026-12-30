import { useEffect, useState } from 'react';

// เวลาเดินเองระหว่างเปิดหน้านี้ค้างไว้ คาบถัดไปกับเวลาที่เหลือจะได้ตรง
export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
