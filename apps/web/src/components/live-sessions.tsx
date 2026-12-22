"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { addDays, bangkokDate, formatDate, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { LiveSession } from "@/lib/types";
import { ExamBadge } from "./exam-badge";

// กล้องเปิดและคาบเปลี่ยนสถานะเองตามเวลา
const REFRESH_MS = 30_000;

const STATUS = {
  upcoming: { label: "ยังไม่เริ่ม", tone: "neutral" },
  live: { label: "กำลังเรียน", tone: "live" },
  ended: { label: "จบแล้ว", tone: "neutral" },
} as const;

export function LiveSessions() {
  const router = useRouter();
  const today = bangkokDate(new Date());
  const [date, setDate] = useState(today);
  const [sessions, setSessions] = useState<LiveSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiFetch<LiveSession[]>(`/live/sessions?date=${date}`)
        .then((rows) => {
          if (cancelled) return;
          setSessions(rows);
          setError(null);
        })
        .catch(async (e: unknown) => {
          const message = await handleApiError(e, router);
          if (!cancelled) setError(message);
        });
    void load();
    const timer =
      date === today
        ? setInterval(() => {
            if (document.visibilityState === "visible") void load();
          }, REFRESH_MS)
        : undefined;
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [date, today, router]);

  function go(days: number) {
    setSessions(null);
    setError(null);
    setDate((d) => addDays(d, days));
  }

  return (
    <section className="live-sessions flex h-full min-h-0 flex-col gap-5 cp-enter">
      <header className={`${ui.pageHeader} shrink-0`}>
        <div>
          <h1>กล้องวงจรปิด</h1>
          <p className="mt-1 text-sm text-cp-muted">เห็นเฉพาะคาบของวิชาที่สอนและคาบสอบที่คุม กล้องเปิดเฉพาะช่วงที่มีคาบ</p>
        </div>
      </header>

      <div className={`${ui.dateToolbar} shrink-0`}>
        <button onClick={() => go(-1)} className={ui.dateToolbarBtn}>
          &lsaquo; วันก่อน
        </button>
        <h2 className="mx-1 text-base font-semibold">
          {date === today ? "วันนี้ · " : ""}
          {formatDate(date)}
        </h2>
        {date < today && (
          <button onClick={() => go(1)} className={ui.dateToolbarBtn}>
            วันถัดไป &rsaquo;
          </button>
        )}
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
        {error && <p role="alert" className="mb-4">{error}</p>}

        {sessions === null ? (
          !error && <p role="status" className={ui.feedback}>กำลังโหลด...</p>
        ) : sessions.length === 0 ? (
          <p className={ui.feedback}>ไม่มีคาบในวันนี้</p>
        ) : (
          <ul className="divide-y divide-cp-border overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">
            {sessions.map((s) => (
              <li
                key={s.id}
                className="flex min-h-[92px] flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4.5 hover:bg-cp-surface-subtle sm:px-5.5"
              >
                <span className="grid gap-0.5 text-base font-semibold text-cp-ink tabular-nums">
                  {formatTime(s.startsAt)}
                  <small className="text-xs font-normal text-cp-muted">{formatTime(s.endsAt)}</small>
                </span>
                <span className="grid flex-[1_1_170px] gap-1">
                  <strong className="font-semibold text-cp-ink">{s.courseCode} · {s.courseName}</strong>
                  <small className="text-[13px] text-cp-muted">{s.roomName || "ยังไม่ระบุห้อง"}</small>
                </span>
                {s.kind === "exam" && <ExamBadge title={s.title} />}
                <span className={badgeClass(STATUS[s.status].tone)}>
                  {s.status === "live" && <span className="cp-live-dot size-1.5 rounded-full bg-current" aria-hidden="true" />}
                  {STATUS[s.status].label}
                </span>
                <span className="ml-auto flex flex-wrap gap-2 text-sm max-sm:ml-0 max-sm:basis-full">
                  {!s.hasCamera && !s.hasDoorCamera ? (
                    <span className={badgeClass("neutral")}>ห้องนี้ไม่มีกล้อง</span>
                  ) : (
                    <>
                      {s.cameraOpen && (
                        <Link href={`/live/${s.id}`} className={`${ui.btnPrimary} !min-h-9 !px-3.5 !py-1 text-xs`}>
                          ดูสด
                        </Link>
                      )}
                      {s.status === "ended" && (
                        <Link href={`/live/${s.id}`} className={ui.btnSecondarySm}>
                          ดูย้อนหลัง
                        </Link>
                      )}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
