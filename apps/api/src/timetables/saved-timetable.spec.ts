import { saveTimetableSchema, timetableExpiry } from './saved-timetable.js';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TimetablesRepo } from './timetables.repo.js';

describe('saved timetable retention', () => {
  it.each([
    ['2026-11-12T07:00:00.000Z', '2027-04-12T07:00:00.000Z'],
    ['2026-09-30T07:00:00.000Z', '2027-02-28T07:00:00.000Z'],
    ['2023-09-30T07:00:00.000Z', '2024-02-29T07:00:00.000Z'],
  ])('retains five calendar months from %s', (start, end) => {
    expect(timetableExpiry(new Date(start))).toBe(end);
  });
  function database() {
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(), maybeSingle: vi.fn(),
      upsert: vi.fn().mockReturnThis(), single: vi.fn(),
    };
    const db = { from: vi.fn().mockReturnValue(query) };
    return { query, db, repo: new TimetablesRepo(db as unknown as SupabaseClient) };
  }

  it('filters saved timetables by owner and expiry', async () => {
    const { query, db, repo } = database();
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await repo.saved('current-user')).toBeNull();
    expect(db.from).toHaveBeenCalledWith('saved_timetables');
    expect(query.eq).toHaveBeenCalledWith('user_id', 'current-user');
    expect(query.gt).toHaveBeenCalledWith('expires_at', expect.any(String));
  });

  it('updates the same user record and returns persisted server values', async () => {
    const { query, repo } = database();
    const saved = { identity: { studentId: '650001', fullName: 'สมชาย ใจดี' }, ownershipProof: 'proof', rows: [], savedAt: '2026-11-10T07:00:00Z', expiresAt: '2027-04-10T07:00:00.000Z' };
    query.single.mockResolvedValue({ data: { identity: saved.identity, ownership_proof: saved.ownershipProof, rows: [], saved_at: saved.savedAt, expires_at: saved.expiresAt }, error: null });
    expect(await repo.save('current-user', saved)).toEqual(saved);
    expect(query.upsert).toHaveBeenCalledWith({ identity: saved.identity, ownership_proof: saved.ownershipProof, user_id: 'current-user', rows: [], saved_at: saved.savedAt, expires_at: saved.expiresAt }, { onConflict: 'user_id' });
  });
});

describe('ตารางที่ตรวจแล้วก่อนบันทึก', () => {
  const row = { courseCode: 'CE360', courseName: 'ฐานข้อมูล', section: '1', teacherName: 'อ.ทดสอบ', roomName: '101', weekday: 1, startTime: '09:00', endTime: '12:00' };
  const problem = (patch: object) => saveTimetableSchema.safeParse({ rows: [{ ...row, ...patch }], ownershipProof: 'x' }).error?.issues[0].message ?? null;
  it('ช่องที่ว่างบอกว่าช่องไหน', () => {
    expect(problem({})).toBeNull();
    expect([{ courseCode: ' ' }, { courseName: '' }, { section: '' }, { teacherName: '' }, { roomName: '' }].map(problem))
      .toEqual(['กรุณาตรวจรหัสวิชา', 'กรุณาตรวจชื่อวิชา', 'กรุณาตรวจกลุ่มเรียน', 'กรุณาตรวจอาจารย์ผู้สอน', 'กรุณาตรวจห้องเรียน หรือระบุออนไลน์']);
  });
  it('เวลาต้องเป็นเวลาจริง และเลิกหลังเริ่ม', () => {
    expect([{ startTime: '24:00' }, { startTime: '9:00' }, { endTime: '12:60' }, { endTime: '09:00' }, { weekday: 7 }, { weekday: null }].map((patch) => problem(patch) !== null)).toEqual(Array(6).fill(true));
    expect([{ startTime: '00:00' }, { endTime: '23:59' }, { startTime: '11:59' }, { weekday: 0 }, { weekday: 6 }].map(problem)).toEqual(Array(5).fill(null));
  });
  it('บันทึกได้ครั้งละ 100 แถว', () => {
    const many = (count: number) => saveTimetableSchema.safeParse({ rows: Array(count).fill(row), ownershipProof: 'x' }).success;
    expect([many(0), many(1), many(100), many(101)]).toEqual([false, true, true, false]);
  });
});
