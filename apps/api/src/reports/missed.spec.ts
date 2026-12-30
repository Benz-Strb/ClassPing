import { describe, expect, it } from 'vitest';
import { countMissed } from './missed.js';

const now = new Date('2026-12-10T05:00:00Z');
const at = (onDate: string, status: string, kind = 'class') =>
  ({ sessionId: onDate, onDate, startsAt: `${onDate}T02:00:00Z`, status, kind }) as Parameters<typeof countMissed>[0][number];
// คาบที่ระบุใน quiet กล้องไม่ได้ทำงาน
const count = (sessions: Parameters<typeof countMissed>[0], when: Date, before?: string, quiet: string[] = []) =>
  countMissed(sessions, new Set(sessions.map((session) => session.sessionId).filter((id) => !quiet.includes(id))), when, before);

describe('countMissed', () => {
  it('นับขาดกับลาเท่ากัน ไม่นับมา สาย รอตรวจ และคาบที่ไม่มีข้อมูล', () => {
    const sessions = ['present', 'late', 'absent', 'leave', 'pending', 'unrecorded', 'absent'].map((status, index) =>
      at(`2026-11-0${index + 1}`, status),
    );
    expect(count(sessions, now)).toBe(3);
  });

  it('คาบที่กล้องไม่ได้ทำงานไม่นับทั้งขาดและลา', () => {
    const sessions = [at('2026-11-01', 'leave'), at('2026-11-02', 'absent'), at('2026-11-03', 'leave')];
    expect(count(sessions, now, undefined, ['2026-11-01'])).toBe(2);
    expect(count(sessions, now, undefined, ['2026-11-01', '2026-11-02', '2026-11-03'])).toBe(0);
  });

  it('ไม่นับคาบสอบ', () => {
    expect(count([at('2026-11-01', 'absent', 'exam'), at('2026-11-02', 'leave', 'exam'), at('2026-11-03', 'absent')], now)).toBe(1);
  });

  it('คาบล่วงหน้าที่อนุมัติลาแล้วยังไม่นับจนกว่าคาบจะเริ่ม', () => {
    const next = at('2026-12-17', 'leave');
    expect(count([next], now)).toBe(0);
    expect(count([next], new Date(next.startsAt))).toBe(1);
  });

  it('นับถึงก่อนวันสอบ คาบวันสอบและหลังจากนั้นไม่นับ', () => {
    const sessions = [at('2026-11-01', 'absent'), at('2026-11-08', 'leave'), at('2026-11-15', 'absent')];
    expect(count(sessions, now, '2026-11-08')).toBe(1);
    expect(count(sessions, now, '2026-11-09')).toBe(2);
  });
});
