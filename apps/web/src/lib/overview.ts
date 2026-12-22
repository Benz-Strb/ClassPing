import { rateOf, sumCounts, weeklySummary, type AttendanceCounts, type ReportData, type SessionSummary, type WeekSummary } from './reports.ts';
import type { Course, Schedule } from './types.ts';

export interface CourseSummary {
  course: Course;
  sessions: number;
  counts: AttendanceCounts;
}

export interface Overview {
  sessions: number;
  counts: AttendanceCounts;
  weeks: WeekSummary[];
  courses: CourseSummary[];
}

// รวมรายงานของทุกวิชา since = นับตั้งแต่วันจันทร์นั้น, courseId ว่าง = ทุกวิชา
export function buildOverview(courses: Course[], reports: Record<string, ReportData | null>, courseId: string, since: string | null): Overview {
  const list = courses
    .filter((course) => !courseId || course.id === courseId)
    .map((course) => ({ course, sessions: (reports[course.id]?.sessions ?? []).filter((session) => !since || session.onDate >= since) }));
  const all: SessionSummary[] = list.flatMap((item) => item.sessions);
  const missed = (counts: AttendanceCounts) => (counts.absent + counts.late) / (counts.total - counts.pending);
  return {
    sessions: all.length,
    counts: sumCounts(all.map((session) => session.counts)),
    weeks: weeklySummary(all),
    courses: list
      .map(({ course, sessions }) => ({ course, sessions: sessions.length, counts: sumCounts(sessions.map((session) => session.counts)) }))
      .filter((item) => rateOf(item.counts) !== null)
      .sort((a, b) => missed(b.counts) - missed(a.counts)),
  };
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// ชั่วโมงต่อสัปดาห์ของแต่ละห้องตามตารางประจำ มากขึ้นก่อน
export function roomHours(schedules: Schedule[]): { roomId: string; roomName: string; hours: number }[] {
  const rooms = new Map<string, { roomId: string; roomName: string; hours: number }>();
  for (const slot of schedules) {
    const room = rooms.get(slot.roomId) ?? { roomId: slot.roomId, roomName: slot.roomName, hours: 0 };
    room.hours += (minutes(slot.endTime) - minutes(slot.startTime)) / 60;
    rooms.set(slot.roomId, room);
  }
  return [...rooms.values()].sort((a, b) => b.hours - a.hours || a.roomName.localeCompare(b.roomName, 'th'));
}

// ช่องที่ขึ้นต้นด้วย = + - @ เปิดใน Excel แล้วกลายเป็นสูตร
export function toCsv(rows: (string | number)[][]): string {
  const cell = (value: string | number) => {
    if (typeof value === 'number') return String(value);
    return `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
  };
  return `\ufeff${rows.map((row) => row.map(cell).join(',')).join('\r\n')}`;
}
