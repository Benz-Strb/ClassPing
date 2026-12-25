"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { academicYearOf, studentYear } from "@/lib/admin-groups";
import type { CourseSummary, Overview, Period } from "@/lib/overview";
import { rateOf, type AttendanceCounts } from "@/lib/reports";
import { courseLabel } from "@/lib/text";
import { WEEKDAYS } from "@/lib/time";
import type { AdminUser } from "@/lib/types";
import { ui } from "@/lib/ui";
import { ChartReveal } from "./chart-reveal";
import { useFoldList } from "./fold-list";
import { Icon } from "./icon";
import { Bone, ListSkeleton, Skeleton, TableSkeleton, TextBone, times, titleWidth } from "./skeleton";
import { RowLink } from "./teacher-home";
import { useT } from "@/lib/i18n";

const LIST_MAX = 8;
// ความยาวแท่งระหว่างโหลด (%)
export const WAITING = [68, 54, 44, 32];
// แท่งไล่ขึ้นทีละแถว
export const order = (index: number) => ({ "--i": index % LIST_MAX }) as CSSProperties;
export const percent = (value: number | null) => (value === null ? "-" : `${value.toFixed(1)}%`);
const count = (value: number) => value.toLocaleString("th-TH");

function NoResults() {
  const t = useT();
  return <p className="text-cp-muted">{t("ยังไม่มีผลเช็กชื่อในช่วงนี้")}</p>;
}

export const STATUSES: { key: Exclude<keyof AttendanceCounts, "total">; label: string; color: string }[] = [
  { key: "present", label: "มา", color: "bg-cp-present" },
  { key: "late", label: "สาย", color: "bg-cp-late" },
  { key: "absent", label: "ขาด", color: "bg-cp-absent" },
  { key: "leave", label: "ลา", color: "bg-cp-leave" },
  { key: "pending", label: "รอตรวจ", color: "bg-cp-pending" },
];

function Segments({ counts, className }: { counts: AttendanceCounts; className: string }) {
  return (
    <span className={`cp-bar flex w-full gap-0.5 overflow-hidden rounded ${className}`}>
      {STATUSES.map(({ key, color }) => counts[key] > 0 && <span key={key} className={`min-w-0 basis-0 ${color}`} style={{ flexGrow: counts[key] }} />)}
    </span>
  );
}

