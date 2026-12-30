import type { AttendanceStatus } from '../src/attendance/decide.js';
import type { ExportSource } from '../src/reports/export-tables.js';
import { countMissed } from '../src/reports/missed.js';
import type { StudentSessionStatus } from '../src/reports/reports.types.js';

type Mark = AttendanceStatus | 'unrecorded';
const NONE = { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 };

// ข้อมูลสมมติสำหรับเทสต์ แต่ละแถวคือหนึ่งคน แต่ละช่องคือหนึ่งคาบ
export function sampleSource(marks: Mark[][], { count = marks[0]?.length ?? 0, maxMissed = null as number | null } = {}): ExportSource {
  const sessions = Array.from({ length: count }, (_, index) => {
    const onDate = new Date(Date.UTC(2026, 8, 1 + index * 7)).toISOString().slice(0, 10);
    return {
      sessionId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      onDate,
      startsAt: `${onDate}T02:00:00Z`,
      endsAt: `${onDate}T05:00:00Z`,
      kind: index === 1 ? ('exam' as const) : ('class' as const),
      title: index === 1 ? 'สอบกลางภาค' : null,
      roomName: index % 2 ? 'ห้อง 2, อาคาร 5' : 'ห้อง 1',
      recorded: true,
      counts: { ...NONE },
    };
  });
  return {
    report: {
      course: { id: 'course-1', code: 'CS101', name: 'วิชาทดสอบ', section: '001' },
      filter: { kind: 'all' },
      summary: { totalSessions: count, totalStudents: marks.length, counts: { ...NONE }, attendanceRate: 0 },
      sessions,
      students: marks.map((row, index) => ({
        studentCode: String(66000001 + index),
        fullName: `นักศึกษา ${String.fromCharCode(3585 + (index % 40))}`,
        userId: `user-${index}`,
        counts: { ...NONE },
        totalSessions: count,
        attendanceRate: 0,
        outOfRoomSeconds: 0,
        missed: maxMissed === null ? null : { count: countMissed(sessions.map((session, at) => ({ ...session, status: row[at] })), new Set(sessions.map((session) => session.sessionId)), new Date('2030-01-01')), max: maxMissed },
        sessions: sessions.map((session, at): StudentSessionStatus => ({
          ...session,
          status: row[at],
          firstSeenAt: row[at] === 'late' ? `${session.onDate}T02:20:30Z` : row[at] === 'present' ? `${session.onDate}T02:03:00Z` : null,
          outOfRoomSeconds: 0,
        })),
      })),
    },
    rules: { lateAfterMin: 15, absentAfterMin: 60, outOfRoomLimitMin: 15, maxMissed },
    edited: new Set(),
    leaveReasons: new Map(),
  };
}
