"use client";

import { formatTime } from "@/lib/time";
import type { TripView } from "@/lib/types";
import { useT } from "@/lib/i18n";

// หนึ่งรอบนอกห้อง นาทีปัดลง กดดูรูปและแก้เวลากลับได้
export function TripChip({ trip, ended, onClick }: { trip: TripView; ended: boolean; onClick: () => void }) {
  const t = useT();
  const open = trip.backAt === null;
  const text = t(open
    ? `${formatTime(trip.outAt)} ${t(ended ? "ไม่กลับ" : "ยังไม่กลับ")}`
    : trip.brief
      ? `${formatTime(trip.outAt)} กลับภายใน 10 วินาที`
      : `${formatTime(trip.outAt)}–${formatTime(trip.backAt!)} (${Math.floor(trip.seconds / 60)} นาที)`);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t(`รอบนอกห้อง ${text}`)}
      className={`relative min-h-7 rounded-lg px-2 text-[13px] font-normal whitespace-nowrap tabular-nums after:absolute after:-inset-1.5 hover:bg-cp-selected-strong ${
        open && ended ? "bg-cp-danger-bg text-cp-danger" : open ? "bg-cp-warning-bg text-cp-warning" : trip.brief ? "text-cp-muted" : "bg-cp-bg-elevated text-cp-ink"
      }`}
    >
      {text}
    </button>
  );
}
