"use client";

import type { CSSProperties, ReactNode } from "react";
import { ui } from "@/lib/ui";
import { Icon } from "./icon";
import { useT } from "@/lib/i18n";

export const times = (count: number, render: (index: number) => ReactNode) => Array.from({ length: count }, (_, index) => render(index));

// ข้อความที่รออยู่ยาวไม่เท่ากัน
const TITLE = ["w-52", "w-40", "w-60", "w-44"];
const DETAIL = ["w-36", "w-48", "w-32", "w-40"];
export const titleWidth = (index: number) => TITLE[index % TITLE.length];
export const detailWidth = (index: number) => DETAIL[index % DETAIL.length];

// โครงหน้าระหว่างรอข้อมูล ส่วนที่รู้อยู่แล้ว (หัวข้อ หัวตาราง ปุ่ม) แสดงของจริง มีแท่งเทาเฉพาะข้อมูล
// โปรแกรมอ่านจอได้ยินแค่ label
export function Skeleton({ label = "กำลังโหลด...", className = "", children }: { label?: string; className?: string; children: ReactNode }) {
  const t = useT();
  return (
    <div role="status" className="min-w-0">
      <span className="sr-only">{t(label)}</span>
      <div aria-hidden="true" className={`min-w-0 ${className}`}>{children}</div>
    </div>
  );
}

// รูปทรงแทนรูป ปุ่ม หรือช่องกรอก
export function Bone({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span className={`cp-bone block ${className}`} style={style} />;
}

// แทนข้อความหนึ่งช่วง วางใน element เดียวกับของจริงแล้วบรรทัดสูงเท่ากันเอง
export function TextBone({ className = "w-24" }: { className?: string }) {
  return <span className={`cp-bone cp-bone-text ${className}`} aria-hidden="true" />;
}

// แถวรายการ lead คือของหน้าแถว tail คือของท้ายแถว link คือแถวที่กดได้ทั้งแถว
export function ListSkeleton({ rows = 4, lead, tail, link = false, label }: { rows?: number; lead?: ReactNode; tail?: ReactNode; link?: boolean; label?: string }) {
  return (
    <Skeleton label={label}>
      <ul className="cp-rows" data-fade={rows > 3}>
        {times(rows, (index) => (
          <li key={index} className={link ? "!py-3" : ""}>
            {lead}
            <p className="min-w-0 flex-1">
              <strong className="block"><TextBone className={titleWidth(index)} /></strong>
              <span className={`text-sm ${link ? "block" : ""}`}><TextBone className={detailWidth(index)} /></span>
            </p>
            {tail}
            {link && <Icon name="right" className="size-4.5 shrink-0 text-cp-border-strong" />}
          </li>
        ))}
      </ul>
    </Skeleton>
  );
}

export interface Column { label: string; className?: string }

// หัวตารางจริง ข้อมูลในแถวเป็นแท่ง
export function TableSkeleton({ head, rows = 8, cells, className }: { head: Column[]; rows?: number; cells: (index: number) => ReactNode; className?: string }) {
  return (
    <Skeleton>
      <div className={ui.tableWrap} data-fade="true">
        <table className={className}>
          <thead><tr>{head.map((column, index) => <th key={index} className={column.className}>{column.label}</th>)}</tr></thead>
          <tbody>{times(rows, (index) => <tr key={index}>{cells(index)}</tr>)}</tbody>
        </table>
      </div>
    </Skeleton>
  );
}

// แถวรายวิชา ใช้คลาสเดียวกับ CourseRow
export function CoursesSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className={ui.surface}>
      <Skeleton>
        <ul className="cp-rows" data-fade={rows > 3}>
          {times(rows, (index) => (
            <li key={index} className="flex-wrap !gap-x-5 !gap-y-2">
              <div className="flex min-w-0 flex-[1_1_320px] items-center gap-4 max-sm:basis-full">
                <Bone className="min-h-13 w-23 shrink-0 !rounded-xl" />
                <span className="min-w-0 flex-1">
                  <strong className="block text-base leading-[1.45]"><TextBone className={titleWidth(index)} /></strong>
                  <span className="block text-sm"><TextBone className={detailWidth(index)} /></span>
                </span>
              </div>
              <RateSkeleton />
              <div className="-mx-2.5 flex flex-wrap items-center">{["w-14", "w-12", "w-8", "w-5"].map((width) => <span key={width} className="cp-link"><TextBone className={width} /></span>)}</div>
            </li>
          ))}
        </ul>
      </Skeleton>
    </div>
  );
}

