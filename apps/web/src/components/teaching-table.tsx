"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { drawTable, fullPicture, pictureFonts, toPng } from "@/lib/timetable-picture";
import type { Course, Schedule } from "@/lib/types";
import { ui } from "@/lib/ui";
import type { TimetableEntry } from "../../../mobile/src/lib/timetable-grid";
import { Icon } from "./icon";
import { notify } from "./notifications";
import { TimetableViewer } from "./timetable-viewer";
import { useWebUser } from "./web-access";

// เรียงวันเหมือนตารางหน้าแรก
const LOOK = { days: [1, 2, 3, 4, 5, 6, 0], compact: true };

// ตารางสอนประจำของทุกวิชา ไม่รวมคาบที่งดหรือสอบเฉพาะสัปดาห์นี้ โหลดตอนกดจะได้ตรงกับที่เพิ่งแก้
export function TeachingTable({ courses }: { courses: Course[] }) {
  const t = useT();
  const user = useWebUser();
  const [busy, setBusy] = useState<"view" | "save" | null>(null);
  const [rows, setRows] = useState<TimetableEntry[]>([]);
  const [open, setOpen] = useState(false);
  const title = t("ตารางสอน");

  async function load() {
    const all = await Promise.all(courses.map(async (course) => (await apiFetch<Schedule[]>(`/courses/${course.id}/schedules`)).map((slot) => ({
      courseCode: course.code, courseName: course.name, section: course.section ?? "", roomName: slot.roomName, teacherName: "",
      weekday: slot.weekday, startTime: slot.startTime.slice(0, 5), endTime: slot.endTime.slice(0, 5),
    }))));
    return all.flat();
  }

  async function run(kind: "view" | "save") {
    setBusy(kind);
    try {
      const slots = open ? rows : await load();
      if (!slots.length) return notify(t("ยังไม่มีตารางประจำ"), "error");
      if (kind === "view") {
        setRows(slots);
        setOpen(true);
        return;
      }
      const blob = await toPng(fullPicture(drawTable(slots, t, LOOK), title, user?.fullName ?? "", await pictureFonts()));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${title}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      notify(t(kind === "view" ? "โหลดตารางไม่สำเร็จ ลองอีกครั้ง" : "สร้างรูปไม่สำเร็จ ลองอีกครั้ง"), "error");
    } finally {
      setBusy(null);
    }
  }

  const save = (
    <button type="button" className={ui.btnSecondarySm} disabled={!!busy} onClick={() => void run("save")}>
      <Icon name="download" className="size-4.5" /><span className="cp-wide-label">{t(busy === "save" ? "กำลังสร้างรูป" : "ดาวน์โหลดรูป")}</span>
    </button>
  );
  return (
    <div className="flex gap-2">
      <button type="button" className={ui.btnSecondarySm} disabled={!!busy} onClick={() => void run("view")}>
        <Icon name="expand" className="size-4.5" /><span className="cp-wide-label">{t("ดูเต็มจอ")}</span>
      </button>
      {save}
      {rows.length > 0 && <TimetableViewer open={open} title={title} grid={drawTable(rows, t, { ...LOOK, hourWidth: 142 })} onClose={() => setOpen(false)} actions={save} />}
    </div>
  );
}
