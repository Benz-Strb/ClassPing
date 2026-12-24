"use client";

import Link from "next/link";
import { roomLabel } from "@/lib/text";
import { addDays, formatTime, WEEKDAYS } from "@/lib/time";
import { hourRange, lanesOf, type WeekItem } from "@/lib/week";
import { TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

const HOUR = 3600_000;
// ตำแหน่งคาบตอนที่ยังโหลดไม่เสร็จ (ซ้าย, กว้าง) เป็น % ของวันจันทร์ถึงศุกร์
const WAITING = [[12, 33], [45, 33], [12, 33], [56, 33], [23, 33]];

// ตารางสอนทั้งสัปดาห์ วันนี้แถวใหญ่กว่า เสาร์อาทิตย์แสดงเมื่อมีคาบ
export function WeekGrid({ items, monday, today, now, selected, loading = false, onSelect }: {
  items: WeekItem[];
  monday: string;
  today: string;
  now: number;
  selected: string | null;
  loading?: boolean;
  onSelect: (sessionId: string) => void;
}) {
  const t = useT();
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index))
    .filter((date, index) => index < 5 || date === today || items.some((item) => item.onDate === date));
  const { from, to } = hourRange(items);
  const left = (iso: string, date: string) => ((Date.parse(iso) - Date.parse(`${date}T00:00:00+07:00`)) / HOUR - from) / (to - from) * 100;
  const step = to - from > 11 ? 3 : 2;
  const ticks = Array.from({ length: to - from }, (_, index) => from + index).filter((hour) => (hour - from) % step === 0);
  const nowAt = left(new Date(now).toISOString(), today);

  return (
    <div className="cp-week">
      <div className="cp-week-hours" aria-hidden="true">
        <span />
        <div>{ticks.map((hour) => <span key={hour} style={{ left: `${((hour - from) / (to - from)) * 100}%` }}>{String(hour).padStart(2, "0")}:00</span>)}</div>
      </div>
      {days.map((date) => {
        const lanes = lanesOf(items.filter((item) => item.onDate === date));
        const rows = Math.max(1, ...lanes.map((entry) => entry.lanes));
        const isToday = date === today;
        return (
          <div key={date} className="cp-day" data-today={isToday} style={{ "--rows": rows } as React.CSSProperties}>
            <h3>{t(WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]).replace(/^(\w{3})\w*day$/, "$1")} <span>{Number(date.slice(8))}</span></h3>
            <div className="cp-track" data-empty={lanes.length === 0}>
              {ticks.map((hour) => <i key={hour} style={{ left: `${((hour - from) / (to - from)) * 100}%` }} />)}
              {isToday && !loading && nowAt > 0 && nowAt < 100 && <b style={{ left: `${nowAt}%` }} aria-hidden="true" />}
              {loading && WAITING[days.indexOf(date)] && (
                <div className="cp-block" style={{ left: `${WAITING[days.indexOf(date)][0]}%`, width: `${WAITING[days.indexOf(date)][1]}%`, top: 0, height: "100%" }}>
                  <strong><TextBone className="w-14" /></strong>
                  <span className="when"><TextBone className="w-28" /></span>
                </div>
              )}
              {lanes.map(({ item, lane }) => {
                const startsAt = Date.parse(item.startsAt);
                const endsAt = Date.parse(item.endsAt);
                const state = item.cancelled ? "cancelled" : now >= endsAt ? "past" : now >= startsAt ? "live" : "next";
                const time = `${formatTime(item.startsAt)}–${formatTime(item.endsAt)}`;
                const start = left(item.startsAt, date);
                const status = { cancelled: t("งดสอน"), past: t("จบแล้ว"), live: t("กำลังเรียน"), next: "" }[state];
                const props = {
                  className: "cp-block",
                  "data-state": state,
                  "data-tip": `${item.courseName}\n${item.kind === "exam" ? `${item.title || t("สอบ")} ` : ""}${time} ${t(roomLabel(item.roomName))}${status ? `\n${status}` : ""}`,
                  style: { left: `${start}%`, width: `calc(${Math.min(100, left(item.endsAt, date)) - start}% - 3px)`, top: `calc(${(lane / rows) * 100}% + ${lane ? 1 : 0}px)`, height: `calc(${100 / rows}% - ${rows > 1 ? 1 : 0}px)` },
                };
                const content = (
                  <>
                    <strong>{item.courseCode}{item.kind === "exam" && t(" สอบ")}</strong>
                    <span className="when">{time}&ensp;{item.roomName}</span>
                    {isToday && status && <span className="state">{t(status)}</span>}
                  </>
                );
                if (isToday && item.sessionId && !item.cancelled) {
                  const sessionId = item.sessionId;
                  return <button key={item.key} type="button" aria-pressed={selected === sessionId} onClick={() => onSelect(sessionId)} {...props}>{content}</button>;
                }
                const href = item.sessionId && item.courseId ? `/courses/${item.courseId}/checkin/${item.sessionId}` : item.courseId ? `/courses/${item.courseId}/schedule` : `/live/${item.sessionId}`;
                return <Link key={item.key} href={href} {...props}>{content}</Link>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
