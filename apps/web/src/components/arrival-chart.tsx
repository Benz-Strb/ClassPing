"use client";

import { useEffect, useRef, useState } from "react";
import { firstNameOf, initialOf } from "@/lib/attendance";
import { formatTime } from "@/lib/time";
import type { SessionAttendance } from "@/lib/types";
import { useT } from "@/lib/i18n";

const MINUTE = 60_000;
const PLOT = 290;
const TRIP_ROWS = 5;

// เวลาที่แต่ละคนเข้าห้อง จุดหนึ่งจุดคือหนึ่งคน ด้านล่างเป็นช่วงที่ออกนอกห้อง
export function ArrivalChart({ data, now, lateAfterMin }: { data: SessionAttendance; now: number; lateAfterMin: number | null }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const start = Date.parse(data.session.startsAt);
  const end = Date.parse(data.session.endsAt);
  const people = data.rows
    .flatMap((row) => (row.firstSeenAt && row.status !== "absent" && row.status !== "leave" ? [{ row, at: Date.parse(row.firstSeenAt) }] : []))
    .sort((a, b) => a.at - b.at);
  const from = Math.min(start - 15 * MINUTE, ...people.map((person) => person.at - 5 * MINUTE));
  const x = (at: number) => ((Math.max(from, Math.min(end, at)) - from) / (end - from)) * width;

  // คนที่เข้าใกล้กันซ้อนขึ้นไปเป็นแท่ง คนเยอะจุดจะเล็กลงเอง
  let size = 20;
  let bins = new Map<number, typeof people>();
  for (; size >= 6; size -= 1) {
    bins = new Map();
    for (const person of people) {
      const bin = Math.min(Math.floor((width - size) / size), Math.floor(x(person.at) / size));
      bins.set(bin, [...(bins.get(bin) ?? []), person]);
    }
    if (Math.max(0, ...[...bins.values()].map((list) => list.length)) * (size + 1) <= PLOT - 60) break;
  }

  const live = now < end;
  const nowX = x(now);
  const lateAt = lateAfterMin === null ? null : start + lateAfterMin * MINUTE;
  // ป้ายเวลาตอนนี้อยู่ชิดเส้นนับสาย ย้ายข้อความไปอีกฝั่ง
  const lateX = lateAt === null ? 0 : x(lateAt);
  const lateFlip = live && nowX > lateX - 70 && nowX < lateX + 130 && lateX > 130;
  const step = end - start > 4 * 60 * MINUTE ? 60 : 30;
  const ticks: number[] = [];
  for (let at = Math.ceil(from / (step * MINUTE)) * step * MINUTE; at < end; at += step * MINUTE) ticks.push(at);

  const limit = data.session.outOfRoomLimitMin * 60;
  const trips = data.rows
    .flatMap((row) => row.outOfRoom.trips.filter((trip) => !trip.brief).map((trip) => ({ row, trip })))
    .sort((a, b) => Number(b.trip.backAt === null) - Number(a.trip.backAt === null) || b.trip.seconds - a.trip.seconds)
    .slice(0, TRIP_ROWS);

  return (
    <div ref={box} className="min-w-0">
      {width > 0 && (
        <>
          <div className="relative overflow-hidden rounded-xl bg-cp-bg-elevated" style={{ height: PLOT }} role="img" aria-label={t(`เข้าห้องแล้ว ${people.length} คน`)}>
            <div className="absolute inset-y-0 left-0 bg-cp-selected" style={{ width: nowX }} />
            {live && <div className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,transparent_0_9px,rgb(29_54_80/.05)_9px_10px)]" style={{ left: nowX }} />}
            {lateAt !== null && lateAt < end && (
              <div className="absolute top-7 bottom-0 border-l border-dashed border-cp-muted" style={{ left: lateX }}>
                <span className={`block text-[13px] ${lateFlip ? "absolute right-0 pr-2" : "pl-2"} whitespace-nowrap text-cp-on-band`}>{t(width < 560 ? "สาย" : `หลัง ${formatTime(new Date(lateAt).toISOString())} นับสาย`)}</span>
              </div>
            )}
            {[...bins].flatMap(([bin, list]) => list.map(({ row, at }, index) => (
              <span
                key={row.studentCode}
                data-tip={t(`${row.fullName ?? row.studentCode}\nเข้า ${formatTime(new Date(at).toISOString())}`)}
                className={`absolute grid place-items-center rounded-full leading-none font-semibold ${row.status === "pending" ? "bg-cp-pending text-cp-surface" : row.status === "late" ? "bg-cp-late text-cp-on-bright" : "bg-cp-raise text-cp-ink"}`}
                style={{ left: bin * size, bottom: 7 + index * (size + 1), width: size - 1, height: size - 1, fontSize: size * 0.6 }}
              >
                {size >= 14 && (row.status === "pending" ? "?" : initialOf(row.fullName))}
              </span>
            )))}
            {live && now > from && (
              <div className="absolute inset-y-0 w-0.5 bg-cp-action" style={{ left: nowX - 1 }}>
                <span className="absolute top-2 left-1 rounded-lg bg-cp-action px-2 py-0.5 font-display text-[13px] font-medium text-cp-on-action" style={nowX > width - 60 ? { left: "auto", right: 4 } : undefined}>
                  {formatTime(new Date(now).toISOString())}
                </span>
              </div>
            )}
          </div>
          <div className="relative h-7 text-[13px] text-cp-muted tabular-nums" aria-hidden="true">
            {ticks.map((at) => (
              <span key={at} className="absolute top-1 -translate-x-1/2" style={{ left: Math.max(18, x(at)) }}>{formatTime(new Date(at).toISOString())}</span>
            ))}
          </div>
          {trips.length > 0 && (
            <ul className="mt-1" aria-label={t("คนที่ออกนอกห้อง")}>
              {trips.map(({ row, trip }) => {
                const left = x(Date.parse(trip.outAt));
                const right = trip.backAt ? x(Date.parse(trip.backAt)) : nowX;
                const minutes = Math.floor(trip.seconds / 60);
                const open = trip.backAt === null;
                const label = `${firstNameOf(row.fullName, row.studentCode)} ${t(open ? (live ? (minutes ? `ออกไป ${minutes} นาที` : "เพิ่งออก") : "ไม่กลับ") : `${minutes} นาที`)}`;
                const flip = right > width - 170;
                return (
                  <li key={trip.id} className="relative h-7 text-sm">
                    <span className={`absolute top-2.5 h-2 rounded-full ${open || trip.seconds > limit ? "bg-cp-late" : "bg-cp-hint"}`} style={{ left, width: Math.max(5, right - left) }} />
                    <span className="absolute top-0.5 whitespace-nowrap" style={flip ? { right: width - left + 8 } : { left: Math.max(right, left + 5) + 8 }}>{label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
