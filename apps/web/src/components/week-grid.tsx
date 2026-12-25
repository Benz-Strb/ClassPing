"use client";

import Link from "next/link";
import type { CSSProperties, SyntheticEvent } from "react";
import { tintAt } from "@/lib/course-tint";
import { roomLabel } from "@/lib/text";
import { addDays, formatTime, WEEKDAYS } from "@/lib/time";
import { hourRange, lanesOf, type WeekItem } from "@/lib/week";
import { TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

const HOUR = 3600_000;
// ตำแหน่งคาบตอนที่ยังโหลดไม่เสร็จ (เริ่ม, จบ) ของวันจันทร์ถึงศุกร์
const WAITING = [[9, 12], [13, 16], [9, 12], [13, 16], [10, 12]];
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

// ตารางสอนสัปดาห์นี้ หน้าตาเดียวกับภาพตารางเรียนรายสัปดาห์ จอแคบเรียงเป็นรายการของแต่ละวัน
export function WeekGrid({ items, monday, today, now, loading = false }: {
  items: WeekItem[];
  monday: string;
  today: string;
  now: number;
  loading?: boolean;
}) {
  const t = useT();
  const { from, to } = hourRange(items);
  const left = (hour: number) => ((hour - from) / (to - from)) * 100;
  const hourOf = (at: number, date: string) => (at - Date.parse(`${date}T00:00:00+07:00`)) / HOUR;
  // สีเรียงตามเวลาเริ่มของทั้งสัปดาห์
  const order = [...items].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map((item) => item.key);
  const nowAt = left(hourOf(now, today));

  return (
    <div className="cp-week" style={{ "--hours": to - from } as CSSProperties}>
      <div className="cp-week-hours" aria-hidden="true">
        {Array.from({ length: to - from }, (_, index) => from + index).map((hour) => (
          <div key={hour}><p>{clock(hour)}<span> – {clock(hour + 1)}</span></p></div>
        ))}
      </div>
      {Array.from({ length: 7 }, (_, index) => addDays(monday, index)).map((date, index) => {
        const lanes = lanesOf(items.filter((item) => item.onDate === date), (item) => [Date.parse(item.startsAt), Date.parse(item.endsAt)]);
        const rows = Math.max(1, ...lanes.map((entry) => entry.lanes));
        const waiting = loading ? WAITING[index] : undefined;
        return (
          <div key={date} className="cp-day" data-today={date === today} data-empty={!lanes.length && !waiting} style={{ "--rows": rows } as CSSProperties}>
            <h3>{t(WEEKDAYS[(index + 1) % 7]).replace(/^(\w{3})\w*day$/, "$1")}</h3>
            <div className="cp-track">
              {date === today && !loading && nowAt > 0 && nowAt < 100 && <i style={{ left: `${nowAt}%` }} aria-hidden="true" />}
              {waiting && (
                <div className="cp-block" style={{ left: `${left(waiting[0])}%`, width: `${left(waiting[1]) - left(waiting[0])}%`, top: 0, height: "100%" }}>
                  {["w-32", "w-24"].map((width) => <span key={width}><TextBone className={width} /></span>)}
                </div>
              )}
              {lanes.map(({ item, lane }) => {
                const start = left(hourOf(Date.parse(item.startsAt), date));
                const end = Math.min(100, left(hourOf(Date.parse(item.endsAt), date)));
                return <Block key={item.key} item={item} now={now} style={{
                  "--tint": tintAt(order.indexOf(item.key)),
                  left: `calc(${start}% + 3px)`,
                  width: `calc(${end - start}% - 5px)`,
                  top: `calc(${(lane / rows) * 100}% + ${lane * 2}px)`,
                  height: `calc(${100 / rows}% - ${rows > 1 ? 2 : 0}px)`,
                } as CSSProperties} />;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ชี้แล้วบอกเฉพาะส่วนที่ช่องแคบจนแสดงไม่ครบ อ่านครบอยู่แล้วไม่ต้องขึ้น
function showCut({ currentTarget }: SyntheticEvent<HTMLElement>) {
  const cut = [...currentTarget.querySelectorAll<HTMLElement>("strong, .name, .time, .room")].filter((part) =>
    !part.offsetWidth || part.scrollWidth > part.clientWidth || part.querySelector("span")?.offsetWidth === 0);
  currentTarget.dataset.tip = cut.map((part) => part.dataset.full ?? part.textContent).join("\n");
}

function Block({ item, now, style }: { item: WeekItem; now: number; style: CSSProperties }) {
  const t = useT();
  const { sessionId, courseId } = item;
  const state = item.cancelled ? "cancelled" : now >= Date.parse(item.endsAt) ? "past" : now >= Date.parse(item.startsAt) ? "live" : "next";
  const exam = item.kind === "exam";
  const [start, end] = [formatTime(item.startsAt), formatTime(item.endsAt)];
  const badge = state === "cancelled" ? t("งดสอน") : exam ? t("สอบ") : "";
  const props = {
    className: "cp-block",
    "data-state": state,
    onPointerEnter: showCut,
    onFocus: showCut,
    style,
  };
  const content = (
    <>
      <span><strong>{item.courseCode}</strong>{badge && <em>{badge}</em>}<span className="name">{item.courseName}</span></span>
      <span><span className="time" data-full={`${start}–${end}`}>{start}<span>–{end}</span></span><span className="room">{t(roomLabel(item.roomName))}</span></span>
      {state === "live" && <span className="sr-only">{t("กำลังเรียน")}</span>}
    </>
  );
  // กดแล้วเข้ารายวิชา มีคาบแล้วเปิดที่คาบนั้น คาบสอบของวิชาอื่นที่ไปคุมเปิดได้แค่กล้อง
  const href = sessionId && courseId ? `/courses/${courseId}/checkin/${sessionId}` : courseId ? `/courses/${courseId}/schedule` : `/live/${sessionId}`;
  return <Link href={href} {...props}>{content}</Link>;
}
