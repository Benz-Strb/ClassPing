"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ui } from "@/lib/ui";
import { buildTimetableGrid, type TimetableEntry } from "../../../mobile/src/lib/timetable-grid";

export type { TimetableEntry };

export function WeeklyTimetable({ rows, title }: { rows: TimetableEntry[]; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [downloadError, setDownloadError] = useState(false);
  const grid = buildTimetableGrid(rows);
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(grid.xml);
  if (!rows.length) return null;
  if (!grid.placements.length) return <p role="status" className={ui.feedback}>ระบุวันและเวลาเรียนให้ครบเพื่อแสดงภาพตาราง</p>;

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
    alt={title} className="h-auto w-full rounded-lg border border-cp-border bg-white" />;
  return <section aria-label={title} className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium text-cp-ink">{title}</h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ui.btnSecondarySm} onClick={() => dialog.current?.showModal()}>ขยายตาราง</button>
        <button type="button" className={ui.btnSecondarySm} onClick={download}>ดาวน์โหลด PNG</button>
      </div>
    </div>
    {downloadError && <p role="alert">สร้าง PNG ไม่สำเร็จ <a href={src} download="ClassPing-timetable.svg">ดาวน์โหลด SVG</a></p>}
    {picture}
    {!!grid.omitted && <p className="text-sm text-cp-warning">ยังแสดงไม่ได้ {grid.omitted} คาบ กรุณาตรวจวันและเวลา</p>}
    <dialog ref={dialog} aria-label={title} className="m-auto max-h-[94dvh] w-[96vw] max-w-none rounded-2xl bg-white p-4 backdrop:bg-black/50">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3>{title}</h3>
        <button type="button" className={ui.btnSecondary} onClick={() => dialog.current?.close()}>ปิด</button>
      </div>
      <div className="max-h-[74dvh] overflow-auto" tabIndex={0}>
        <div style={{ minWidth: grid.width * 0.85 }}>{picture}</div>
      </div>
    </dialog>
  </section>;
}
