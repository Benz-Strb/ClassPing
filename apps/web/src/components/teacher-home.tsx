"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { countAttendance, matchesCount } from "@/lib/attendance";
import type { LeaveRequest } from "@/lib/leave";
import { frequentAbsences, mondayOf } from "@/lib/reports";
import { courseLabel, roomLabel } from "@/lib/text";
import { addDays, bangkokDate, bangkokTimeToIso, formatDay, formatLongDay, formatTime } from "@/lib/time";
import type { Course, LiveSession, Override, Room, Rules, Schedule, SessionView } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { useCourseReports } from "@/lib/use-course-reports";
import { buildWeek, type CourseWeek, type WeekItem } from "@/lib/week";
import { ArrivalChart } from "./arrival-chart";
import { AttendanceStrip } from "./attendance-strip";
import { Icon } from "./icon";
import { LEAVE_PENDING } from "./main-navigation";
import { FaceReview, reviewItems } from "./review-card";
import { useAttendance, useRegisteredFaces } from "./use-attendance";
import { WeekGrid } from "./week-grid";
import { ArrivalSkeleton, ListSkeleton, Skeleton, TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

const LIST_MAX = 5;

function useHomeResource<T>(path: string) {
  const [data, setData] = useRemembered<T>(`home:${path}`);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    apiGet<T>(path)
      .then(value => { if (active) { setData(value); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [path, revision, setData]);
  const retry = () => { setError(false); setRevision(value => value + 1); };
  return { data, error, retry, setData };
}

function LoadState({ error, retry }: { error: boolean; retry: () => void }) {
  const t = useT();
  return error ? (
    <div role="alert">
      <p>{t("โหลดข้อมูลไม่สำเร็จ")}</p>
      <button type="button" className={`mt-2 ${ui.btnSecondarySm}`} onClick={retry}>{t("ลองใหม่")}</button>
    </div>
  ) : (
    <ListSkeleton rows={2} link />
  );
}

// คาบของสัปดาห์ที่เลือก สัปดาห์ที่ผ่านไปแล้วไม่ต้องใช้ตารางประจำ
function useWeek(courses: Course[] | null, monday: string, today: string) {
  const [weeks, setWeeks] = useRemembered<Record<string, WeekItem[]>>("weeks");
  const [failed, setFailed] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!courses?.length) return;
    let stopped = false;
    const sunday = addDays(monday, 6);
    const range = `from=${monday}&to=${sunday}`;
    const loadCourse = async (course: Course): Promise<CourseWeek> => {
      const [sessions, schedules, overrides] = await Promise.all([
        apiGet<SessionView[]>(`/courses/${course.id}/sessions?${range}`),
        sunday > today ? apiGet<Schedule[]>(`/courses/${course.id}/schedules`) : [],
        sunday > today ? apiGet<Override[]>(`/courses/${course.id}/overrides?${range}`) : [],
      ]);
      return { course, sessions, schedules, overrides };
    };
    void (async () => {
      const results = await Promise.allSettled(courses.map(loadCourse));
      const loaded = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      const moved = loaded.some((week) => week.overrides.some((item) => item.roomId));
      const rooms = moved ? await apiGet<Room[]>("/rooms").catch(() => []) : [];
      if (stopped) return;
      setWeeks((current) => ({ ...current, [monday]: buildWeek(loaded, monday, today, Object.fromEntries(rooms.map((room) => [room.id, room.name]))) }));
      setFailed(loaded.length < courses.length ? monday : null);
    })();
    return () => { stopped = true; };
  }, [courses, monday, today, revision, setWeeks]);

  return { items: weeks?.[monday] ?? null, failed: failed === monday, retry: () => setRevision((value) => value + 1) };
}

