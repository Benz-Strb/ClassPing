import { useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "./popover";

// รายการที่กดดูทั้งหมดหรือย่อได้ ความสูงค่อยๆ เปลี่ยน ตอนย่อแถวที่เกินหายหลังพับเสร็จ
// ใส่ box ที่รายการ ถ้าแถวอยู่ลึกกว่านั้นใส่ data-rows ที่ตัวที่ครอบแถว
export function useFoldList<T extends HTMLElement>(limit: number) {
  const box = useRef<T>(null);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const from = useRef<number | null>(null);
  const moving = useRef<Animation | null>(null);

  function move(to: number, done?: () => void) {
    const height = from.current;
    from.current = null;
    if (!box.current || height === null) return;
    const animation = box.current.animate(
      [{ height: `${height}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }],
      { duration: 280, easing: "cubic-bezier(.22,1,.36,1)", fill: done ? "forwards" : "none" },
    );
    moving.current = animation;
    animation.onfinish = () => { moving.current = null; done?.(); };
  }

  useLayoutEffect(() => {
    // ย่อเสร็จแล้วเหลือแถวเท่าความสูงพอดี ปล่อยให้สูงตามเนื้อหา
    if (!all) { box.current?.getAnimations().forEach((animation) => animation.cancel()); return; }
    if (box.current) move(box.current.offsetHeight);
  }, [all]);

  function toggle() {
    const element = box.current;
    const next = !open;
    setOpen(next);
    if (!element || reducedMotion()) { setAll(next); return; }
    from.current = element.offsetHeight;
    moving.current?.cancel();
    moving.current = null;
    if (next) {
      // กดขยายทั้งที่ยังย่อไม่เสร็จ แถวยังอยู่ครบ
      if (all) move(element.offsetHeight);
      else setAll(true);
      return;
    }
    const extra = (element.querySelector("[data-rows]") ?? element).children[limit];
    if (!extra) { setAll(false); return; }
    move(extra.getBoundingClientRect().top - element.getBoundingClientRect().top, () => setAll(false));
  }
  return { box, open, limit: all ? undefined : limit, toggle };
}
