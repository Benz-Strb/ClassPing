"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { ChartReveal } from "@/components/chart-reveal";
import { Select } from "@/components/controls";
import { RateChart, weekLabel } from "@/components/rate-chart";
import { BarSkeleton, BlockSkeleton, FiguresSkeleton, RowsSkeleton } from "@/components/skeleton";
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

const LIST_MAX = 8;
// แท่งไล่ขึ้นทีละแถว
const order = (index: number) => ({ "--i": index % LIST_MAX }) as CSSProperties;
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
  leaves: { status: string }[] | null;
  views: VideoView[] | null;
  at: number;
}

const percent = (value: number | null) => (value === null ? "-" : `${value.toFixed(1)}%`);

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
      soft<{ status: string }[]>("/leave-requests/statuses"),
      soft<VideoView[]>(`/admin/video-views?from=${addDays(today, -6)}&to=${today}`),
    ]).then(([cameras, sessions, leaves, views]) => { 
      if (!active) return;
      // อันที่โหลดไม่ได้รอบนี้ใช้ค่าล่าสุดไปก่อน
      setExtra((last) => ({ cameras: cameras ?? last?.cameras ?? null, today: sessions ?? last?.today ?? null, leaves: leaves ?? last?.leaves ?? null, views: views ?? last?.views ?? null, at: Date.now() }));
    });
    return () => { active = false; };
  }, [router, today, setBase, setExtra]);
  return { base, extra, error };
}

// ตารางประจำของทุกวิชา ทยอยโหลดทีละ 4 วิชา
function useSchedules(courses: Course[] | null) {
  const [schedules, setSchedules] = useRemembered<Schedule[]>("overview-schedules");
  useEffect(() => {
    if (!courses) return;
    let stopped = false;
    void (async () => {
      const all: Schedule[] = [];
      for (let index = 0; index < courses.length && !stopped; index += 4) {
        const lists = await Promise.all(courses.slice(index, index + 4).map((course) => apiGet<Schedule[]>(`/courses/${course.id}/schedules`).catch(() => [])));
        all.push(...lists.flat());
      }
      if (!stopped) setSchedules(all);
    })();
    return () => { stopped = true; };
  }, [courses, setSchedules]);
  return schedules;
}

