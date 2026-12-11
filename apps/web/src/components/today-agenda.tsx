"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { bangkokDate, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { LiveSession } from "@/lib/types";

const LABEL = { upcoming: "ยังไม่เริ่ม", live: "กำลังเรียน", ended: "จบแล้ว" };

export function TodayAgenda() {
  const [sessions, setSessions] = useState<LiveSession[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    apiFetch<LiveSession[]>(`/live/sessions?date=${bangkokDate(new Date())}`)
      .then(value => { if (active) setSessions(value); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision]);
  return (
    <section className={ui.surface} aria-labelledby="today-agenda-title">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h2 id="today-agenda-title">คาบเรียนวันนี้</h2>
        <Link href="/live" className="inline-flex min-h-10 items-center text-sm font-medium text-cp-action-hover no-underline hover:underline">
          ดูคาบและกล้อง &rsaquo;
        </Link>
      </div>
      {error ? (
        <div className="space-y-3">
          <p className="text-sm text-cp-muted">ยังโหลดคาบเรียนไม่ได้</p>
          <button
            type="button"
            onClick={() => { setError(false); setSessions(null); setRevision(v => v + 1); }}
            className={ui.btnSecondary}
          >
            ลองใหม่
          </button>
        </div>
      ) : !sessions ? (
        <p role="status" className="text-sm">กำลังโหลดคาบเรียน...</p>
      ) : !sessions.length ? (
        <p className="py-4 text-sm text-cp-muted">ไม่มีคาบเรียนหรือคาบสอบในวันนี้</p>
      ) : (
        <ul className="grid">
          {sessions.map(session => (
            <li
              className="grid grid-cols-[56px_minmax(0,1fr)] items-start gap-3 border-t border-cp-border py-4.5 sm:grid-cols-[72px_minmax(0,1fr)_auto] sm:gap-4.5"
              key={session.id}
            >
              <div className="grid gap-0.5 text-base font-semibold text-cp-ink tabular-nums">
                <span>{formatTime(session.startsAt)}</span>
                <small className="text-xs font-normal text-cp-muted">{formatTime(session.endsAt)}</small>
              </div>
              <div className="grid min-w-0 gap-1">
                <strong className="font-semibold text-cp-ink [overflow-wrap:anywhere]">
                  {session.courseCode} · {session.courseName}
                </strong>
                <p className="text-[13px] text-cp-muted">
                  {session.roomName || "ยังไม่ระบุห้อง"}
                  {session.kind === "exam" ? " · คาบสอบ" : " · คาบเรียน"}
                </p>
              </div>
              <span
                className={`max-sm:col-start-2 max-sm:justify-self-start ${badgeClass(
                  session.status === "live" ? "live" : "neutral",
                )}`}
                data-state={session.status}
              >
                {session.status === "live" && <span className="cp-live-dot size-1.5 rounded-full bg-current" aria-hidden="true" />}
                {LABEL[session.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
