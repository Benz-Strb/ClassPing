"use client";

import { useRouter } from "next/navigation";
import { RetryButton } from "@/components/retry-button";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { VideoView } from "@/lib/admin";
import { addDays, bangkokDate, formatBuddhistDate, formatTime } from "@/lib/time";

const KINDS = { live: "ดูสด", playback: "ดูย้อนหลัง", download: "ดาวน์โหลด" } as const;
const dateTime = (iso: string) => `${formatBuddhistDate(bangkokDate(new Date(iso)))} ${formatTime(iso)}`;

export default function AdminVideoViewsPage() {
  const router = useRouter();
  const [today] = useState(() => bangkokDate(new Date()));
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<VideoView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<VideoView[]>(`/admin/video-views?from=${from}&to=${to}`)
      .then((data) => { if (!cancelled) { setRows(data); setError(null); } })
      .catch(async (value: unknown) => {
        const message = await handleApiError(value, router);
        if (!cancelled) setError(message);
      });
    return () => { cancelled = true; };
  }, [from, to, router]);

  function change(setter: (value: string) => void, value: string) {
    if (!value) return;
    setRows(null);
    setError(null);
    setter(value);
  }

  return (
    <section aria-labelledby="video-views-title" className="space-y-5 cp-enter">
      <div className={ui.pageHeader}>
        <div>
          <h2 id="video-views-title">ประวัติการดูกล้อง</h2>
          <p className="mt-1 text-sm text-cp-muted">ตรวจสอบรายการดูสด ดูย้อนหลัง และการดาวน์โหลดวิดีโอตามช่วงวันที่</p>
        </div>
        {rows && <span className={badgeClass("info")}>{rows.length} รายการ</span>}
      </div>
      <div className={`${ui.surface} flex flex-wrap gap-4 !p-4`}>
        <label className={ui.fieldLabel}>
          <span>ตั้งแต่วันที่</span>
          <input type="date" value={from} max={to} onChange={(event) => change(setFrom, event.target.value)} />
        </label>
        <label className={ui.fieldLabel}>
          <span>ถึงวันที่</span>
          <input type="date" value={to} min={from} onChange={(event) => change(setTo, event.target.value)} />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows === null ? (
        error ? <RetryButton /> : <p role="status" className={ui.feedback}>กำลังโหลดประวัติ...</p>
      ) : rows.length === 0 ? (
        <p className={ui.feedback}>ไม่มีการดูกล้องในช่วงนี้</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="px-4 py-3">เวลา</th>
                <th className="px-4 py-3">ผู้ดู</th>
                <th className="px-4 py-3">การดู</th>
                <th className="px-4 py-3">วิชา</th>
                <th className="px-4 py-3">ห้อง</th>
                <th className="px-4 py-3">คาบ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.viewedAt}-${index}`} className={row.isTeacherOfCourse ? undefined : "bg-cp-warning-bg/45"}>
                  <td className="px-4 py-3 font-medium text-cp-ink">
                    {dateTime(row.viewedAt)}
                    {formatTime(row.until) !== formatTime(row.viewedAt) && `-${formatTime(row.until)}`}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-cp-ink">{row.viewerName || row.viewerEmail}</span>
                    {row.viewerName && <span className="block text-xs text-cp-muted">{row.viewerEmail}</span>}
                    {!row.isTeacherOfCourse && <span className={`mt-1 ${badgeClass("warning")}`}>ไม่ใช่ผู้สอนวิชานี้</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={badgeClass(row.kind === "download" ? "warning" : "info")}>{KINDS[row.kind]}</span>
                  </td>
                  <td className="px-4 py-3">{row.courseCode} {row.courseName}</td>
                  <td className="px-4 py-3 text-cp-muted">{row.roomName}</td>
                  <td className="px-4 py-3">
                    {dateTime(row.startsAt)}
                    {row.sessionKind === "exam" && <span className="block text-xs text-cp-muted">สอบ{row.sessionTitle ? ` · ${row.sessionTitle}` : ""}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
