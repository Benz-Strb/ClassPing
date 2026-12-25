import { addDays, bangkokTimeToIso } from './time.ts';
import type { Course, Override, Schedule, SessionView } from './types.ts';

export interface WeekItem {
  key: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  section: string | null;
  // null = คาบในตารางที่ระบบยังไม่ได้เปิดให้
  sessionId: string | null;
  kind: 'class' | 'exam';
  title: string | null;
  onDate: string;
  startsAt: string;
  endsAt: string;
  roomName: string;
  cancelled: boolean;
}

export interface CourseWeek {
  course: Course;
  sessions: SessionView[];
  schedules: Schedule[];
  overrides: Override[];
}

// คาบของสัปดาห์นี้ ระบบเปิดคาบล่วงหน้าแค่ 7 วัน วันที่ไกลกว่านั้นเติมจากตารางประจำ
export function buildWeek(weeks: CourseWeek[], monday: string, today: string, roomNames: Record<string, string> = {}): WeekItem[] {
  const items: WeekItem[] = [];
  for (const { course, sessions, schedules, overrides } of weeks) {
    const base = { courseId: course.id, courseCode: course.code, courseName: course.name, section: course.section };
    for (const session of sessions) {
      items.push({
        ...base, key: session.id, sessionId: session.id, kind: session.kind, title: session.title, onDate: session.onDate,
        startsAt: session.startsAt, endsAt: session.endsAt, roomName: session.roomName, cancelled: session.cancelled,
      });
    }
    for (let index = 0; index < 7; index += 1) {
      const date = addDays(monday, index);
      if (date <= today) continue;
      for (const schedule of schedules.filter((item) => item.weekday === new Date(`${date}T00:00:00Z`).getUTCDay())) {
        if (sessions.some((session) => session.scheduleId === schedule.id && session.onDate === date)) continue;
        const change = overrides.find((item) => item.scheduleId === schedule.id && item.onDate === date);
        const start = (change?.startTime ?? schedule.startTime).slice(0, 5);
        const end = (change?.endTime ?? schedule.endTime).slice(0, 5);
        // คาบสอบของวิชานี้แทนคาบเรียนที่เวลาทับกัน
        const startsAt = bangkokTimeToIso(date, start, '', date);
        const endsAt = bangkokTimeToIso(date, end, '', date);
        if (sessions.some((session) => session.kind === 'exam' && !session.cancelled
          && Date.parse(session.startsAt) < Date.parse(endsAt) && Date.parse(startsAt) < Date.parse(session.endsAt))) continue;
        items.push({
          ...base, key: `${schedule.id}-${date}`, sessionId: null, kind: 'class', title: null, onDate: date,
          startsAt, endsAt,
          roomName: change?.roomId ? (roomNames[change.roomId] ?? schedule.roomName) : schedule.roomName,
          cancelled: change?.cancelled ?? false,
        });
      }
    }
  }
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

// คาบที่เวลาทับกันแบ่งชั้นกัน ไม่ให้บังกัน
export function lanesOf(items: WeekItem[]): { item: WeekItem; lane: number; lanes: number }[] {
  const placed: { item: WeekItem; lane: number }[] = [];
  for (const item of items) {
    const used = placed.filter((other) => other.item.startsAt < item.endsAt && item.startsAt < other.item.endsAt).map((other) => other.lane);
    let lane = 0;
    while (used.includes(lane)) lane += 1;
    placed.push({ item, lane });
  }
  const lanes = Math.max(1, ...placed.map((entry) => entry.lane + 1));
  return placed.map((entry) => ({ ...entry, lanes: placed.some((other) => other !== entry && other.item.startsAt < entry.item.endsAt && entry.item.startsAt < other.item.endsAt) ? lanes : 1 }));
}

// ช่วงเวลาที่แสดง ปกติ 08:00–17:00 มีคาบเช้ากว่าหรือค่ำกว่านั้นก็ขยายให้
export function hourRange(items: WeekItem[]): { from: number; to: number } {
  const hour = (iso: string) => {
    const at = new Date(new Date(iso).getTime() + 7 * 3600_000);
    return at.getUTCHours() + at.getUTCMinutes() / 60;
  };
  const ends = items.map((item) => hour(item.endsAt) || 24);
  return {
    from: Math.floor(Math.min(8, ...items.map((item) => hour(item.startsAt)))),
    to: Math.ceil(Math.max(17, ...ends)),
  };
}
