"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { rateOf, type ReportData } from "@/lib/reports";
import { bangkokDate, formatDay } from "@/lib/time";
import type { Course } from "@/lib/types";
import { ui } from "@/lib/ui";
import { RateSkeleton } from "./skeleton";
import { useT } from "@/lib/i18n";

const COLORS = ["var(--color-cp-tint-sky)", "var(--color-cp-tint-mint)", "var(--color-cp-tint-peach)"];
const BARS = 10;

// แถวรายวิชา ใช้ทั้งของอาจารย์และผู้ดูแล
export function CourseRow({ course, index, href, detail, report, actions }: { course: Course; index: number; href: string; detail: ReactNode; report: ReportData | null | undefined; actions: ReactNode }) {
  return (
    <li className="flex-wrap !gap-x-5 !gap-y-2">
      <Link href={href} className="group flex min-w-0 flex-[1_1_320px] items-center gap-4 text-cp-ink no-underline max-sm:basis-full">
        <span className="grid min-h-13 w-23 shrink-0 place-items-center rounded-xl px-2 py-1.5 text-center font-display text-base font-semibold text-cp-ink [overflow-wrap:anywhere]" style={{ background: COLORS[index % COLORS.length] }}>
          {course.code}
        </span>
        <span className="min-w-0 flex-1">
          <h2 className="font-sans text-base font-semibold [overflow-wrap:anywhere] group-hover:text-cp-link">{course.name}</h2>
          <span className="block text-sm text-cp-muted">{detail}</span>
        </span>
      </Link>
      <Rate report={report} />
      <div className="-mx-2.5 flex flex-wrap items-center">{actions}</div>
    </li>
  );
}

// อัตราเข้าเรียน 10 คาบล่าสุด
function Rate({ report }: { report: ReportData | null | undefined }) {
  const t = useT();
  const sessions = (report?.sessions ?? [])
    .map((session) => ({ ...session, rate: rateOf(session.counts) }))
    .filter((session) => session.rate !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(-BARS);
  if (report === undefined) return <RateSkeleton />;
  if (!report || !sessions.length) return <span className="hidden w-47 text-sm text-cp-muted xl:block">{report && t("ยังไม่มีผลเช็กชื่อ")}</span>;
  return (
    <div className="flex w-47 shrink-0 items-center gap-4">
      <div className="flex h-8 items-end gap-[3px]" aria-hidden="true">
        {sessions.map((session) => (
          <span key={session.sessionId} data-tip={t(`${formatDay(bangkokDate(new Date(session.startsAt)))}\nเข้าเรียน ${Math.round(session.rate!)}%`)} className="flex h-full w-2 items-end">
            <span className="w-full rounded-[3px] bg-cp-present/65" style={{ height: `${Math.max(6, session.rate!)}%` }} />
          </span>
        ))}
      </div>
      <p className="leading-tight">
        <strong className="block font-display text-lg font-semibold">{Math.round(report.summary.attendanceRate)}%</strong>
        <span className="text-[13px] text-cp-muted">{t("เข้าเรียน")}</span>
      </p>
    </div>
  );
}

export interface CourseFormValue { code: string; name: string; section: string }

export function CourseFields({ form, onChange }: { form: CourseFormValue; onChange: (form: CourseFormValue) => void }) {
  const t = useT();
  return (
    <>
      <label className={ui.fieldLabel}>
        {t("ชื่อวิชา")}
        <input required maxLength={200} value={form.name} onChange={(event) => onChange({ ...form, name: event.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={ui.fieldLabel}>
          {t("รหัสวิชา")}
          <input required maxLength={30} placeholder={t("เช่น CS101")} value={form.code} onChange={(event) => onChange({ ...form, code: event.target.value })} />
        </label>
        <label className={ui.fieldLabel}>
          {t("กลุ่มเรียน")}
          <input maxLength={30} placeholder={t("เช่น 01")} value={form.section} onChange={(event) => onChange({ ...form, section: event.target.value })} />
        </label>
      </div>
    </>
  );
}
