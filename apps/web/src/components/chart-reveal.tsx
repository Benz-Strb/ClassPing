"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// กราฟเริ่มขยับเมื่อเลื่อนมาเห็น เล่นครั้งเดียว
export function ChartReveal({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { rootMargin: "0px 0px -40px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={box} className="cp-chart min-w-0" data-shown={shown}>{children}</div>;
}
