"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const EASE = "cubic-bezier(.22,1,.36,1)";
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ปิดกล่องจริงทันทีจะได้ไม่รับแป้นต่อ แล้วให้ตัวที่คัดลอกไว้จางหายแทน
function fadeOut(box: HTMLElement) {
  const copy = box.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  for (const element of [copy, ...copy.querySelectorAll("[id]")]) element.removeAttribute("id");
  box.after(copy);
  copy.showPopover();
  const lists = copy.querySelectorAll("[role=listbox]");
  box.querySelectorAll("[role=listbox]").forEach((list, index) => { lists[index].scrollTop = list.scrollTop; });
  copy.animate(
    [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.98)" }],
    { duration: 130, easing: "ease-out", fill: "forwards" },
  ).onfinish = () => copy.remove();
}

// เปิดปิดกล่องที่เด้งจากช่องกรอก ใช้คีย์บอร์ดแล้วไม่เล่น effect
export function usePopover() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);

  const show = useCallback((byKeyboard = false) => {
    keyboard.current = byKeyboard;
    setOpen(true);
  }, []);
  const hide = useCallback((byKeyboard = false) => {
    const box = boxRef.current;
    if (box && !byKeyboard && !reducedMotion()) fadeOut(box);
    setOpen(false);
  }, []);
  return { open, show, hide, boxRef, keyboard };
}

// วางใต้ช่องกรอก ถ้าที่ไม่พอวางเหนือแทน
function place(box: HTMLElement | null, anchor: HTMLElement | null, matchWidth: boolean) {
  const target = anchor?.getBoundingClientRect();
  if (!box || !target) return false;
  if (matchWidth) box.style.minWidth = `${target.width}px`;
  const { offsetHeight: height, offsetWidth: width } = box;
  const above = target.bottom + height + 10 > innerHeight && target.top - height - 10 > 0;
  box.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, target.left))}px`;
  box.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, above ? target.top - height - 6 : target.bottom + 6))}px`;
  box.style.transformOrigin = above ? "20px 100%" : "20px 0";
  return above;
}

export function Popover({
  anchor,
  boxRef,
  keyboard,
  onDismiss,
  matchWidth = false,
  label,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  keyboard: RefObject<boolean>;
  onDismiss: () => void;
  matchWidth?: boolean;
  label: string;
  children: ReactNode;
}) {
  const dismiss = useEffectEvent(onDismiss);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.showPopover();
    const above = place(box, anchor.current, matchWidth);
    if (!keyboard.current && !reducedMotion()) {
      box.animate(
        [{ opacity: 0, transform: `translateY(${above ? 4 : -4}px) scale(.96)` }, { opacity: 1, transform: "none" }],
        { duration: 210, easing: EASE },
      );
    }
  }, [anchor, boxRef, keyboard, matchWidth]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      // ระหว่างเปลี่ยนโหมดหรือภาษา ทั้งหน้าเป็นภาพ การกดจะไปโดน html ไม่นับว่ากดข้างนอก
      const { themeMoving, langMoving } = document.documentElement.dataset;
      if (event.target === document.documentElement && (themeMoving ?? langMoving) !== undefined) return;
      const target = event.target as Node;
      if (!boxRef.current?.contains(target) && !anchor.current?.contains(target)) dismiss();
    };
    const follow = () => { place(boxRef.current, anchor.current, matchWidth); };
    const moved = (event: Event) => {
      if (!boxRef.current?.contains(event.target as Node)) follow();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", moved, true);
    window.addEventListener("resize", follow);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", follow);
    };
  }, [anchor, boxRef, matchWidth]);

  // อยู่ใน dialog ต้องวางไว้ข้างใน ไม่งั้นกดไม่ได้
  const root = anchor.current?.closest("dialog") ?? document.body;
  return createPortal(
    <div
      ref={boxRef}
      popover="manual"
      className="cp-pop"
      role="group"
      aria-label={label}
      onMouseDown={(event) => {
        if (!(event.target as HTMLElement).closest("input")) event.preventDefault();
      }}
    >
      {children}
    </div>,
    root,
  );
}