export function TeacherHome() {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  const today = bangkokDate(new Date(now));
  // ไม่ได้เลือกสัปดาห์เองคือสัปดาห์นี้ เปิดค้างข้ามสัปดาห์แล้วเลื่อนตาม
  const [chosenMonday, setChosenMonday] = useState<string | null>(null);
  const thisMonday = mondayOf(today);
  const monday = chosenMonday ?? thisMonday;
  const setMonday = (next: string) => setChosenMonday(next === thisMonday ? null : next);
  const [picked, setPicked] = useState<string | null>(null);
  const courses = useHomeResource<Course[]>("/courses");
  const live = useHomeResource<LiveSession[]>(`/live/sessions?date=${today}`);
  const leave = useHomeResource<LeaveRequest[]>("/leave-requests/pending");
  const setLeave = leave.setData;
  const week = useWeek(monday === thisMonday ? null : courses.data, monday, today);
  const current = useWeek(courses.data, thisMonday, today);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const update = (event: Event) => setLeave((event as CustomEvent<LeaveRequest[]>).detail);
    window.addEventListener(LEAVE_PENDING, update);
    return () => window.removeEventListener(LEAVE_PENDING, update);
  }, [setLeave]);

  // คาบสอบของวิชาอื่นที่ไปคุมไม่อยู่ในรายวิชาของตัวเอง เติมจากรายการวันนี้
  const withDuties = (items: WeekItem[]) => [
    ...items,
    ...(live.data ?? []).filter((session) => !items.some((item) => item.sessionId === session.id)).map((session): WeekItem => ({
      key: session.id, courseId: "", courseCode: session.courseCode, courseName: session.courseName, section: null, sessionId: session.id, kind: session.kind,
      title: session.title, onDate: today, startsAt: session.startsAt, endsAt: session.endsAt, roomName: session.roomName, cancelled: false,
    })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const thisWeek = withDuties(current.items ?? []);
  const shown = monday === thisMonday ? thisWeek : week.items ?? [];
  const todays = thisWeek.filter((item) => item.onDate === today && item.sessionId && !item.cancelled);
  const ended = (item: WeekItem) => now >= Date.parse(item.endsAt);
  const focus = todays.find((item) => item.sessionId === picked)
    ?? todays.find((item) => now >= Date.parse(item.startsAt) && !ended(item))
    ?? todays.findLast(ended)
    ?? todays[0]
    ?? null;
  const next = thisWeek.find((item) => !item.cancelled && Date.parse(item.startsAt) > now);
  const sunday = addDays(monday, 6);
  const range = sunday.slice(0, 7) === monday.slice(0, 7)
    ? `${Number(monday.slice(8))}–${formatDay(sunday).split(" ").slice(1).join(" ")}`
    : `${formatDay(monday).split(" ").slice(1).join(" ")} – ${formatDay(sunday).split(" ").slice(1).join(" ")}`;
  const ready = courses.data && (courses.data.length === 0 || current.items);

  return (
    <main aria-label={t("วันนี้")}>
      <header className="cp-band grid gap-3">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1><time dateTime={today}>{t(formatLongDay(today))}</time></h1>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={t("สัปดาห์ก่อน")} className={ui.arrow} onClick={() => setMonday(addDays(monday, -7))}><Icon name="left" /></button>
            <button type="button" className="min-w-30 rounded-xl px-2 text-center font-normal whitespace-nowrap hover:bg-cp-raise/45 disabled:opacity-100 disabled:hover:bg-transparent" disabled={monday === thisMonday} data-tip={monday === thisMonday ? undefined : t("กลับสัปดาห์นี้")} onClick={() => setMonday(thisMonday)}>{t(range)}</button>
            <button type="button" aria-label={t("สัปดาห์ถัดไป")} className={ui.arrow} onClick={() => setMonday(addDays(monday, 7))}><Icon name="right" /></button>
          </div>
        </div>
        {courses.error && <LoadState {...courses} />}
        {!courses.data && courses.error ? null : !ready || (monday !== thisMonday && !week.items) ? (
          <Skeleton label={t("กำลังโหลดตาราง...")}><WeekGrid loading items={[]} monday={monday} today={today} now={now} selected={null} onSelect={setPicked} /></Skeleton>
        ) : courses.data?.length === 0 && thisWeek.length === 0 ? (
          <div className="pb-1">
            <p className="text-cp-on-band">{t("ยังไม่มีวิชาที่สอน")}</p>
            <Link href="/courses" className={`${ui.btnPrimary} mt-3`}>{t("เพิ่มวิชา")}</Link>
          </div>
        ) : (
          <WeekGrid items={shown} monday={monday} today={today} now={now} selected={focus?.sessionId ?? null} onSelect={setPicked} />
        )}
        {(week.failed || current.failed) && (
          <p className="flex flex-wrap items-center gap-2 text-cp-danger">
            {t("โหลดตารางไม่ครบทุกวิชา")}
            <button type="button" className={ui.btnSecondarySm} onClick={() => { week.retry(); current.retry(); }}>{t("ลองใหม่")}</button>
          </p>
        )}
      </header>

      <TodayBody
        key={focus?.sessionId ?? "none"}
        focus={focus}
        next={next ?? null}
        now={now}
        ready={Boolean(ready)}
        camera={live.data?.find((session) => session.id === focus?.sessionId) ?? null}
        side={<><LeaveCard leave={leave} /><AbsenceCard courses={courses.data} /></>}
      />
    </main>
  );
}

function TodayBody({ focus, side, ...rest }: { focus: WeekItem | null; next: WeekItem | null; now: number; ready: boolean; camera: LiveSession | null; side: React.ReactNode }) {
  const t = useT();
  if (focus?.sessionId) return <SessionBody item={focus} sessionId={focus.sessionId} side={side} {...rest} />;
  return (
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
      <section className={ui.surface} aria-label={t("คาบวันนี้")}>
        {!rest.ready ? (
          <Skeleton>
            <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
              <div className="min-w-0 flex-[1_1_260px]">
                <p className="font-display text-xl leading-[1.45]"><TextBone className="w-56" /></p>
                <p><TextBone className="w-72" /></p>
              </div>
              <span className={`${ui.btnPrimary} opacity-50`}>{t("เปิดรายชื่อ")}</span>
            </div>
            <SessionWaiting />
          </Skeleton>
        ) : (
          <>
            <h2>{t("วันนี้ไม่มีคาบ")}</h2>
            {rest.next && <p className="mt-1 text-cp-muted">{t(`คาบถัดไป ${formatDay(rest.next.onDate)} ${formatTime(rest.next.startsAt)}, ${rest.next.courseCode} ${rest.next.courseName}`)}</p>}
          </>
        )}
      </section>
      <div className="grid min-w-0 gap-5">{side}</div>
    </div>
  );
}

function SessionBody({ item, sessionId, now, camera, side }: { item: WeekItem; sessionId: string; now: number; camera: LiveSession | null; side: React.ReactNode }) {
  const t = useT();
  const attendance = useAttendance(sessionId);
  const { data, error } = attendance;
  const [lateAfterMin, setLateAfterMin] = useState<number | null>(null);
  const reviews = data ? reviewItems(data).length : 0;
  const courseId = item.courseId || data?.session.courseId;
  const faces = useRegisteredFaces(courseId, reviews > 0);
  const started = now >= Date.parse(item.startsAt);

  // คาบสอบใช้เกณฑ์ของตัวเอง ไม่ใช่เกณฑ์ของวิชา
  useEffect(() => {
    if (!item.courseId || item.kind === "exam") return;
    let active = true;
    apiGet<Rules>(`/courses/${item.courseId}/rules`).then((rules) => { if (active) setLateAfterMin(rules.lateAfterMin); }).catch(() => {});
    return () => { active = false; };
  }, [item.courseId, item.kind]);

  const count = data && countAttendance(data);
  const live = data?.session.status === "live";
  const outside = data?.rows.filter((row) => matchesCount(row, "out", data.session.status)).length ?? 0;
  const list = courseId ? `/courses/${courseId}/checkin/${sessionId}` : `/live/${sessionId}`;
  const arrived = data?.rows.some((row) => row.firstSeenAt) ?? false;

  return (
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
      <section className={ui.surface} aria-labelledby="today-session" onErrorCapture={attendance.reloadImages}>
        <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
          <div className="min-w-0 flex-[1_1_260px]">
            <h2 id="today-session" className="[overflow-wrap:anywhere]">{item.courseName}</h2>
            <p className="text-cp-muted">
              {t(courseLabel({ code: item.courseCode, section: item.section }))}, {item.kind === "exam" && `${item.title || t("สอบ")}, `}{t(roomLabel(item.roomName))}, {formatTime(item.startsAt)}–{formatTime(item.endsAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {started && (camera ? camera.hasCamera || camera.hasDoorCamera : true) && <Link href={`/live/${sessionId}`} className={ui.btnSecondary}>{t("ดูกล้อง")}</Link>}
            <Link href={list} className={ui.btnPrimary}>{t("เปิดรายชื่อ")}</Link>
          </div>
        </div>
        {error && <p role="alert" className="mt-4">{t(error)}</p>}
        {!data ? (!error && (started ? <SessionWaiting /> : <Skeleton className="mt-5"><p><TextBone className="w-52" /></p></Skeleton>)) : !started && !arrived ? (
          <p className="mt-5 text-cp-muted">{t(`เริ่ม ${formatTime(item.startsAt)}, นักศึกษา ${data.rows.length} คน`)}</p>
        ) : (
          <>
            <div className="mt-5 mb-6"><AttendanceStrip count={count!} /></div>
            {data.session.status === "ended" && !data.session.recorded && <p className={`${badgeClass("warning")} mb-5 !whitespace-normal`}>{t("คาบนี้ไม่มีข้อมูลจากกล้อง รายงานจึงยังไม่นับ")}</p>}
            {arrived && <ArrivalChart data={data} now={now} lateAfterMin={lateAfterMin} />}
            {outside > 0 && courseId && <Link href={`${list}?show=out`} className={`${ui.link} mt-1 -ml-2.5`}>{t(live ? `ดูคนที่อยู่นอกห้องตอนนี้ ${outside} คน` : `ดูคนออกนอกห้องทั้งหมด ${outside} คน`)}</Link>}
          </>
        )}
      </section>
      <div className="grid min-w-0 gap-5">
        {data && (
          <FaceReview data={data} faces={faces} control={attendance} backAtFor={(hhmm) => bangkokTimeToIso(data.session.onDate, hhmm, data.session.startsAt, data.session.endsAt)} />
        )}
        {side}
      </div>
    </div>
  );
}

// ตัวเลขกับกราฟของคาบระหว่างโหลด
function SessionWaiting() {
  return (
    <>
      <div className="mt-5 mb-6" aria-hidden="true"><AttendanceStrip count={null} /></div>
      <ArrivalSkeleton />
    </>
  );
}

function LeaveCard({ leave }: { leave: ReturnType<typeof useHomeResource<LeaveRequest[]>> }) {
  const t = useT();
  const pending = leave.data?.filter((request) => request.status === "pending");
  if (pending?.length === 0) return null;
  return (
    <section className={ui.surface} aria-labelledby="home-leave">
      <div className={ui.sectionHeader}>
        <h2 id="home-leave" className="flex items-center gap-3">{t("ใบลารอตรวจ ")}{pending && <span className={ui.count}>{pending.length}</span>}</h2>
        <Link href="/leave/review" className={`${ui.link} -mr-2.5`}>{t("ดูทั้งหมด")}</Link>
      </div>
      {!pending ? <LoadState {...leave} /> : (
        <ul className="cp-rows">
          {pending.slice(0, LIST_MAX).map((request) => (
            <RowLink
              key={request.id}
              href={`/leave/review#request-${request.id}`}
              title={request.student.fullName || request.student.studentId || t("ไม่ระบุชื่อ")}
              detail={`${request.session.courseCode} ${t(formatDay(bangkokDate(new Date(request.session.startsAt))).split(" ").slice(1).join(" "))}, ${request.reason}`}
              badge={request.warnings?.length ? t("ตรวจเอกสาร") : null}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function AbsenceCard({ courses }: { courses: Course[] | null }) {
  const t = useT();
  const { reports, done } = useCourseReports(courses);
  if (!courses || !done) return null;
  const list = courses.flatMap((course) => frequentAbsences(reports[course.id]?.students ?? []).map((student) => ({ course, ...student })))
    .sort((a, b) => b.streak - a.streak || b.absent - a.absent);
  if (list.length === 0) return null;
  return (
    <section className={ui.surface} aria-labelledby="home-absence">
      <div className={ui.sectionHeader}>
        <h2 id="home-absence" className="flex items-center gap-3">{t("ขาดเรียนบ่อย ")}<span className={ui.count}>{list.length}</span></h2>
      </div>
      <ul className="cp-rows">
        {list.slice(0, LIST_MAX).map((student) => (
          <RowLink
            key={`${student.course.id}-${student.studentCode}`}
            href={`/courses/${student.course.id}/reports?studentCode=${student.studentCode}`}
            title={student.fullName ?? student.studentCode}
            detail={`${student.course.code} ${t(student.streak >= 2 ? `ขาด ${student.streak} คาบติดกัน` : `ขาด ${student.absent} ครั้ง`)}`}
          />
        ))}
      </ul>
    </section>
  );
}

export function RowLink({ href, title, detail, badge }: { href: string; title: string; detail: string; badge?: string | null }) {
  return (
    <li className="!block !p-0">
      <Link href={href} className="-mx-3 flex items-center gap-3 rounded-xl px-3 py-3 text-cp-ink no-underline hover:bg-cp-bg">
        <span className="min-w-0 flex-1">
          <strong className="block font-semibold [overflow-wrap:anywhere]">{title}</strong>
          <span className="line-clamp-2 text-sm text-cp-muted">{detail}</span>
        </span>
        {badge && <span className={badgeClass("warning")}>{badge}</span>}
        <Icon name="right" className="size-4.5 shrink-0 text-cp-muted" />
      </Link>
    </li>
  );
}
