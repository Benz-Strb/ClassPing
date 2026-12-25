"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { pictureFonts, svgUrl, tableOnly } from "@/lib/timetable-picture";
import { useT } from "@/lib/i18n";
import { Dialog } from "./dialog";
import { Icon } from "./icon";
import { Notices } from "./notifications";

const MAX = 2.5;
const STEP = 1.25;

type Grid = { xml: string; width: number; height: number };

// ดูตารางเต็มจอ เปิดมาเห็นครบทั้งสัปดาห์ แล้วค่อยขยายหรือลากดูเฉพาะส่วน
export function TimetableViewer({ open, title, grid, onClose, actions }: { open: boolean; title: string; grid: Grid; onClose: () => void; actions?: ReactNode }) {
  const pushed = useRef(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  // กดย้อนกลับของเบราว์เซอร์ก็ปิดตาราง ไม่ออกจากหน้าที่เปิดอยู่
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
      <Table grid={grid} title={title} />
      <Notices />
    </Dialog>
  );
}

function Table({ grid, title }: { grid: Grid; title: string }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const middle = useRef<{ x: number; y: number } | null>(null);
  const [fonts, setFonts] = useState<string | null>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const table = tableOnly(grid, "", fonts ?? "");

  const whole = room ? Math.min(room.width / table.width, room.height / table.height, MAX) : 0;
  // จอมือถือย่อให้ครบแล้วอ่านไม่ออก เริ่มที่ขนาดอ่านได้แล้วเลื่อนดู
  const start = room && whole < 0.45 ? Math.min(0.7, Math.max(whole, room.height / table.height)) : whole;
  const scale = Math.max(whole, zoom ?? start);

  useEffect(() => {
    let live = true;
    void pictureFonts().then((css) => { if (live) setFonts(css); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setRoom({ width: element.offsetWidth, height: element.offsetHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const change = useCallback((factor: number) => {
    const element = box.current;
    if (!element) return;
    middle.current = {
      x: (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
      y: (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
    };
    // 0 คือพอดีจอ ย่อขยายหน้าต่างแล้วยังพอดีอยู่
    setZoom((now) => {
      const next = Math.min(MAX, Math.max(whole, now ?? start) * factor);
      return next <= whole + 0.01 ? 0 : next;
    });
  }, [whole, start]);

  // ขยายแล้วจุดกลางจอยังอยู่ที่เดิม
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !middle.current) return;
    element.scrollLeft = middle.current.x * element.scrollWidth - element.clientWidth / 2;
    element.scrollTop = middle.current.y * element.scrollHeight - element.clientHeight / 2;
    middle.current = null;
  }, [scale]);

  // ถ่างนิ้วบนแทร็กแพดหรือ Ctrl กับล้อเมาส์ ให้ขยายตารางแทนทั้งหน้าเว็บ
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
  const wide = table.width * scale;
  const tall = table.height * scale;
  const movable = !!room && (wide > room.width + 1 || tall > room.height + 1);

  return (
    <>
      <div ref={box} role="region" aria-label={title} tabIndex={0} className="cp-viewer-box" data-movable={movable}
        onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release}>
        {room && fonts !== null && <Image unoptimized src={svgUrl(table.xml)} width={table.width} height={table.height} alt={title} draggable={false}
          className="cp-paper max-w-none rounded-xl bg-white" style={{ width: Math.floor(wide), height: Math.floor(tall) }} />}
      </div>
      <div className="cp-viewer-zoom">
        <button type="button" aria-label={t("ย่อรูป")} disabled={!room || scale <= whole + 0.005} onClick={() => change(1 / STEP)}><Icon name="minus" /></button>
        <button type="button" className="px-3 text-sm" disabled={!room || scale <= whole + 0.005} onClick={() => setZoom(0)}>{t("พอดีจอ")}</button>
        <button type="button" aria-label={t("ขยายรูป")} disabled={!room || scale >= MAX - 0.005} onClick={() => change(STEP)}><Icon name="plus" /></button>
      </div>
    </>
  );
}
