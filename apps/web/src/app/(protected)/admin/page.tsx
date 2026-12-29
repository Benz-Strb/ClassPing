"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChartReveal } from "@/components/chart-reveal";
import { Select } from "@/components/controls";
import { CourseTable, FacesByYear, FrequentAbsences, order, percent, SlotRates, StatusShare, WAITING } from "@/components/overview-details";
import { RateChart, weekLabel } from "@/components/rate-chart";
import { Bone, ListSkeleton, Skeleton, TextBone, times, TrendSkeleton } from "@/components/skeleton";
import { Tabs } from "@/components/tabs";
import { RowLink } from "@/components/teacher-home";
import { SessionRows } from "@/components/today-agenda";
import { cameraState, type Camera, type VideoView } from "@/lib/admin";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { buildOverview, roomHours, toCsv, type Overview } from "@/lib/overview";
import { mondayOf, rateOf } from "@/lib/reports";
import { courseLabel, roomLabel } from "@/lib/text";
import { addDays, bangkokDate, formatTime } from "@/lib/time";
import type { AdminUser, Course, LiveSession, Room, Schedule } from "@/lib/types";
import { ui } from "@/lib/ui";
import { useCourseReports } from "@/lib/use-course-reports";
import { LoadError } from "@/components/retry-button";
import { useT } from "@/lib/i18n";

const LIST_MAX = 8;
type Range = "all" | "recent";

interface Base {
  users: AdminUser[];
  courses: Course[];
  rooms: Room[];
}

// ส่วนเสริมของหน้า โหลดไม่ได้ก็ยังแสดงส่วนอื่น
interface Extra {
  cameras: Camera[] | null;
  today: LiveSession[] | null;
  views: VideoView[] | null;
  at: number;
}

function useOverviewData(today: string) {
  const router = useRouter();
  const [base, setBase] = useRemembered<Base>("overview");
  const [extra, setExtra] = useRemembered<Extra>("overview-extra");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const soft = <T,>(path: string) => apiGet<T>(path).catch(() => null);
    Promise.all([apiGet<AdminUser[]>("/admin/users"), apiGet<Course[]>("/courses"), apiGet<Room[]>("/admin/rooms")])
      .then(([users, courses, rooms]) => { if (active) setBase({ users, courses, rooms }); })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (active) setError(message); });
    void Promise.all([
      soft<Camera[]>("/admin/cameras"),
      soft<LiveSession[]>(`/live/sessions?date=${today}`),
      soft<VideoView[]>(`/admin/video-views?from=${addDays(today, -6)}&to=${today}`),
    ]).then(([cameras, sessions, views]) => {
      if (!active) return;
      // อันที่โหลดไม่ได้รอบนี้ใช้ค่าล่าสุดไปก่อน
      setExtra((last) => ({ cameras: cameras ?? last?.cameras ?? null, today: sessions ?? last?.today ?? null, views: views ?? last?.views ?? null, at: Date.now() }));
    });
    return () => { active = false; };
  }, [router, today, setBase, setExtra]);
  return { base, extra, error };
}

// ตารางประจำของทุกวิชา ทยอยโหลดทีละ 4 วิชา
function useSchedules(courses: Course[] | null) {
  const [schedules, setSchedules] = useRemembered<Schedule[]>("overview-schedules");
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    if (!courses) return;
    let stopped = false;
    void (async () => {
      const all: Schedule[] = [];
      let missing = 0;
      for (let index = 0; index < courses.length && !stopped; index += 4) {
        const lists = await Promise.all(courses.slice(index, index + 4).map((course) => apiGet<Schedule[]>(`/courses/${course.id}/schedules`).catch(() => null)));
        missing += lists.filter((list) => !list).length;
        all.push(...lists.flatMap((list) => list ?? []));
      }
      if (stopped) return;
      setFailed(missing);
      setSchedules(all);
    })();
    return () => { stopped = true; };
  }, [courses, setSchedules]);
  return { schedules, failed };
}

