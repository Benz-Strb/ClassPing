"use client";

import { useEffect, useRef } from 'react';

export function LoginBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let visible = true;
    const update = () => {
      if (ref.current) ref.current.dataset.paused = String(document.hidden || !visible);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    if (ref.current) observer.observe(ref.current);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return (
    <div ref={ref} className="signin-backdrop pointer-events-none absolute inset-0 overflow-clip bg-[#172d44]" aria-hidden="true">
      <div className="signin-mist absolute inset-x-[-12%] top-[35%] bottom-0 bg-[radial-gradient(ellipse_at_45%_42%,rgba(170,204,235,0.28),transparent_66%)]" />
    </div>
  );
}
