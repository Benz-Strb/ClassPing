"use client";

import Image from "next/image";
import { useState } from "react";
import { drawTable, svgUrl } from "@/lib/timetable-picture";
import { ui } from "@/lib/ui";
import type { TimetableEntry } from "../../../mobile/src/lib/timetable-grid";
import { Icon } from "./icon";
import { TimetableViewer } from "./timetable-viewer";
import { useT } from "@/lib/i18n";

export type { TimetableEntry };

// ภาพตารางจากไฟล์ที่นำเข้า ไว้ตรวจก่อนบันทึก
export function WeeklyTimetable({ rows, title }: { rows: TimetableEntry[]; title: string }) {
  const t = useT();
  const [zoomed, setZoomed] = useState(false);
  if (!rows.length) return null;
  const grid = drawTable(rows, t);
  if (!grid.placements.length) return <p role="status">{t("ระบุวันและเวลาเรียนให้ครบเพื่อแสดงภาพตาราง")}</p>;

  return (
    <section aria-label={title} className="min-w-0">
      <div className={ui.sectionHeader}>
        <h2>{title}</h2>
        <button type="button" className={ui.btnSecondarySm} onClick={() => setZoomed(true)}>
          <Icon name="expand" className="size-4.5" />{t("ดูเต็มจอ")}
        </button>
      </div>
      <Image unoptimized src={svgUrl(grid.xml)} width={grid.width} height={grid.height} alt={title} onClick={() => setZoomed(true)}
        className="h-auto w-full cursor-zoom-in rounded-xl border border-cp-border bg-white cp-paper" />
      {!!grid.omitted && <p className="mt-2 text-sm text-cp-warning">{t(`ยังแสดงไม่ได้ ${grid.omitted} คาบ ตรวจวันและเวลาอีกครั้ง`)}</p>}
      <TimetableViewer open={zoomed} title={title} grid={zoomed ? drawTable(rows, t, { hourWidth: 140 }) : grid} onClose={() => setZoomed(false)} />
    </section>
  );
}
