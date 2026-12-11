"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { bangkokDate, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { Course, LiveSession } from "@/lib/types";
import type { LeaveRequest } from "@/lib/leave";

function useHomeResource<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    apiFetch<T>(path)
      .then(value => { if (active) setData(value); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [path, revision]);
  const retry = () => { setError(false); setData(null); setRevision(value => value + 1); };
  return { data, error, retry };
}

function LoadState({ error, retry }: { error: boolean; retry: () => void }) {
  return error ? (
    <div role="alert">
      <p>โหลดข้อมูลไม่สำเร็จ</p>
      <button className={`mt-2 ${ui.btnSecondarySm}`} onClick={retry}>ลองใหม่</button>
    </div>
  ) : (
    <p role="status" className="text-sm text-cp-muted">กำลังโหลด...</p>
  );
}

export function TeacherHome() {
  const [today] = useState(() => new Date());
  const courses = useHomeResource<Course[]>("/courses");
  const sessions = useHomeResource<LiveSession[]>(`/live/sessions?date=${bangkokDate(today)}`);
  const leave = useHomeResource<LeaveRequest[]>("/leave-requests/review");
  const pending = leave.data?.filter(request => request.status === "pending");

  return (
    <main className="grid gap-5 sm:gap-7 cp-enter" aria-label="หน้าหลักอาจารย์">
      <header className={ui.hero}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_18%,rgba(184,211,238,0.24),transparent_46%),radial-gradient(circle_at_12%_90%,rgba(135,182,228,0.16),transparent_42%)]"
        />
        <div className="relative z-1">
          <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
            <div>
              <span className={ui.heroEyebrow}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                <time dateTime={bangkokDate(today)} className="text-[13px] text-cp-selected">
                  {new Intl.DateTimeFormat("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }).format(today)}
                </time>
              </span>
              <h1 className="mt-2.5 text-[clamp(26px,3vw,34px)] font-semibold text-white">หน้าหลักอาจารย์</h1>
            </div>
            <Link
              href="/courses"
              className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-white/25 bg-white/14 px-4 py-2 text-sm font-medium text-white no-underline backdrop-blur-xs hover:bg-white/22"
            >
              จัดการรายวิชา
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 10h11m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          </div>
          <dl className="mt-5.5 grid grid-cols-1 gap-3 border-t border-white/16 pt-5 sm:grid-cols-3">
            <div className={ui.heroStat}>
              <dt className="text-xs text-[#cfe2f5]">คาบเรียนวันนี้</dt>
              <dd className="mt-1 text-[clamp(22px,3vw,32px)] leading-tight font-semibold text-white tabular-nums">
                {sessions.data ? sessions.data.length.toLocaleString("th-TH") : "—"}
              </dd>
            </div>
            <div className={ui.heroStat}>
              <dt className="text-xs text-[#cfe2f5]">ใบลารอตรวจ</dt>
              <dd className="mt-1 text-[clamp(22px,3vw,32px)] leading-tight font-semibold text-white tabular-nums">
                {pending ? pending.length.toLocaleString("th-TH") : "—"}
              </dd>
            </div>
            <div className={ui.heroStat}>
              <dt className="text-xs text-[#cfe2f5]">รายวิชาที่สอน</dt>
              <dd className="mt-1 text-[clamp(22px,3vw,32px)] leading-tight font-semibold text-white tabular-nums">
                {courses.data ? courses.data.length.toLocaleString("th-TH") : "—"}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className={ui.surface} aria-labelledby="home-sessions">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h2 id="home-sessions" className="text-lg font-semibold text-cp-ink">คาบเรียนวันนี้</h2>
            <Link href="/live" className="inline-flex min-h-9 items-center rounded-lg px-2.5 py-1 text-sm font-medium text-cp-action-hover no-underline hover:bg-cp-selected">
              ดูคาบและกล้อง &rsaquo;
            </Link>
          </div>
          {!sessions.data ? (
            <LoadState {...sessions} />
          ) : !sessions.data.length ? (
            <p className="py-4 text-sm text-cp-muted">ไม่มีคาบเรียนหรือคาบสอบในวันนี้</p>
          ) : (
            <ul className="grid gap-3">
              {[...sessions.data]
                .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                .map(session => (
                  <li key={session.id}>
                    <Link
                      href={`/live/${session.id}`}
                      className="flex flex-wrap items-start gap-3.5 rounded-[14px] border border-cp-border bg-cp-surface-subtle p-3.5 text-inherit no-underline hover:border-cp-selected-strong hover:bg-cp-selected"
                    >
                      <span className="grid size-9.5 shrink-0 place-items-center rounded-[10px] bg-cp-selected text-cp-action-hover" aria-hidden="true">
                        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                      <div className="min-w-0 flex-1 basis-[160px]">
                        <strong className="block text-lg leading-snug font-semibold text-cp-ink tabular-nums">
                          {formatTime(session.startsAt)}–{formatTime(session.endsAt)}
                        </strong>
                        <p className="mt-0.5 text-[15px] font-semibold text-cp-ink [overflow-wrap:anywhere]">{session.courseName}</p>
                        <p className="mt-0.5 text-[13px] text-cp-muted [overflow-wrap:anywhere]">
                          {session.courseCode} · {session.roomName || "ยังไม่ระบุห้อง"}
                          {session.kind === "exam" ? " · คาบสอบ" : ""}
                        </p>
                      </div>
                      <span
                        className={badgeClass(session.status === "live" ? "live" : "neutral")}
                        data-state={session.status}
                      >
                        {session.status === "live" && <span className="cp-live-dot size-1.5 rounded-full bg-current" aria-hidden="true" />}
                        {session.status === "live" ? "กำลังเรียน" : session.status === "ended" ? "จบแล้ว" : "ยังไม่เริ่ม"}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </section>

        <section className={ui.surface} aria-labelledby="home-leave">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h2 id="home-leave" className="text-lg font-semibold text-cp-ink">ตรวจคำขอลา</h2>
            <Link href="/leave/review" className="inline-flex min-h-9 items-center rounded-lg px-2.5 py-1 text-sm font-medium text-cp-action-hover no-underline hover:bg-cp-selected">
              ดูใบลาทั้งหมด &rsaquo;
            </Link>
          </div>
          {!pending ? (
            <LoadState {...leave} />
          ) : !pending.length ? (
            <p className="py-4 text-sm text-cp-muted">ไม่มีคำขอลาที่รอตรวจ</p>
          ) : (
            <ul className="grid gap-3">
              {pending.map(request => (
                <li key={request.id} className="rounded-[14px] border border-cp-border bg-cp-surface-subtle p-3.5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 text-[14.5px] font-medium text-cp-ink [overflow-wrap:anywhere]">
                      <p>{request.student.studentId || "ไม่ระบุรหัส"} · {request.student.fullName || "ไม่ระบุชื่อ"}</p>
                      <p className="mt-0.5 text-[13px] font-normal text-cp-muted">
                        {request.session.courseCode}
                        {request.session.section && ` · กลุ่ม ${request.session.section}`}
                      </p>
                    </div>
                    <span className={badgeClass("warning")}>รอตรวจ</span>
                  </div>
                  <Link href={`/leave/review#request-${request.id}`} className={`${ui.btnPrimary} !min-h-[42px] w-full`}>
                    ตรวจใบลา<span className="sr-only"> {request.student.fullName || request.student.studentId}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="home-courses">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <h2 id="home-courses" className="text-lg font-semibold text-cp-ink">รายวิชาของฉัน</h2>
          <Link href="/courses" className="inline-flex min-h-9 items-center rounded-lg px-2.5 py-1 text-sm font-medium text-cp-action-hover no-underline hover:bg-cp-selected">
            รายวิชาทั้งหมด &rsaquo;
          </Link>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-4">
          {!courses.data ? (
            <div className={ui.surface}><LoadState {...courses} /></div>
          ) : !courses.data.length ? (
            <div className={`${ui.surface} space-y-3`}>
              <p className="text-sm text-cp-muted">ยังไม่มีรายวิชา</p>
              <Link className={ui.btnSecondarySm} href="/courses">จัดการรายวิชา</Link>
            </div>
          ) : (
            courses.data.map(course => (
              <article
                key={course.id}
                className={`${ui.surface} transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-cp-border-strong hover:shadow-cp-card`}
              >
                <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3.5">
                  <div className="min-w-0">
                    <span className={`${ui.codePill} [overflow-wrap:anywhere]`}>
                      {course.code}
                      {course.section && ` · กลุ่ม ${course.section}`}
                    </span>
                    <h3 className="mt-2 text-[17px] font-semibold text-cp-ink [overflow-wrap:anywhere]">{course.name}</h3>
                  </div>
                  <Link
                    className={`${ui.btnSecondarySm} justify-self-start bg-cp-selected border-transparent hover:bg-cp-selected-strong`}
                    href={`/courses/${course.id}/checkin`}
                  >
                    เช็คชื่อ<span className="sr-only"> {course.code} {course.section}</span>
                  </Link>
                </div>
                <nav
                  className="mt-4 flex flex-wrap gap-2 border-t border-cp-border pt-3.5"
                  aria-label={`${course.code} กลุ่ม ${course.section || "ไม่ระบุ"}`}
                >
                  <Link className={ui.btnSecondarySm} href={`/courses/${course.id}/students`}>นักศึกษา</Link>
                  <Link className={ui.btnSecondarySm} href={`/courses/${course.id}/schedule`}>ตารางเรียน</Link>
                  <Link className={ui.btnSecondarySm} href={`/courses/${course.id}/reports`}>รายงาน</Link>
                </nav>
              </article>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
