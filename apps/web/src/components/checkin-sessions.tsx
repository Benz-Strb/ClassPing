"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { addDays, bangkokDate, formatDate, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { SessionView } from "@/lib/types";
import { ExamBadge } from "./exam-badge";

const STATUS = {
  upcoming: { label: "ยังไม่เริ่ม", tone: "neutral" },
  live: { label: "กำลังเรียน", tone: "live" },
  ended: { label: "จบแล้ว", tone: "neutral" },
} as const;

export function CheckinSessions() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const today = bangkokDate(new Date());
  const [date, setDate] = useState(today);
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<SessionView[]>(`/courses/${id}/sessions?from=${date}&to=${date}`)
      .then((rows) => {
        if (!cancelled) setSessions(rows);
      })
      .catch(async (e: unknown) => {
        const message = await handleApiError(e, router);
        if (!cancelled) setError(message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, date, router]);

  function go(days: number) {
    setSessions(null);
    setError(null);
    setDate((d) => addDays(d, days));
  }

  return (
    <section className="space-y-5 cp-enter">
      <div className={ui.dateToolbar}>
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

      {error && <p role="alert">{error}</p>}

      {sessions === null ? (
        !error && <p role="status" className={ui.feedback}>กำลังโหลด...</p>
      ) : sessions.length === 0 ? (
        <p className={ui.feedback}>ไม่มีคาบในวันนี้</p>
      ) : (
        <ul className="divide-y divide-cp-border overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">
          {sessions.map((session) => (
            <li key={session.id}>
              <Link
                href={`/courses/${id}/checkin/${session.id}`}
                className="flex min-h-[92px] flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4.5 text-inherit no-underline hover:bg-cp-surface-subtle sm:px-5.5"
              >
                <span className="grid gap-0.5 text-base font-semibold text-cp-ink tabular-nums">
                  {formatTime(session.startsAt)}
                  <small className="text-xs font-normal text-cp-muted">{formatTime(session.endsAt)}</small>
                </span>
                <span className="grid min-w-[170px] flex-1 gap-1">
                  <strong className="font-semibold text-cp-ink">{session.roomName || "ยังไม่ระบุห้อง"}</strong>
                  <small className="text-[13px] text-cp-muted">{session.kind === "exam" ? "คาบสอบ" : "คาบเรียน"}</small>
                </span>
                {session.kind === "exam" && <ExamBadge title={session.title} />}
                {session.cancelled ? (
                  <span className={badgeClass("danger")}>ลบคาบแล้ว</span>
                ) : (
                  <span className={badgeClass(STATUS[session.status].tone)}>
                    {session.status === "live" && <span className="cp-live-dot size-1.5 rounded-full bg-current" aria-hidden="true" />}
                    {STATUS[session.status].label}
                  </span>
                )}
                <span className={`ml-auto max-sm:ml-0 max-sm:basis-full ${ui.btnSecondarySm}`}>
                  ดูการเช็คชื่อ &rsaquo;
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
