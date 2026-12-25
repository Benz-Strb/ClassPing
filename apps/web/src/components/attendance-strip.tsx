"use client";

import type { countAttendance, CountKey } from "@/lib/attendance";
import { TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

const ITEMS: { key: CountKey; label: string; dot: string }[] = [
  { key: "review", label: "รอตรวจ", dot: "bg-cp-pending" },
  { key: "out", label: "นอกห้อง", dot: "border-2 border-cp-late" },
  { key: "unseen", label: "ยังไม่เห็น", dot: "bg-cp-unseen" },
  { key: "late", label: "สาย", dot: "bg-cp-late" },
  { key: "absent", label: "ขาด", dot: "bg-cp-absent" },
  { key: "leave", label: "ลา", dot: "bg-cp-leave" },
  { key: "present", label: "มา", dot: "bg-cp-present" },
];

export const countLabel = (key: CountKey) => ITEMS.find((item) => item.key === key)?.label ?? "เข้าเรียน";

// ตัวเลขของคาบ ใส่ onSelect แล้วกดกรองรายชื่อได้ count เป็น null คือยังโหลดอยู่
export function AttendanceStrip({ count, selected, onSelect }: { count: ReturnType<typeof countAttendance> | null; selected?: CountKey; onSelect?: (key: CountKey) => void }) {
  const t = useT();
  const cell = "min-h-0 rounded-xl px-2.5 py-1.5 text-left font-normal";
  const items = ITEMS.filter((item) => !((item.key === "out" || item.key === "unseen") && !count?.[item.key]));
  const render = (key: CountKey, content: React.ReactNode, className = "") => onSelect ? (
    <button key={key} type="button" aria-pressed={selected === key} onClick={() => onSelect(key)} className={`${cell} hover:bg-cp-bg aria-pressed:bg-cp-selected ${className}`}>
      {content}
    </button>
  ) : (
    <div key={key} className={`${cell} ${className}`}>{content}</div>
  );
  return (
    <div className="-mx-2.5 flex flex-wrap items-end gap-x-1 gap-y-1">
      {render(onSelect ? "total" : "joined", (
        <>
          <span className="block font-display text-[40px] leading-none font-semibold whitespace-nowrap">
            {count ? <>{count.joined} <span className="text-base font-medium text-cp-muted">{t(`/ ${count.total} คน`)}</span></> : <TextBone className="w-29" />}
          </span>
          <span className="mt-1.5 block text-sm text-cp-muted">{t("เข้าเรียน")}</span>
        </>
      ), "mr-2 max-sm:basis-full")}
      {items.map((item) => render(item.key, (
        <>
          <span className="block font-display text-[24px] leading-tight font-semibold">{count ? count[item.key] : <TextBone className="w-5" />}</span>
          <span className="flex items-center gap-1.5 text-sm whitespace-nowrap text-cp-muted">
            <span className={`size-2.5 rounded-full ${item.dot}`} aria-hidden="true" />
            {t(item.label)}
          </span>
        </>
      ), "min-w-[68px]"))}
    </div>
  );
}
