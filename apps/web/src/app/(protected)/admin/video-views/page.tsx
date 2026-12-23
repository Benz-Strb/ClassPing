"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DateInput } from "@/components/controls";
import { RetryButton } from "@/components/retry-button";
import type { VideoView } from "@/lib/admin";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { addDays, bangkokDate, formatDay, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import { TableSkeleton, TextBone, titleWidth } from "@/components/skeleton";

const KINDS = { live: "ดูสด", playback: "ดูย้อนหลัง", download: "ดาวน์โหลด" } as const;
const dateTime = (iso: string) => `${formatDay(bangkokDate(new Date(iso)))} ${formatTime(iso)}`;

export default function AdminVideoViewsPage() {
  const router = useRouter();
  const [today] = useState(() => bangkokDate(new Date()));
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [rows, setRows] = useRemembered<VideoView[]>(`video-views:${from}:${to}`);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<VideoView[]>(`/admin/video-views?from=${from}&to=${to}`)
      .then((data) => { if (!cancelled) { setRows(data); setError(null); } })
      .catch(async (value: unknown) => {
        const message = await handleApiError(value, router);
        if (!cancelled) setError(message);
      });
    return () => { cancelled = true; };
  }, [from, to, router, setRows]);

  function change(setter: (value: string) => void, value: string) {
    if (!value) return;
    setError(null);
    setter(value);
  }

  return (
    <>
      <header className={ui.pageHeader}><h1>ประวัติการดูกล้อง</h1></header>
      <section className={ui.surface} aria-label="รายการดูกล้อง">
        <div className="mb-3 grid grid-cols-2 gap-3.5 sm:max-w-md">
          <label className={ui.fieldLabel}>ตั้งแต่<DateInput value={from} max={to} onChange={(event) => change(setFrom, event.target.value)} /></label>
          <label className={ui.fieldLabel}>ถึง<DateInput value={to} min={from} max={today} onChange={(event) => change(setTo, event.target.value)} /></label>
        </div>
        {error && <p role="alert" className="mb-3">{error}</p>}
        {rows === null ? (
          error ? <RetryButton /> : (
            <TableSkeleton
              className="!min-w-[720px]"
              head={["เวลา", "ผู้ดู", "การดู", "คาบ"].map((label) => ({ label }))}
              cells={(index) => (
                <>
                  <td><TextBone className="w-36" /></td>
                  <td><strong className="block"><TextBone className="w-32" /></strong><span className="block text-sm"><TextBone className="w-40" /></span></td>
                  <td><TextBone className="w-16" /></td>
                  <td><span className="block"><TextBone className={titleWidth(index)} /></span><span className="block text-sm"><TextBone className="w-44" /></span></td>
                </>
              )}
            />
          )
        ) : rows.length === 0 ? (
          <p className="text-cp-muted">ไม่มีใครดูกล้องในช่วงนี้</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className="!min-w-[720px]">
              <thead><tr><th scope="col">เวลา</th><th scope="col">ผู้ดู</th><th scope="col">การดู</th><th scope="col">คาบ</th></tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.viewedAt}-${index}`}>
                    <td className="whitespace-nowrap">
                      {dateTime(row.viewedAt)}
                      {formatTime(row.until) !== formatTime(row.viewedAt) && `–${formatTime(row.until)}`}
                    </td>
                    <td>
                      <strong className="block font-semibold">{row.viewerName || row.viewerEmail}</strong>
                      {row.viewerName && <span className="block text-sm text-cp-muted">{row.viewerEmail}</span>}
                      {!row.isTeacherOfCourse && <span className={`mt-1 ${badgeClass("warning")}`}>ไม่ใช่ผู้สอนวิชานี้</span>}
                    </td>
                    <td className="whitespace-nowrap">{KINDS[row.kind]}</td>
                    <td>
                      <span className="block">{row.courseCode} {row.courseName}</span>
                      <span className="block text-sm text-cp-muted">{dateTime(row.startsAt)}, {row.roomName}{row.sessionKind === "exam" && `, ${row.sessionTitle || "สอบ"}`}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
