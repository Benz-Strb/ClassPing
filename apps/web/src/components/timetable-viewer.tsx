"use client";

import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { pictureFonts, svgUrl, tableOnly } from "@/lib/timetable-picture";
import { ViewerDialog, ZoomBox } from "./viewer";

const MAX = 2.5;

type Grid = { xml: string; width: number; height: number };

// ดูตารางเต็มจอ เปิดมาเห็นครบทั้งสัปดาห์ แล้วค่อยขยายหรือลากดูเฉพาะส่วน
export function TimetableViewer({ open, title, grid, onClose, actions }: { open: boolean; title: string; grid: Grid; onClose: () => void; actions?: ReactNode }) {
  return (
    <ViewerDialog open={open} title={title} onClose={onClose} actions={actions}>
      <Table grid={grid} title={title} />
    </ViewerDialog>
  );
}

function Table({ grid, title }: { grid: Grid; title: string }) {
  const [fonts, setFonts] = useState<string | null>(null);
  const table = tableOnly(grid, "", fonts ?? "");

  useEffect(() => {
    let live = true;
    void pictureFonts().then((css) => { if (live) setFonts(css); });
    return () => { live = false; };
  }, []);

  return (
    <ZoomBox title={title} width={table.width} height={table.height} fit={(room) => {
      const whole = Math.min(room.width / table.width, room.height / table.height, MAX);
      // จอมือถือย่อให้ครบแล้วอ่านไม่ออก เริ่มที่ขนาดอ่านได้แล้วเลื่อนดู
      return { whole, start: whole < 0.45 ? Math.min(0.7, Math.max(whole, room.height / table.height)) : whole, max: MAX };
    }}>
      {(scale) => fonts !== null && <Image unoptimized src={svgUrl(table.xml)} width={table.width} height={table.height} alt={title} draggable={false}
        className="cp-paper max-w-none rounded-xl bg-white" style={{ width: Math.floor(table.width * scale), height: Math.floor(table.height * scale) }} />}
    </ZoomBox>
  );
}