// สัดส่วนผลเช็กชื่อทุกคนทุกคาบ
export function StatusShare({ overview }: { overview: Overview | null }) {
  const t = useT();
  const counts = overview?.counts;
  return (
    <section className={ui.surface} aria-labelledby="share-title">
      <h2 id="share-title" className="mb-3">{t("ผลเช็กชื่อ")}</h2>
      {counts?.total === 0 ? <NoResults /> : (
        <>
          {counts ? <ChartReveal><Segments counts={counts} className="h-6" /></ChartReveal> : <Skeleton label={t("กำลังรวมข้อมูลทุกวิชา...")}><Bone className="h-6 !rounded" /></Skeleton>}
          <dl className="mt-3">
            {STATUSES.map(({ key, label, color }) => (
              <div key={key} className="flex items-center gap-3 border-t border-cp-border py-2.5 first:border-0 last:pb-0">
                <dt className="flex flex-1 items-center gap-2.5"><span className={`size-3 rounded ${color}`} aria-hidden="true" />{t(label)}</dt>
                <dd className="tabular-nums">{counts ? <><strong className="font-semibold">{count(counts[key])}</strong> <span className="text-cp-muted">{t("ครั้ง")}</span></> : <TextBone className="w-14" />}</dd>
                <dd className="w-16 text-right text-cp-muted tabular-nums">{counts ? percent((counts[key] / counts.total) * 100) : <TextBone className="w-10" />}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

const PERIODS: { key: Period; label: string; hint: string }[] = [
  { key: "morning", label: "เช้า", hint: "ก่อน 12:00" },
  { key: "afternoon", label: "บ่าย", hint: "12:00–17:59" },
  { key: "evening", label: "ค่ำ", hint: "ตั้งแต่ 18:00" },
];

// อัตราเข้าเรียนแยกวันและช่วงเวลาที่เริ่มคาบ ยิ่งเข้าเรียนมากสียิ่งชัด
export function SlotRates({ overview }: { overview: Overview | null }) {
  const t = useT();
  const slots = overview?.slots.filter((slot) => rateOf(slot.counts) !== null);
  const rates = slots?.map((slot) => rateOf(slot.counts)!) ?? [];
  const low = Math.min(...rates);
  const spread = Math.max(...rates) - low;
  const days = [1, 2, 3, 4, 5, 6, 0].filter((day) => !slots || (day > 0 && day < 6) || slots.some((slot) => slot.weekday === day));
  return (
    <section className={ui.surface} aria-labelledby="slot-title">
      <h2 id="slot-title" className="mb-2">{t("อัตราเข้าเรียนตามวันและเวลา")}</h2>
      {slots?.length === 0 ? <NoResults /> : (
        <table className="!min-w-0 table-fixed border-separate border-spacing-1">
          <thead>
            <tr>
              <th scope="col" className="w-22 !border-0 !px-0"><span className="sr-only">{t("วัน")}</span></th>
              {PERIODS.map((period) => <th key={period.key} scope="col" className="!border-0 !px-1 !py-1 !text-center !whitespace-normal"><span className="block text-[15px] text-cp-ink">{t(period.label)}</span>{t(period.hint)}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day}>
                <th scope="row" className="!border-0 !px-0 !py-0 !text-[15px] !text-cp-ink">{t(WEEKDAYS[day])}</th>
                {PERIODS.map((period) => {
                  const slot = slots?.find((item) => item.weekday === day && item.period === period.key);
                  if (!slots) return <td key={period.key} className="!border-0 !p-0"><Bone className="h-10 !rounded-lg" /></td>;
                  if (!slot) return <td key={period.key} className="h-10 rounded-lg !border-0 bg-cp-surface-subtle !p-0 text-center text-cp-muted">-</td>;
                  const rate = rateOf(slot.counts)!;
                  const strength = spread ? 14 + ((rate - low) / spread) * 46 : 40;
                  return (
                    <td
                      key={period.key}
                      className="h-10 rounded-lg !border-0 !p-0 text-center font-semibold"
                      style={{ background: `color-mix(in srgb, var(--color-cp-present) ${strength}%, var(--color-cp-surface))` }}
                      data-tip={t(`${WEEKDAYS[day]} ${period.label} ${slot.sessions} คาบ\nมา ${slot.counts.present} สาย ${slot.counts.late} ขาด ${slot.counts.absent} ลา ${slot.counts.leave}`)}
                    >
                      {percent(rate)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

type SortKey = "code" | "students" | "sessions" | "present" | "late" | "absent" | "leave" | "pending" | "rate";
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "rate", label: "เข้าเรียน" },
  { key: "students", label: "นักศึกษา" },
  { key: "sessions", label: "คาบ" },
  ...STATUSES.map(({ key, label }) => ({ key, label })),
];

function valueOf(row: CourseSummary, key: SortKey): number | string {
  if (key === "code") return row.course.code;
  if (key === "rate") return rateOf(row.counts) ?? -1;
  return key === "students" || key === "sessions" ? row[key] : row.counts[key];
}

// ทุกวิชาที่มีผลแล้ว กดหัวตารางเพื่อเรียง
export function CourseTable({ overview, users, waiting, total }: { overview: Overview | null; users: AdminUser[]; waiting: number; total: number }) {
  const t = useT();
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "rate", up: true });
  const { box, open, limit, toggle } = useFoldList<HTMLDivElement>(LIST_MAX);
  const names = new Map(users.map((user) => [user.id, user.fullName ?? user.email]));
  const rows = [...(overview?.courses ?? [])].sort((a, b) => {
    const [x, y] = [valueOf(a, sort.key), valueOf(b, sort.key)];
    return (typeof x === "string" ? x.localeCompare(String(y), "th") : x - Number(y)) * (sort.up ? 1 : -1);
  });
  const without = total - rows.length;
  const head = (key: SortKey, label: string, className = "") => (
    <th key={key} scope="col" aria-sort={sort.key !== key ? "none" : sort.up ? "ascending" : "descending"} className={`!px-0 !py-0 ${className}`}>
      <button type="button" className={`relative min-h-10 !font-normal hover:text-cp-ink ${key === "code" ? "pr-5" : "px-3"}`} onClick={() => setSort((last) => ({ key, up: last.key === key ? !last.up : key === "code" || key === "rate" }))}>
        {t(label)}
        {sort.key === key && <Icon name="down" className={`absolute top-1/2 size-4 -translate-y-1/2 text-cp-ink ${key === "code" ? "right-0" : "-left-1.5"} ${sort.up ? "rotate-180" : ""}`} />}
      </button>
    </th>
  );
  return (
    <section className={ui.surface} aria-labelledby="courses-title">
      <h2 id="courses-title" className="mb-2">{t("รายวิชา")}</h2>
      {!overview ? (
        <TableSkeleton
          rows={waiting}
          className="!min-w-[980px]"
          head={[{ label: t("วิชา") }, ...COLUMNS.map(({ label }) => ({ label: t(label), className: "!text-right" })), { label: t("สัดส่วน"), className: "w-44" }]}
          cells={(index) => (
            <>
              <td><strong className="block"><TextBone className={titleWidth(index)} /></strong><span className="block text-sm"><TextBone className="w-36" /></span></td>
              {COLUMNS.map(({ key }) => <td key={key} className="text-right"><TextBone className="w-7" /></td>)}
              <td><Bone className="h-3 !rounded" /></td>
            </>
          )}
        />
      ) : rows.length === 0 ? <NoResults /> : (
        <ChartReveal>
          <div ref={box} className={ui.tableWrap}>
            <table className="!min-w-[980px]">
              <thead>
                <tr>
                  {head("code", t("วิชา"))}
                  {COLUMNS.map(({ key, label }) => head(key, label, "!text-right"))}
                  <th scope="col" className="w-44">{t("สัดส่วน")}</th>
                </tr>
              </thead>
              <tbody data-rows>
                {rows.slice(0, limit).map((row, index) => (
                  <tr key={row.course.id} style={order(index)}>
                    <td className="max-w-80 max-sm:w-44 max-sm:max-w-44">
                      <Link href={`/courses/${row.course.id}/reports`} className="font-semibold text-cp-ink no-underline hover:underline">{t(courseLabel(row.course))}</Link>
                      <span className="block text-sm text-cp-muted">{row.course.name}</span>
                      <span className="block text-sm text-cp-muted">{names.get(row.course.teacherId) ?? t("ไม่พบบัญชีผู้สอน")}</span>
                    </td>
                    {COLUMNS.map(({ key }) => (
                      <td key={key} className={`text-right ${key === "rate" ? "font-semibold" : key === "absent" && row.counts.absent ? "text-cp-danger" : ""}`}>
                        {key === "rate" ? percent(rateOf(row.counts)) : count(Number(valueOf(row, key)))}
                      </td>
                    ))}
                    <td><Segments counts={row.counts} className="h-3 min-w-36" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartReveal>
      )}
      {overview && (rows.length > LIST_MAX || without > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 text-sm text-cp-muted">
          {rows.length > LIST_MAX && <button type="button" className={`${ui.link} -ml-2.5`} onClick={toggle}>{t(open ? "ย่อ" : `ดูทั้งหมด ${rows.length} วิชา`)}</button>}
          {without > 0 && <p>{t(`อีก ${without} วิชายังไม่มีผลเช็กชื่อ`)}</p>}
        </div>
      )}
    </section>
  );
}

export function FrequentAbsences({ overview }: { overview: Overview | null }) {
  const t = useT();
  const list = overview?.absences ?? [];
  const { box, open, limit, toggle } = useFoldList<HTMLUListElement>(5);
  return (
    <section className={ui.surface} aria-labelledby="absence-title">
      <h2 id="absence-title" className="mb-1.5 flex items-center gap-3">{t("ขาดเรียนบ่อย ")}{list.length > 0 && <span className={ui.count}>{list.length}</span>}</h2>
      {!overview ? <ListSkeleton rows={4} link /> : list.length === 0 ? <p className="text-cp-muted">{t("ไม่มีคนขาดติดกันหรือขาดหลายครั้ง")}</p> : (
        <>
          <ul ref={box} className="cp-rows">
            {list.slice(0, limit).map((student) => (
              <RowLink
                key={`${student.course.id}-${student.studentCode}`}
                href={`/courses/${student.course.id}/reports?studentCode=${student.studentCode}`}
                title={student.fullName ?? student.studentCode}
                detail={t(`${student.course.code} ขาด ${student.absent} ครั้ง${student.streak >= 2 ? t(` ติดกัน ${student.streak} คาบล่าสุด`) : ""}`)}
              />
            ))}
          </ul>
          {list.length > 5 && <button type="button" className={`${ui.link} mt-1 -ml-2.5`} onClick={toggle}>{t(open ? "ย่อ" : `ดูทั้งหมด ${list.length} รายการ`)}</button>}
        </>
      )}
    </section>
  );
}

// ลงทะเบียนใบหน้าแยกชั้นปี
export function FacesByYear({ users, today }: { users: AdminUser[] | null; today: string }) {
  const t = useT();
  const years = [...Map.groupBy((users ?? []).filter((user) => user.role === "student"), (user) => studentYear(user.studentId, academicYearOf(today)))]
    .sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity));
  const line = (key: string | number, label: ReactNode, bar: ReactNode, value: ReactNode, index: number) => (
    <li key={key} style={order(index)} className="grid grid-cols-[92px_minmax(0,1fr)_76px] items-center gap-3">
      <span>{label}</span>{bar}<span className="text-right tabular-nums">{value}</span>
    </li>
  );
  return (
    <section className={ui.surface} aria-labelledby="faces-title">
      <h2 id="faces-title" className="mb-2.5">{t("ลงทะเบียนใบหน้าตามชั้นปี")}</h2>
      {!users ? <Skeleton><ul className="grid gap-3.5">{times(4, (index) => line(index, <TextBone className="w-14" />, <Bone className="h-4.5 !rounded" />, <TextBone className="w-12" />, index))}</ul></Skeleton>
        : years.length === 0 ? <p className="text-cp-muted">{t("ยังไม่มีนักศึกษา")}</p> : (
          <ChartReveal>
            <ul className="grid gap-3.5">
              {years.map(([year, members], index) => {
                const done = members.filter((user) => user.hasFace).length;
                return line(
                  year ?? "none",
                  t(year === null ? "ไม่ระบุ" : `ชั้นปีที่ ${year}`),
                  <span className="block overflow-hidden rounded bg-cp-track"><span className="cp-bar block h-4.5 bg-cp-chart" style={{ width: `${(done / members.length) * 100}%` }} /></span>,
                  <><strong className="font-semibold">{count(done)}</strong> <span className="text-cp-muted">/ {count(members.length)}</span></>,
                  index,
                );
              })}
            </ul>
          </ChartReveal>
        )}
    </section>
  );
}
