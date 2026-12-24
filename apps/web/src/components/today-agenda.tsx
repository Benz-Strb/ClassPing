"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { bangkokDate, formatLongDay, formatTime } from "@/lib/time";
import { roomLabel } from "@/lib/text";
import { ui } from "@/lib/ui";
import type { LiveSession } from "@/lib/types";
import { ListSkeleton, TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

export const SESSION_STATUS = { upcoming: "ยังไม่เริ่ม", live: "กำลังเรียน", ended: "จบแล้ว" };

export function TodayAgenda() {
  const t = useT();
  const [today] = useState(() => bangkokDate(new Date()));
  const [sessions, setSessions] = useRemembered<LiveSession[]>(`today:${today}`);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    apiGet<LiveSession[]>(`/live/sessions?date=${today}`)
      .then(value => { if (active) { setSessions(value); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [revision, today, setSessions]);
  return (
    <>
      <header className={ui.pageHeader}>
        <h1>{t(formatLongDay(today))}</h1>
      </header>
      <section className={ui.surface} aria-labelledby="today-agenda-title">
        <div className={ui.sectionHeader}>
          <h2 id="today-agenda-title">{t("คาบวันนี้")}</h2>
          <Link href="/live" className={`${ui.link} -mr-2.5`}>{t("ดูกล้อง")}</Link>
        </div>
        {error && (
          <div role="alert">
            <p>{t("โหลดคาบเรียนไม่สำเร็จ")}</p>
            <button type="button" onClick={() => { setError(false); setRevision(v => v + 1); }} className={`${ui.btnSecondarySm} mt-2`}>{t("ลองใหม่")}</button>
          </div>
        )}
        {!sessions ? (
          !error && <ListSkeleton rows={4} lead={<span className="w-13 shrink-0"><TextBone className="w-11" /></span>} />
        ) : !sessions.length ? (
          <p className="text-cp-muted">{t("วันนี้ไม่มีคาบ")}</p>
        ) : (
          <SessionRows sessions={sessions} />
        )}
      </section>
    </>
  );
}

export function SessionRows({ sessions }: { sessions: LiveSession[] }) {
  const t = useT();
  return (
    <ul className="cp-rows">
      {sessions.map(session => (
        <li key={session.id}>
          <strong className="w-13 shrink-0 font-semibold tabular-nums">{formatTime(session.startsAt)}</strong>
          <p className="min-w-0 flex-1">
            <strong className="block font-semibold [overflow-wrap:anywhere]">{session.courseCode} {session.courseName}</strong>
            <span className="text-sm text-cp-muted">
              {session.kind === "exam" && `${session.title || t("สอบ")}, `}{t(roomLabel(session.roomName))}, {t(SESSION_STATUS[session.status])}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}
