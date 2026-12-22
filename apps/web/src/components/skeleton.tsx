import type { ReactNode } from "react";
import { ui } from "@/lib/ui";

const times = (count: number, render: (index: number) => ReactNode) => Array.from({ length: count }, (_, index) => render(index));

// โครงหน้าระหว่างรอข้อมูล โปรแกรมอ่านจอได้ยินแค่ label
export function Skeleton({ label = "กำลังโหลด...", className = "", children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" className="min-w-0">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={`cp-skeleton min-w-0 ${className}`}>{children}</div>
    </div>
  );
}

export function Bone({ className = "" }: { className?: string }) {
  return <span className={`cp-bone block ${className}`} />;
}

const NAME = ["w-[38%]", "w-[30%]", "w-[44%]", "w-[34%]"];
const DETAIL = ["w-[24%]", "w-[32%]", "w-[20%]", "w-[28%]"];

function Rows({ rows, avatar }: { rows: number; avatar: boolean }) {
  return (
    <div className="cp-bone-rows">
      {times(rows, (index) => (
        <div key={index} className="flex min-h-[68px] items-center gap-4">
          {avatar && <Bone className="size-10 shrink-0 !rounded-xl" />}
          <div className="grid min-w-0 flex-1 gap-2.5">
            <Bone className={`h-3.5 ${NAME[index % NAME.length]}`} />
            <Bone className={`h-3 ${DETAIL[index % DETAIL.length]}`} />
          </div>
          <Bone className="h-3.5 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

// แถวรายการ ใช้ในการ์ดที่มีหัวข้ออยู่แล้ว
export function RowsSkeleton({ rows = 5, avatar = false, label }: { rows?: number; avatar?: boolean; label?: string }) {
  return <Skeleton label={label}><Rows rows={rows} avatar={avatar} /></Skeleton>;
}

// ทั้งการ์ด title = มีหัวข้อ
export function CardSkeleton({ rows = 6, avatar = false, title = false }: { rows?: number; avatar?: boolean; title?: boolean }) {
  return (
    <div className={ui.surface}>
      <Skeleton>
        {title && <Bone className="mb-3 h-5 w-44" />}
        <Rows rows={rows} avatar={avatar} />
      </Skeleton>
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div className={`${ui.surface} w-full max-w-[520px]`}>
      <Skeleton className="grid gap-5">
        <Bone className="h-5 w-36" />
        {times(fields, (index) => <div key={index} className="grid gap-2"><Bone className="h-3.5 w-28" /><Bone className="h-11 w-46 !rounded-[11px]" /></div>)}
      </Skeleton>
    </div>
  );
}

function Figures({ count }: { count: number }) {
  return (
    <div className="flex flex-wrap gap-x-10 gap-y-4">
      {times(count, (index) => <div key={index} className="grid content-end gap-2.5"><Bone className={index ? "h-6 w-10" : "h-9 w-28"} /><Bone className="h-3 w-14" /></div>)}
    </div>
  );
}

export function FiguresSkeleton({ count = 7 }: { count?: number }) {
  return <Skeleton><Figures count={count} /></Skeleton>;
}

// ตัวเลขของคาบกับกราฟเวลาเข้า
export function SessionSkeleton() {
  return <Skeleton className="grid gap-6"><Figures count={7} /><Bone className="h-[230px] !rounded-xl" /></Skeleton>;
}

export function CheckinSkeleton() {
  return (
    <>
      <div className={ui.surface}><FiguresSkeleton /></div>
      <CardSkeleton rows={7} avatar title />
    </>
  );
}

export function BlockSkeleton({ className, label }: { className: string; label?: string }) {
  return <Skeleton label={label}><Bone className={`w-full !rounded-xl ${className}`} /></Skeleton>;
}

// แท่งกราฟ สูงเท่าของจริง หน้าจะได้ไม่กระโดด
export function BarSkeleton({ rows, rowHeight, label }: { rows: number; rowHeight: number; label?: string }) {
  return (
    <Skeleton label={label}>
      {times(rows, (index) => (
        <div key={index} className="flex items-center gap-4" style={{ height: rowHeight }}>
          <Bone className="h-3.5 w-[22%]" />
          <span className="cp-bone h-4.5" style={{ width: `${58 - (index % 4) * 8}%` }} />
        </div>
      ))}
    </Skeleton>
  );
}

// ตารางสัปดาห์บนแถบฟ้า
export function WeekSkeleton() {
  return (
    <Skeleton className="cp-bone-band cp-week sm:pt-7">
      {times(6, (index) => <div key={index} className="grid grid-cols-[78px_minmax(0,1fr)] items-center gap-3.5"><Bone className="h-3.5 w-14" /><Bone className="h-10 !rounded-[10px]" /></div>)}
    </Skeleton>
  );
}

export function PageSkeleton() {
  return (
    <>
      <div className={ui.pageHeader}><Skeleton className="cp-bone-band"><Bone className="h-7 w-48" /></Skeleton></div>
      <CardSkeleton />
    </>
  );
}

// ทั้งจอ ระหว่างตรวจสิทธิ์
export function ShellSkeleton() {
  return (
    <div className="cp-shell">
      <div className="cp-side" aria-hidden="true">
        <div className="cp-skeleton grid gap-6 px-2 pt-3"><Bone className="mb-3 h-7 w-32" />{times(4, (index) => <Bone key={index} className="h-4 w-28" />)}</div>
      </div>
      <div className="cp-topbar" aria-hidden="true" />
      <div className="app-content overflow-hidden px-4 pt-5 sm:px-8 sm:pt-7.5"><div className="mx-auto grid max-w-[1360px] gap-5"><PageSkeleton /></div></div>
    </div>
  );
}
