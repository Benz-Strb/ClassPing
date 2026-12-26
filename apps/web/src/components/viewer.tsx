"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { Notices } from "./notifications";

const STEP = 1.25;
const PAPER_EDGE = 16;

type Size = { width: number; height: number };
// whole เห็นครบทั้งภาพ start ขนาดตอนเปิดมา max ขยายได้มากสุด
type Fit = { whole: number; start: number; max: number };

// หน้าต่างดูภาพเต็มจอ
export function ViewerDialog({ open, title, onClose, actions, children }: { open: boolean; title: string; onClose: () => void; actions?: ReactNode; children: ReactNode }) {
  const pushed = useRef(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  // กดย้อนกลับของเบราว์เซอร์ก็ปิดหน้าต่าง ไม่ออกจากหน้าที่เปิดอยู่
  useEffect(() => {
    if (!open) return;
    if (!pushed.current) {
      pushed.current = true;
      window.history.pushState(null, "", window.location.href);
    }
    const back = () => { pushed.current = false; close.current(); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [open]);

  // กดปิดซ้ำเร็ว ๆ ต้องไม่ย้อนเลยไปอีกหน้า
  const hide = () => {
    if (!pushed.current) return;
    pushed.current = false;
    window.history.back();
  };

  return (
    <Dialog open={open} title={title} onClose={hide} className="cp-viewer" actions={actions}>
      {children}
      <Notices />
    </Dialog>
  );
}

// ย่อ ขยาย และลากดูเฉพาะส่วน width กับ height คือขนาดที่ scale 1
// paper คือเอกสาร วางบนพื้นสีอ่อนให้เห็นขอบกระดาษ
export function ZoomBox({ title, width, height, fit, note, paper = false, children }: Size & { title: string; fit: (room: Size) => Fit; note?: string; paper?: boolean; children: (scale: number) => ReactNode }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const middle = useRef<{ x: number; y: number } | null>(null);
  const [room, setRoom] = useState<Size | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const { whole, start, max } = room ? fit(room) : { whole: 0, start: 0, max: 0 };
  const scale = Math.max(whole, zoom ?? start);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const edge = paper ? PAPER_EDGE * 2 : 0;
    const measure = () => setRoom({ width: element.offsetWidth - edge, height: element.offsetHeight - edge });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [paper]);

  const change = useCallback((factor: number) => {
    const element = box.current;
    if (!element) return;
    middle.current = {
      x: (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
      y: (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
    };
    // 0 คือพอดีจอ ย่อขยายหน้าต่างแล้วยังพอดีอยู่
    setZoom((now) => {
      const next = Math.min(max, Math.max(whole, now ?? start) * factor);
      return next <= whole + 0.01 ? 0 : next;
    });
  }, [whole, start, max]);

  // ขยายแล้วจุดกลางจอยังอยู่ที่เดิม
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !middle.current) return;
    element.scrollLeft = middle.current.x * element.scrollWidth - element.clientWidth / 2;
    element.scrollTop = middle.current.y * element.scrollHeight - element.clientHeight / 2;
    middle.current = null;
  }, [scale]);

  // ถ่างนิ้วบนแทร็กแพดหรือ Ctrl กับล้อเมาส์ ให้ขยายภาพแทนทั้งหน้าเว็บ
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      change(Math.exp(-Math.max(-40, Math.min(40, event.deltaY)) / 120));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [change]);

  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const element = event.currentTarget;
    drag.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
    element.setPointerCapture(event.pointerId);
  };
  const pull = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    event.currentTarget.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
    event.currentTarget.scrollTop = drag.current.top - (event.clientY - drag.current.y);
  };
  const release = () => { drag.current = null; };
  const movable = !!room && (width * scale > room.width + 1 || height * scale > room.height + 1);

  return (
    <>
      <div ref={box} role="region" aria-label={title} tabIndex={0} className="cp-viewer-box" data-movable={movable} data-paper={paper}
        onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release}>
        {room && (paper ? <div style={{ padding: PAPER_EDGE }}>{children(scale)}</div> : children(scale))}
      </div>
      <div className="cp-viewer-zoom">
        {note && <span className="mr-3 self-center text-sm text-cp-muted">{note}</span>}
        <button type="button" aria-label={t("ย่อรูป")} disabled={!room || scale <= whole + 0.005} onClick={() => change(1 / STEP)}><Icon name="minus" /></button>
        <button type="button" className="px-3 text-sm" disabled={!room || scale <= whole + 0.005} onClick={() => setZoom(0)}>{t("พอดีจอ")}</button>
        <button type="button" aria-label={t("ขยายรูป")} disabled={!room || scale >= max - 0.005} onClick={() => change(STEP)}><Icon name="plus" /></button>
      </div>
    </>
  );
}
