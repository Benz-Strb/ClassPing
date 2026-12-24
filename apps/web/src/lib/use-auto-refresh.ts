"use client";

import { useEffect, useRef } from "react";

// โหลดซ้ำเองเป็นระยะเฉพาะตอนเปิดแท็บอยู่ และโหลดทันทีเมื่อกลับมาที่แท็บ
// รอบก่อนยังไม่เสร็จจะไม่ยิงซ้อน พลาดแล้วรอรอบถัดไป ไม่รบกวนหน้าจอ
export function useAutoRefresh(refresh: () => Promise<unknown>, everyMs: number, enabled = true) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });

  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try { await latest.current(); } catch { /* รอรอบถัดไป */ } finally { busy = false; }
    };
    const timer = setInterval(() => void run(), everyMs);
    const onVisible = () => void run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs, enabled]);
}
