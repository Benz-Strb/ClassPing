"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { addDays, bangkokDate, formatDay, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { LiveSession } from "@/lib/types";
import { ExamBadge } from "./exam-badge";
import { DateInput } from "./controls";
import { Icon } from "./icon";
import { SESSION_STATUS } from "./today-agenda";
import { Bone, ListSkeleton, TextBone } from "./skeleton";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

// กล้องเปิดและคาบเปลี่ยนสถานะเองตามเวลา
const REFRESH_MS = 30_000;

export function LiveSessions() {
  const t = useT();
  const router = useRouter();
  const today = bangkokDate(new Date());
  // ไม่ได้เลือกวันเองคือวันนี้ เปิดค้างข้ามวันแล้วเลื่อนตาม
  const [chosen, setChosen] = useState<string | null>(null);
  const date = chosen ?? today;
  const [sessions, setSessions] = useRemembered<LiveSession[]>(`live:${date}`);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = (freshMs?: number) =>
      apiGet<LiveSession[]>(`/live/sessions?date=${date}`, freshMs)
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
            if (document.visibilityState === "visible") void load(0);
          }, REFRESH_MS)
        : undefined;
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [date, today, router, setSessions]);

  function go(next: string) {
    setError(null);
    setChosen(next === today ? null : next);
  }

  const dayText = `${date === today ? "วันนี้ " : ""}${formatDay(date)}${date.slice(0, 4) === today.slice(0, 4) ? "" : ` ${Number(date.slice(0, 4)) + 543}`}`;
  const open = sessions?.filter((session) => session.cameraOpen) ?? [];
  const others = sessions?.filter((session) => !session.cameraOpen) ?? [];

  return (
    <>
      <header className={ui.pageHeader}>
        <h1>{t("กล้อง")}</h1>
        <div className="flex items-center gap-2 max-sm:w-full">
          <button type="button" aria-label={t("วันก่อน")} className={ui.arrow} onClick={() => go(addDays(date, -1))}><Icon name="left" /></button>
          <DateInput required aria-label={t("วันที่")} className="w-60 max-sm:w-auto max-sm:flex-1" value={date} max={today} text={t(dayText)} onChange={(event) => go(event.target.value)} />
          <button type="button" aria-label={t("วันถัดไป")} className={ui.arrow} disabled={date >= today} onClick={() => go(addDays(date, 1))}><Icon name="right" /></button>
        </div>
      </header>

      {error && (sessions ? <p role="alert">{t(error)}</p> : <LoadError message={error} />)}
      {sessions === null ? (
        !error && <div className={ui.surface}><ListSkeleton rows={4} lead={<span className="w-13 shrink-0"><TextBone className="w-11" /></span>} tail={<Bone className="h-11 w-26 !rounded-xl" />} /></div>
      ) : sessions.length === 0 ? (
        <p className={ui.feedback}>{t(date === today ? "วันนี้ไม่มีคาบ" : "วันที่เลือกไม่มีคาบ")}</p>
      ) : (
        <>
          {open.length > 0 && (
            <section className={ui.surface} aria-labelledby="camera-open-title">
              <h2 id="camera-open-title" className="mb-1 flex items-center gap-2.5"><span className="cp-live-dot size-2.5 rounded-full bg-cp-danger" aria-hidden="true" />{t("กล้องเปิดอยู่")}</h2>
              <ul className="cp-rows">{open.map((session) => <SessionRow key={session.id} session={session} />)}</ul>
            </section>
          )}
          {others.length > 0 && (
            <section className={ui.surface} aria-label={open.length ? undefined : t("คาบเรียน")} aria-labelledby={open.length ? "camera-others-title" : undefined}>
              {open.length > 0 && <h2 id="camera-others-title" className="mb-1">{t("คาบอื่น")}</h2>}
              <ul className="cp-rows">{others.map((session) => <SessionRow key={session.id} session={session} />)}</ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

function SessionRow({ session }: { session: LiveSession }) {
  const t = useT();
  const camera = session.hasCamera || session.hasDoorCamera;
  return (
    <li>
      <p className="w-13 shrink-0 font-semibold tabular-nums">{formatTime(session.startsAt)}</p>
      <div className="min-w-0 flex-1">
        <strong className="block font-semibold [overflow-wrap:anywhere]">{session.courseCode} {session.courseName}</strong>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-cp-muted">
          <span>{t(`${roomLabel(session.roomName)}, ถึง ${formatTime(session.endsAt)}`)}</span>
          {session.kind === "exam" && <ExamBadge title={session.title} />}
        </p>
      </div>
      {!camera ? <span className={badgeClass()}>{t("ห้องนี้ไม่มีกล้อง")}</span>
        : session.cameraOpen ? <Link href={`/live/${session.id}`} className={ui.btnPrimary}>{t("ดูสด")}</Link>
        : session.status === "ended" ? <Link href={`/live/${session.id}`} className={ui.btnSecondary}>{t("ดูย้อนหลัง")}</Link>
        : <span className="text-cp-muted">{t(SESSION_STATUS[session.status])}</span>}
    </li>
  );
}
