"use client";

import { useEffect, useRef, useState } from "react";

// คำอธิบายเล็กของทุกจุดที่มี data-tip ใช้ตัวเดียวทั้งเว็บ
export function Tooltip() {
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const place = () => {
      const element = box.current;
      if (!element) return;
      const { offsetWidth: width, offsetHeight: height } = element;
      const { x, y } = point.current;
      element.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, x - width / 2))}px`;
      element.style.top = `${y - height - 14 < 8 ? y + 18 : y - height - 14}px`;
    };
    const show = (target: Element | null | undefined, x: number, y: number) => {
      point.current = { x, y };
      setText(target?.getAttribute("data-tip") || null);
      place();
    };
    const pointer = (event: PointerEvent) => show((event.target as Element).closest?.("[data-tip]"), event.clientX, event.clientY);
    const focus = (event: FocusEvent) => {
      const target = (event.target as Element).closest?.("[data-tip]");
      if (!target?.matches(":focus-visible")) return setText(null);
      const rect = target.getBoundingClientRect();
      show(target, rect.x + rect.width / 2, rect.y + Math.min(20, rect.height));
    };
    const hide = () => setText(null);
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    document.addEventListener("pointermove", pointer);
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("focusin", focus);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointermove", pointer);
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", key);
    };
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element || !text) return;
    const { x, y } = point.current;
    element.style.left = `${Math.max(8, Math.min(innerWidth - element.offsetWidth - 8, x - element.offsetWidth / 2))}px`;
    element.style.top = `${y - element.offsetHeight - 14 < 8 ? y + 18 : y - element.offsetHeight - 14}px`;
  }, [text]);

  return text ? <div ref={box} className="cp-tip" aria-hidden="true">{text}</div> : null;
}