export default function AdminOverviewPage() {
  const [today] = useState(() => bangkokDate(new Date()));
  const { base, extra, error } = useOverviewData(today);
  const { reports, done } = useCourseReports(base?.courses ?? null);
  const schedules = useSchedules(base?.courses ?? null);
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
    const url = URL.createObjectURL(new Blob([toCsv([["รหัสวิชา", "กลุ่ม", "ชื่อวิชา", "คาบ", "มา", "สาย", "ขาด", "ลา", "รอตรวจ", "อัตราเข้าเรียน"], ...overview.courses.map(row)])], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `classping-overview-${today}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <header className={ui.pageHeader}>
        <h1>ภาพรวม</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Tabs label="ช่วงเวลา" value={range} onChange={setRange} options={[{ value: "all", label: "ทั้งหมด" }, { value: "recent", label: "4 สัปดาห์ล่าสุด" }]} />
          <Select aria-label="วิชา" className="max-w-56" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            <option value="">ทุกวิชา</option>
            {base?.courses.map((course) => <option key={course.id} value={course.id}>{courseLabel(course)}</option>)}
          </Select>
          <button type="button" className={ui.btnSecondary} disabled={!overview?.courses.length} onClick={exportCsv}>ส่งออก CSV</button>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {!base ? !error && <OverviewSkeleton /> : (
        <>
          {failed > 0 && <p role="alert">โหลดรายงานไม่ได้ {failed} วิชา ตัวเลขนี้ยังไม่ครบ</p>}
          <Numbers base={base} extra={extra} overview={overview} />
          <div className="cp-fade grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
            <section className={ui.surface} aria-labelledby="rate-title">
              <div className={ui.sectionHeader}>
                <h2 id="rate-title">อัตราเข้าเรียนรายสัปดาห์</h2>
                {overview && overview.counts.total > overview.counts.pending && <button type="button" className={`${ui.link} -mr-2.5`} onClick={() => setTable((value) => !value)}>{table ? "ดูกราฟ" : "ดูตาราง"}</button>}
              </div>
              {!overview ? <BlockSkeleton className="h-[250px]" label="กำลังรวมข้อมูลทุกวิชา..." />
                : overview.counts.total === overview.counts.pending ? <p className="text-cp-muted">ยังไม่มีผลเช็กชื่อในช่วงนี้</p>
                : table ? <WeekTable overview={overview} /> : <RateChart weeks={overview.weeks} />}
            </section>
            <Todo base={base} extra={extra} />
          </div>
          <div className="cp-fade grid min-w-0 items-start gap-5 lg:grid-cols-2">
            <MissedChart overview={overview} waiting={Math.min(LIST_MAX, base.courses.length)} />
            <div className="grid min-w-0 gap-5">
              <section className={ui.surface} aria-labelledby="today-title">
                <div className={ui.sectionHeader}>
                  <h2 id="today-title">คาบวันนี้</h2>
                  <Link href="/live" className={`${ui.link} -mr-2.5`}>ดูกล้อง</Link>
                </div>
                {!extra ? <RowsSkeleton rows={2} />
                  : !extra.today ? <p className="text-cp-muted">โหลดคาบวันนี้ไม่ได้</p>
                  : extra.today.length === 0 ? <p className="text-cp-muted">วันนี้ไม่มีคาบ</p>
                  : <div className="max-h-[460px] overflow-y-auto"><SessionRows sessions={extra.today} /></div>}
              </section>
              <RoomChart rooms={base.rooms} schedules={schedules} />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function OverviewSkeleton() {
  return (
    <>
      <div className={ui.surface}><FiguresSkeleton count={4} /></div>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_352px]">
        <div className={ui.surface}><BlockSkeleton className="h-[300px]" /></div>
        <div className={ui.surface}><RowsSkeleton rows={3} /></div>
      </div>
    </>
  );
}

function Numbers({ base, extra, overview }: { base: Base; extra: Extra | null; overview: Overview | null }) {
  const students = base.users.filter((user) => user.role === "student");
  const faces = students.filter((user) => user.hasFace).length;
  // กล้องภาพรวมไม่ได้ส่งสถานะ จึงไม่นับ
  const cameras = extra?.cameras?.map((camera) => cameraState(camera, extra.at)).filter((state) => state !== "unknown");
  const online = cameras?.filter((state) => state === "online").length ?? 0;
  const latest = overview?.weeks.at(-1);
  const items = [
    { label: "อัตราเข้าเรียน", value: overview ? percent(rateOf(overview.counts)) : "...", note: latest ? `สัปดาห์ ${weekLabel(latest.week)} ${percent(rateOf(latest.counts))}` : "" },
    { label: "คาบที่มีผล", value: overview ? overview.sessions.toLocaleString("th-TH") : "...", note: overview?.counts.pending ? `รอตรวจ ${overview.counts.pending.toLocaleString("th-TH")} รายการ` : "" },
    { label: "กล้องที่ติดต่ออยู่", value: cameras ? online : extra ? "-" : "...", total: cameras?.length, note: cameras && online < cameras.length ? `ไม่ติดต่อ ${cameras.length - online} ตัว` : "" },
    { label: "ลงทะเบียนใบหน้า", value: faces.toLocaleString("th-TH"), total: students.length, note: faces < students.length ? `เหลือ ${(students.length - faces).toLocaleString("th-TH")} คน` : "" },
  ];
  return (
    <section className={`${ui.surface} cp-fade`} aria-label="ตัวเลขรวม">
      <dl className="grid grid-cols-2 gap-y-5 lg:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="border-cp-border px-5 first:pl-0 max-lg:odd:pl-0 even:border-l lg:border-l lg:first:border-0">
            <dt className="text-[15px]">{item.label}</dt>
            <dd key={item.value === "..." ? "wait" : "ready"} className="cp-fade">
              <span className="block font-display text-[30px] leading-tight font-semibold tabular-nums">{item.value}{item.total !== undefined && <span className="text-lg font-medium text-cp-muted"> / {item.total.toLocaleString("th-TH")}</span>}</span>
              <span className="block min-h-5.5 text-sm text-cp-muted">{item.note}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Todo({ base, extra }: { base: Base; extra: Extra | null }) {
  const missing = base.users.filter((user) => user.role === "student" && !user.hasFace).length;
  const noTeacher = base.courses.filter((course) => base.users.find((user) => user.id === course.teacherId)?.role !== "teacher").length;
  const pending = extra?.leaves?.filter((leave) => leave.status === "pending").length ?? 0;
  const outsiders = extra?.views?.filter((view) => !view.isTeacherOfCourse) ?? [];
  const offline = Map.groupBy((extra?.cameras ?? []).filter((camera) => cameraState(camera, extra!.at) === "offline"), (camera) => camera.roomId);
  const items = [
    ...[...offline.values()].map((cameras) => {
      const next = extra?.today?.find((session) => session.roomName === cameras[0].roomName && session.status !== "ended");
      return { href: "/admin/cameras", title: `กล้อง${roomLabel(cameras[0].roomName)} ไม่ติดต่อ ${cameras.length} ตัว`, detail: next ? `มีเรียน ${next.courseCode} วันนี้ ${formatTime(next.startsAt)}` : "วันนี้ไม่มีคาบแล้ว" };
    }).slice(0, 5),
    ...(noTeacher ? [{ href: "/admin/courses", title: `ยังไม่มีอาจารย์ผู้สอน ${noTeacher} วิชา`, detail: "เลือกผู้สอนที่หน้ารายวิชา" }] : []),
    ...(missing ? [{ href: "/admin/users", title: `ยังไม่ลงทะเบียนใบหน้า ${missing.toLocaleString("th-TH")} คน`, detail: "กล้องยังเช็กชื่อให้ไม่ได้" }] : []),
    ...(pending ? [{ href: "/admin/leave-statuses", title: `ใบลารอตรวจ ${pending} ใบ`, detail: "รออาจารย์ผู้สอน" }] : []),
    ...(outsiders.length ? [{ href: "/admin/video-views", title: `ดูกล้องวิชาที่ไม่ได้สอน ${outsiders.length} ครั้ง`, detail: `ล่าสุด ${outsiders[0].viewerName || outsiders[0].viewerEmail}, ${outsiders[0].courseCode}` }] : []),
  ];
  return (
    <section className={ui.surface} aria-labelledby="todo-title">
      <h2 id="todo-title" className="mb-1.5">ต้องดูแล</h2>
      {items.length === 0 ? extra ? <p role="status">ไม่มีเรื่องค้าง</p> : <RowsSkeleton rows={3} /> : <ul className="cp-rows">{items.map((item) => <RowLink key={item.title} {...item} />)}</ul>}
    </section>
  );
}

function WeekTable({ overview }: { overview: Overview }) {
  const number = "text-right tabular-nums";
  return (
    <div className={`${ui.tableWrap} max-h-96 overflow-y-auto`}>
      <table>
        <thead><tr><th scope="col">สัปดาห์</th>{["คาบ", "มา", "สาย", "ขาด", "ลา", "เข้าเรียน"].map((label) => <th key={label} scope="col" className="!text-right">{label}</th>)}</tr></thead>
        <tbody>
          {overview.weeks.map(({ week, sessions, counts }) => (
            <tr key={week}>
              <td>{weekLabel(week)}</td>
              {[sessions, counts.present, counts.late, counts.absent, counts.leave].map((value, index) => <td key={index} className={number}>{value.toLocaleString("th-TH")}</td>)}
              <td className={`${number} font-semibold`}>{percent(rateOf(counts))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MissedChart({ overview, waiting }: { overview: Overview | null; waiting: number }) {
  const [all, setAll] = useState(false);
  const rows = (overview?.courses ?? []).map(({ course, counts }) => {
    const decided = counts.total - counts.pending;
    return { course, counts, absent: (counts.absent / decided) * 100, late: (counts.late / decided) * 100 };
  });
  const longest = Math.max(5, ...rows.map((row) => row.absent + row.late));
  return (
    <section className={ui.surface} aria-labelledby="missed-title">
      <h2 id="missed-title">ขาดและสายรายวิชา</h2>
      {!overview ? <div className="mt-8"><BarSkeleton rows={waiting} rowHeight={64} label="กำลังรวมข้อมูลทุกวิชา..." /></div> : rows.length === 0 ? <p className="mt-2 text-cp-muted">ยังไม่มีผลเช็กชื่อในช่วงนี้</p> : (
        <>
          <ul className="mt-1 mb-3 flex gap-5 text-sm text-cp-muted">
            <li className="flex items-center gap-2"><span className="size-3 rounded bg-[#c23b2a]" />ขาด</li>
            <li className="flex items-center gap-2"><span className="size-3 rounded bg-[#eda32b]" />สาย</li>
          </ul>
          <ChartReveal>
            <ul className="grid gap-1">
              {rows.slice(0, all ? undefined : LIST_MAX).map(({ course, counts, absent, late }, index) => (
                <li key={course.id} style={order(index)}>
                  <Link href={`/courses/${course.id}/reports`} data-tip={`${courseLabel(course)}\nขาด ${counts.absent} ครั้ง (${percent(absent)})\nสาย ${counts.late} ครั้ง (${percent(late)})`} className="-mx-2.5 grid grid-cols-[minmax(90px,38%)_minmax(0,1fr)] items-center gap-3 rounded-xl px-2.5 py-2 text-cp-ink no-underline hover:bg-cp-bg">
                    <span className="min-w-0">
                      <strong className="block font-semibold">{course.code}</strong>
                      <span className="line-clamp-2 text-sm text-cp-muted">{course.name}</span>
                    </span>
                    <span className="flex items-center gap-0.5">
                      <span className="cp-bar flex h-4.5 gap-0.5 overflow-hidden rounded-r" style={{ width: `${((absent + late) / longest) * 78}%` }}>
                        {absent > 0 && <span className="min-w-0 basis-0 rounded-l-sm bg-[#c23b2a]" style={{ flexGrow: counts.absent }} />}
                        {late > 0 && <span className="min-w-0 basis-0 bg-[#eda32b]" style={{ flexGrow: counts.late }} />}
                      </span>
                      <span className="cp-bar-label pl-2 font-semibold tabular-nums">{percent(absent + late)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </ChartReveal>
          {rows.length > LIST_MAX && <button type="button" className={`${ui.link} mt-1 -ml-2.5`} onClick={() => setAll((value) => !value)}>{all ? "ย่อ" : `ดูทั้งหมด ${rows.length} วิชา`}</button>}
        </>
      )}
    </section>
  );
}

function RoomChart({ rooms, schedules }: { rooms: Room[]; schedules: Schedule[] | null }) {
  const used = schedules && roomHours(schedules);
  const idle = used ? rooms.filter((room) => !used.some((item) => item.roomId === room.id)).length : 0;
  const longest = Math.max(1, ...(used ?? []).map((room) => room.hours));
  return (
    <section className={ui.surface} aria-labelledby="room-hours-title">
      <h2 id="room-hours-title" className="mb-2.5">ชั่วโมงใช้ห้องต่อสัปดาห์</h2>
      {!used ? <BarSkeleton rows={Math.min(4, rooms.length)} rowHeight={38} /> : used.length === 0 ? <p className="text-cp-muted">ยังไม่มีตารางประจำ</p> : (
        <ChartReveal>
          <ul className="grid gap-3.5">
            {used.slice(0, LIST_MAX).map((room, index) => (
              <li key={room.roomId} style={order(index)} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3">
                <strong className="font-semibold [overflow-wrap:anywhere]">{room.roomName}</strong>
                <span className="flex items-center gap-2.5">
                  <span className="cp-bar h-4.5 rounded-r bg-[#3f7fc1]" style={{ width: `${(room.hours / longest) * 84}%` }} />
                  <span className="cp-bar-label font-semibold tabular-nums">{Number(room.hours.toFixed(1))}</span>
                </span>
              </li>
            ))}
          </ul>
        </ChartReveal>
      )}
      {used && (idle > 0 || used.length > LIST_MAX) && <p className="mt-4 text-sm text-cp-muted">{used.length > LIST_MAX && `อีก ${used.length - LIST_MAX} ห้องมีคาบน้อยกว่านี้ `}{idle > 0 && `อีก ${idle} ห้องยังไม่มีคาบ`}</p>}
    </section>
  );
}