export default function AdminOverviewPage() {
  const t = useT();
  const [today] = useState(() => bangkokDate(new Date()));
  const { base, extra, error } = useOverviewData(today);
  const { reports, done } = useCourseReports(base?.courses ?? null);
  const { schedules, failed: failedSchedules } = useSchedules(base?.courses ?? null);
  const [range, setRange] = useState<Range>("all");
  const [courseId, setCourseId] = useState("");
  const [table, setTable] = useState(false);

  const recent = addDays(mondayOf(today), -21);
  const overview = base && done ? buildOverview(base.courses, reports, courseId, range === "recent" ? recent : null) : null;
  const failed = base && done ? base.courses.filter((course) => reports[course.id] === null).length : 0;

  function exportCsv() {
    if (!overview) return;
    const row = ({ course, sessions, counts }: Overview["courses"][number]) =>
      [course.code, course.section ?? "", course.name, sessions, counts.present, counts.late, counts.absent, counts.leave, counts.pending, percent(rateOf(counts))];
    const url = URL.createObjectURL(new Blob([toCsv([["รหัสวิชา", "กลุ่ม", "ชื่อวิชา", "คาบ", "มา", "สาย", "ขาด", "ลา", "รอตรวจ", "อัตราเข้าเรียน"].map(t), ...overview.courses.map(row)])], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `classping-overview-${today}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <header className={ui.pageHeader}>
        <h1>{t("ภาพรวม")}</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Tabs label={t("ช่วงเวลา")} value={range} onChange={setRange} options={[{ value: "all", label: t("ทั้งหมด") }, { value: "recent", label: t("4 สัปดาห์ล่าสุด") }]} />
          <Select aria-label={t("วิชา")} className="max-w-56" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            <option value="">{t("ทุกวิชา")}</option>
            {base?.courses.map((course) => <option key={course.id} value={course.id}>{t(courseLabel(course))}</option>)}
          </Select>
          <button type="button" className={ui.btnSecondary} disabled={!overview?.courses.length} onClick={exportCsv}>{t("ส่งออก CSV")}</button>
        </div>
      </header>
      {error && (base ? <p role="alert">{t(error)}</p> : <LoadError message={error} />)}
      {(base || !error) && (
        <>
          {failed > 0 && <p role="alert">{t(`โหลดรายงานไม่ได้ ${failed} วิชา ตัวเลขนี้ยังไม่ครบ`)}</p>}
          <Numbers base={base} extra={extra} overview={overview} />
          <div className="cp-fade grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
            <section className={ui.surface} aria-labelledby="rate-title">
              <div className={ui.sectionHeader}>
                <h2 id="rate-title">{t("อัตราเข้าเรียนรายสัปดาห์")}</h2>
                {overview && overview.counts.total > overview.counts.pending && <button type="button" className={`${ui.link} -mr-2.5`} onClick={() => setTable((value) => !value)}>{t(table ? "ดูกราฟ" : "ดูตาราง")}</button>}
              </div>
              {!overview ? <TrendSkeleton label={t("กำลังรวมข้อมูลทุกวิชา...")} />
                : overview.counts.total === overview.counts.pending ? <p className="text-cp-muted">{t("ยังไม่มีผลเช็กชื่อในช่วงนี้")}</p>
                : table ? <WeekTable overview={overview} /> : <RateChart weeks={overview.weeks} />}
            </section>
            <Todo base={base} extra={extra} />
          </div>
          <div className="cp-fade grid min-w-0 items-start gap-5 lg:grid-cols-2 lg:items-stretch">
            <StatusShare overview={overview} />
            <SlotRates overview={overview} />
          </div>
          <CourseTable overview={overview} users={base?.users ?? []} waiting={Math.min(LIST_MAX, base?.courses.length ?? 4)} total={base?.courses.filter((course) => (!courseId || course.id === courseId) && reports[course.id] !== null).length ?? 0} />
          <div className="cp-fade grid min-w-0 items-start gap-5 lg:grid-cols-2">
            <div className="grid min-w-0 gap-5">
              <section className={ui.surface} aria-labelledby="today-title">
                <div className={ui.sectionHeader}>
                  <h2 id="today-title">{t("คาบวันนี้")}</h2>
                  <Link href="/live" className={`${ui.link} -mr-2.5`}>{t("ดูกล้อง")}</Link>
                </div>
                {!extra ? <ListSkeleton rows={2} lead={<span className="w-13 shrink-0"><TextBone className="w-11" /></span>} />
                  : !extra.today ? <p className="text-cp-muted">{t("โหลดคาบวันนี้ไม่ได้")}</p>
                  : extra.today.length === 0 ? <p className="text-cp-muted">{t("วันนี้ไม่มีคาบ")}</p>
                  : <div className="max-h-[460px] overflow-y-auto"><SessionRows sessions={extra.today} /></div>}
              </section>
              <RoomChart rooms={base?.rooms ?? null} schedules={schedules} failed={failedSchedules} />
            </div>
            <div className="grid min-w-0 gap-5">
              <FrequentAbsences overview={overview} />
              <FacesByYear users={base?.users ?? null} today={today} />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Numbers({ base, extra, overview }: { base: Base | null; extra: Extra | null; overview: Overview | null }) {
  const t = useT();
  const number = (value: number) => value.toLocaleString("th-TH");
  const role = (name: AdminUser["role"]) => (base?.users ?? []).filter((user) => user.role === name);
  const students = role("student");
  const faces = students.filter((user) => user.hasFace).length;
  // เทียบสองสัปดาห์ล่าสุดที่มีผล
  const [before, latest] = (overview?.weeks ?? []).flatMap((week) => { const rate = rateOf(week.counts); return rate === null ? [] : [{ week: week.week, rate }]; }).slice(-2);
  const newest = latest ?? before;
  const change = latest ? latest.rate - before.rate : 0;
  const items = [
    { label: t("อัตราเข้าเรียน"), value: overview && percent(rateOf(overview.counts)), note: t(newest ? `สัปดาห์ ${weekLabel(newest.week)} ${percent(newest.rate)}${latest && Math.abs(change) >= 0.05 ? ` (${change > 0 ? "+" : ""}${change.toFixed(1)})` : ""}` : "") },
    { label: t("คาบที่มีผล"), value: overview && number(overview.sessions), note: t(overview?.counts.pending ? `รอตรวจ ${number(overview.counts.pending)} รายการ` : "") },
    { label: t("ลงทะเบียนใบหน้า"), value: base && number(faces), total: base ? students.length : undefined, note: t(faces < students.length ? `เหลือ ${number(students.length - faces)} คน` : "") },
    { label: t("คาบวันนี้"), value: extra && (extra.today ? number(extra.today.length) : "-"), note: t(extra?.today?.length ? `จบแล้ว ${number(extra.today.filter((session) => session.status === "ended").length)} คาบ` : "") },
  ];
  const totals = [
    { label: t("นักศึกษา"), value: base && students.length, href: "/admin/users" },
    { label: t("อาจารย์"), value: base && role("teacher").length, href: "/admin/users" },
    { label: t("รายวิชา"), value: base && base.courses.length, href: "/admin/courses" },
    { label: t("ห้องเรียน"), value: base && base.rooms.length, href: "/admin/rooms" },
  ];
  return (
    <section className={`${ui.surface} cp-fade`} aria-label={t("ตัวเลขรวม")}>
      <dl className="grid grid-cols-2 gap-y-5 lg:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="border-cp-border px-5 first:pl-0 max-lg:odd:pl-0 even:border-l lg:border-l lg:first:border-0">
            <dt className="text-[15px]">{t(item.label)}</dt>
            <dd key={item.value === null ? "wait" : "ready"} className="cp-fade">
              <span className="block font-display text-[32px] leading-tight font-semibold tabular-nums">{item.value ?? <TextBone className="w-24" />}{item.total !== undefined && <span className="text-lg font-medium text-cp-muted"> / {number(item.total)}</span>}</span>
              <span className="block min-h-5.5 text-sm text-cp-muted">{item.value === null ? <TextBone className="w-28" /> : item.note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <ul className="-mx-2.5 mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-cp-border pt-3">
        {totals.map((item) => (
          <li key={item.label}>
            <Link href={item.href} className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-cp-muted no-underline hover:bg-cp-bg hover:text-cp-ink">
              {t(item.label)} <strong className="font-semibold text-cp-ink tabular-nums">{item.value === null ? <TextBone className="w-6" /> : number(item.value)}</strong>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Todo({ base, extra }: { base: Base | null; extra: Extra | null }) {
  const t = useT();
  if (!base) return <section className={ui.surface} aria-label={t("ต้องดูแล")}><h2 className="mb-1.5">{t("ต้องดูแล")}</h2><ListSkeleton rows={4} link /></section>;
  const missing = base.users.filter((user) => user.role === "student" && !user.hasFace).length;
  const noTeacher = base.courses.filter((course) => base.users.find((user) => user.id === course.teacherId)?.role !== "teacher").length;
  const outsiders = extra?.views?.filter((view) => !view.isTeacherOfCourse) ?? [];
  const offline = Map.groupBy((extra?.cameras ?? []).filter((camera) => cameraState(camera, extra!.at) === "offline"), (camera) => camera.roomId);
  const items = [
    ...[...offline.values()].map((cameras) => {
      const next = extra?.today?.find((session) => session.roomName === cameras[0].roomName && session.status !== "ended");
      return { href: "/admin/cameras", title: t(`กล้อง${roomLabel(cameras[0].roomName)} ไม่ติดต่อ ${cameras.length} ตัว`), detail: t(next ? `มีเรียน ${next.courseCode} วันนี้ ${formatTime(next.startsAt)}` : extra?.today ? "วันนี้ไม่มีคาบแล้ว" : "โหลดคาบวันนี้ไม่ได้") };
    }).slice(0, 5),
    ...(noTeacher ? [{ href: "/admin/courses", title: t(`ยังไม่มีอาจารย์ผู้สอน ${noTeacher} วิชา`), detail: t("เลือกผู้สอนที่หน้ารายวิชา") }] : []),
    ...(missing ? [{ href: "/admin/users", title: t(`ยังไม่ลงทะเบียนใบหน้า ${missing.toLocaleString("th-TH")} คน`), detail: t("กล้องยังเช็กชื่อให้ไม่ได้") }] : []),
    ...(outsiders.length ? [{ href: "/admin/video-views", title: t(`ดูกล้องวิชาที่ไม่ได้สอน ${outsiders.length} ครั้ง`), detail: t(`ล่าสุด ${outsiders[0].viewerName || outsiders[0].viewerEmail}, ${outsiders[0].courseCode}`) }] : []),
  ];
  return (
    <section className={ui.surface} aria-labelledby="todo-title">
      <h2 id="todo-title" className="mb-1.5">{t("ต้องดูแล")}</h2>
      {items.length === 0 ? extra ? <p role="status">{t("ไม่มีเรื่องค้าง")}</p> : <ListSkeleton rows={3} link /> : <ul className="cp-rows">{items.map((item) => <RowLink key={item.title} {...item} />)}</ul>}
    </section>
  );
}

function WeekTable({ overview }: { overview: Overview }) {
  const t = useT();
  const number = "text-right tabular-nums";
  return (
    <div className={`${ui.tableWrap} max-h-96 overflow-y-auto`}>
      <table>
        <thead><tr><th scope="col">{t("สัปดาห์")}</th>{[t("คาบ"), t("มา"), t("สาย"), t("ขาด"), t("ลา"), t("เข้าเรียน")].map((label) => <th key={label} scope="col" className="!text-right">{label}</th>)}</tr></thead>
        <tbody>
          {overview.weeks.map(({ week, sessions, counts }) => (
            <tr key={week}>
              <td>{t(weekLabel(week))}</td>
              {[sessions, counts.present, counts.late, counts.absent, counts.leave].map((value, index) => <td key={index} className={number}>{value.toLocaleString("th-TH")}</td>)}
              <td className={`${number} font-semibold`}>{percent(rateOf(counts))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoomChart({ rooms, schedules, failed }: { rooms: Room[] | null; schedules: Schedule[] | null; failed: number }) {
  const t = useT();
  const used = rooms && schedules && roomHours(schedules);
  const idle = used ? rooms.filter((room) => !used.some((item) => item.roomId === room.id)).length : 0;
  const longest = Math.max(1, ...(used ?? []).map((room) => room.hours));
  return (
    <section className={ui.surface} aria-labelledby="room-hours-title">
      <h2 id="room-hours-title" className="mb-2.5">{t("ชั่วโมงใช้ห้องต่อสัปดาห์")}</h2>
      {failed > 0 && <p role="alert" className="mb-3">{t(`โหลดตารางไม่ได้ ${failed} วิชา ตัวเลขนี้ยังไม่ครบ`)}</p>}
      {!used ? (
        <Skeleton>
          <ul className="grid gap-3.5">
            {times(Math.min(4, rooms?.length ?? 4), (index) => (
              <li key={index} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3">
                <strong><TextBone className="w-10" /></strong>
                <span className="flex items-center gap-2.5"><Bone className="h-4.5 !rounded-l-none" style={{ width: `${WAITING[index % WAITING.length]}%` }} /><TextBone className="w-5" /></span>
              </li>
            ))}
          </ul>
        </Skeleton>
      ) : used.length === 0 ? <p className="text-cp-muted">{t(failed > 0 ? "ไม่มีข้อมูลให้แสดง" : "ยังไม่มีตารางประจำ")}</p> : (
        <ChartReveal>
          <ul className="grid gap-3.5">
            {used.slice(0, LIST_MAX).map((room, index) => (
              <li key={room.roomId} style={order(index)} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3">
                <strong className="font-semibold [overflow-wrap:anywhere]">{room.roomName}</strong>
                <span className="flex items-center gap-2.5">
                  <span className="cp-bar h-4.5 rounded-r bg-cp-chart" style={{ width: `${(room.hours / longest) * 84}%` }} />
                  <span className="cp-bar-label font-semibold tabular-nums">{Number(room.hours.toFixed(1))}</span>
                </span>
              </li>
            ))}
          </ul>
        </ChartReveal>
      )}
      {used && failed === 0 && (idle > 0 || used.length > LIST_MAX) && <p className="mt-4 text-sm text-cp-muted">{used.length > LIST_MAX && t(`อีก ${used.length - LIST_MAX} ห้องมีคาบน้อยกว่านี้ `)}{idle > 0 && t(`อีก ${idle} ห้องยังไม่มีคาบ`)}</p>}
    </section>
  );
}
