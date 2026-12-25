"use client";

import Image from "next/image";
import { useState } from "react";
import { pictureTints } from "@/lib/course-tint";
import { ui } from "@/lib/ui";
import { buildTimetableGrid, type TimetableEntry } from "../../../mobile/src/lib/timetable-grid";
import { Dialog } from "./dialog";
import { useT } from "@/lib/i18n";

export type { TimetableEntry };

export function WeeklyTimetable({ rows, title }: { rows: TimetableEntry[]; title: string }) {
  const t = useT();
  const [zoomed, setZoomed] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const grid = buildTimetableGrid(rows, undefined, undefined, pictureTints);
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(grid.xml.replace(/>([^<]+)</g, (_, text: string) => `>${t(text).replace(/^(\w{3})\w*day$/, "$1")}<`));
  if (!rows.length) return null;
  if (!grid.placements.length) return <p role="status">{t("ระบุวันและเวลาเรียนให้ครบเพื่อแสดงภาพตาราง")}</p>;

  async function download() {
    setDownloadError(false);
    try {
      const image = new window.Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = grid.width;
      canvas.height = grid.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      context.drawImage(image, 0, 0);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
      if (!blob) throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "ClassPing-timetable.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setDownloadError(true);
    }
  }

  const picture = <Image unoptimized src={src} width={grid.width} height={grid.height}
    alt={title} className="h-auto w-full rounded-xl border border-cp-border bg-white cp-paper" />;
  return (
    <section aria-label={title} className="min-w-0">
      <div className={ui.sectionHeader}>
        <h2>{title}</h2>
        <div className="-mx-2.5 flex flex-wrap">
          <button type="button" className={ui.link} onClick={() => setZoomed(true)}>{t("ขยายตาราง")}</button>
          <button type="button" className={ui.link} onClick={download}>{t("ดาวน์โหลด PNG")}</button>
        </div>
      </div>
      {downloadError && <p role="alert" className="mb-3">{t("สร้าง PNG ไม่สำเร็จ ")}<a href={src} download="ClassPing-timetable.svg">{t("ดาวน์โหลด SVG")}</a></p>}
      {picture}
      {!!grid.omitted && <p className="mt-2 text-sm text-cp-warning">{t(`ยังแสดงไม่ได้ ${grid.omitted} คาบ ตรวจวันและเวลาอีกครั้ง`)}</p>}
      <Dialog wide open={zoomed} title={title} onClose={() => setZoomed(false)}>
        <div className="overflow-auto" tabIndex={0}>
          <div style={{ minWidth: grid.width * 0.85 }}>{picture}</div>
        </div>
      </Dialog>
    </section>
  );
}