const RATE = [72, 90, 64, 84, 96, 78, 88, 70, 92, 80];

export function RateSkeleton() {
  return (
    <div className="flex w-47 shrink-0 items-center gap-4" aria-hidden="true">
      <div className="flex h-8 items-end gap-[3px]">{RATE.map((height, index) => <Bone key={index} className="w-2 !rounded-[3px]" style={{ height: `${height}%` }} />)}</div>
      <p className="leading-tight">
        <strong className="block font-display text-lg"><TextBone className="w-9" /></strong>
        <span className="text-[13px]"><TextBone className="w-12" /></span>
      </p>
    </div>
  );
}

// กราฟเวลาเข้าห้อง จุดหนึ่งจุดคือหนึ่งคน
const ARRIVALS = [1, 2, 4, 6, 5, 3, 2, 1, 1];

export function ArrivalSkeleton() {
  return (
    <Skeleton>
      <div className="relative h-[290px] overflow-hidden rounded-2xl bg-cp-bg-elevated">
        <div className="absolute bottom-[7px] left-[7%] flex items-end gap-px">
          {ARRIVALS.map((people, index) => <div key={index} className="grid gap-0.5">{times(people, (person) => <Bone key={person} className="size-[19px] !rounded-full" />)}</div>)}
        </div>
      </div>
      <div className="flex h-7 justify-between px-6 pt-1 text-[13px]">{times(6, (index) => <TextBone key={index} className={`w-9 ${index % 2 ? "max-sm:hidden" : ""}`} />)}</div>
    </Skeleton>
  );
}

// กราฟเส้นรายสัปดาห์ เส้นแนวนอนอยู่ที่เดียวกับของจริง
const TREND = [[0, 46], [14, 34], [28, 52], [42, 30], [57, 40], [71, 20], [86, 32], [100, 14]];

export function TrendSkeleton({ label }: { label?: string }) {
  const edge = (offset: string) => TREND.map(([x, y]) => `${x}% calc(${y}% + ${offset})`);
  return (
    <Skeleton label={label}>
      <div className="relative h-[250px] text-[13px]">
        <div className="absolute inset-x-0 top-7 bottom-7.5 flex flex-col justify-between">
          {times(5, (index) => <div key={index} className="flex h-0 items-center gap-2 pr-7.5"><span className="w-10 text-right"><TextBone className="w-7" /></span><i className="h-px flex-1 bg-cp-border" /></div>)}
        </div>
        <Bone className="absolute top-7 right-7.5 bottom-7.5 left-12 !rounded-none" style={{ clipPath: `polygon(${[...edge("0px"), ...edge("4px").reverse()].join()})` }} />
        <div className="absolute inset-x-0 bottom-0 flex justify-between pr-4 pl-9">{times(5, (index) => <TextBone key={index} className="w-10" />)}</div>
      </div>
    </Skeleton>
  );
}

// ยังไม่รู้ว่าเป็นหน้าไหน
export function PageSkeleton() {
  return (
    <>
      <div className={ui.pageHeader}><Skeleton className="cp-bone-band"><p className="font-display text-[1.75rem] leading-[1.35]"><TextBone className="w-48" /></p></Skeleton></div>
      <div className={ui.surface}><ListSkeleton rows={5} /></div>
    </>
  );
}

// ทั้งจอ ระหว่างตรวจสิทธิ์
export function ShellSkeleton() {
  return (
    <div className="cp-shell">
      <div className="cp-side" aria-hidden="true">
        <div className="mb-4 flex min-h-11 items-center gap-2.5 pl-1 text-xl"><Bone className="size-[38px] !rounded-xl" /><span className="label"><TextBone className="w-24" /></span></div>
        <div className="grid flex-1 content-start gap-[3px]">
          {["w-14", "w-16", "w-12", "w-14"].map((width, index) => <div key={index} className="flex min-h-11 items-center gap-3 px-3.25"><Bone className="size-5" /><span className="label"><TextBone className={width} /></span></div>)}
        </div>
        <div className="flex items-center gap-3 px-1.5 py-1.5"><Bone className="size-[34px] !rounded-full" /><span className="label text-[13.5px] leading-snug"><span className="block"><TextBone className="w-28" /></span><TextBone className="w-14" /></span></div>
      </div>
      <div className="cp-topbar" aria-hidden="true" />
      <div className="app-content overflow-hidden px-4 pt-5 sm:px-8 sm:pt-7.5"><div className="mx-auto grid max-w-[1360px] gap-5"><PageSkeleton /></div></div>
    </div>
  );
}
