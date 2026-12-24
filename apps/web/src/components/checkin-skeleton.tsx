"use client";

import { ui } from "@/lib/ui";
import { AttendanceStrip } from "./attendance-strip";
import { Icon } from "./icon";
import { Bone, Skeleton, TableSkeleton, TextBone, titleWidth } from "./skeleton";
import { useT } from "@/lib/i18n";

export function PickerSkeleton() {
  return (
    <div className="flex min-w-0 items-center gap-2" aria-hidden="true">
      <button type="button" disabled className={ui.arrow}><Icon name="left" /></button>
      <span className="flex h-11 w-58 min-w-0 flex-1 items-center rounded-xl border border-cp-border-strong bg-cp-surface px-3.5 sm:flex-none"><TextBone className="w-36" /></span>
      <button type="button" disabled className={ui.arrow}><Icon name="right" /></button>
    </div>
  );
}

// ปุ่มดูกล้องกับเวลาของคาบบนแถบฟ้า
export function SessionLineSkeleton() {
  return (
    <span className="cp-bone-band contents" aria-hidden="true">
      <Bone className="h-11 w-22 !rounded-[11px]" />
      <TextBone className="w-60" />
    </span>
  );
}

export function CheckinSkeleton({ band = false }: { band?: boolean }) {
  const t = useT();
  return (
    <>
      {band && <div className="cp-band flex flex-wrap items-center gap-x-3 gap-y-2.5"><PickerSkeleton /><SessionLineSkeleton /></div>}
      <div className={`${ui.surface} !py-4`}><Skeleton><AttendanceStrip count={null} /></Skeleton></div>
      <section className={ui.surface} aria-label={t("รายชื่อ")}>
        <div className={ui.sectionHeader}>
          <h2>{t("รายชื่อ")}</h2>
          <input type="search" disabled readOnly value="" aria-label={t("ค้นชื่อหรือรหัส")} placeholder={t("ค้นชื่อหรือรหัส")} className="w-full sm:w-52" />
        </div>
        <TableSkeleton
          className="table-fixed"
          head={[{ label: t("นักศึกษา"), className: "w-[38%]" }, { label: t("เข้า"), className: "w-16" }, { label: t("อยู่ในห้อง") }, { label: t("สถานะ"), className: "w-[148px]" }]}
          cells={(index) => (
            <>
              <td>
                <div className="flex items-center gap-3">
                  <Bone className="size-9 shrink-0 !rounded-full" />
                  <div className="min-w-0 leading-snug"><div><TextBone className={titleWidth(index)} /></div><div className="text-sm"><TextBone className="w-18" /></div></div>
                </div>
              </td>
              <td><TextBone className="w-10" /></td>
              <td><Bone className="h-2 !rounded-full" /></td>
              <td><Bone className="h-10 !rounded-xl" /></td>
            </>
          )}
        />
      </section>
    </>
  );
}
