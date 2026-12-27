import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';
import { dbError } from '../common/db-error.js';
import { normalizeCode, type TimetableRow } from './timetable-draft.js';
import type { SavedTimetable } from './saved-timetable.js';

export interface MatchCourse {
  id: string;
  code: string;
  name: string;
  section: string | null;
  teacherName: string;
  schedules: { weekday: number; startTime: string; endTime: string }[];
}
export interface SavedStudent {
  userId: string;
  studentCode: string;
  rows: TimetableRow[];
  ownershipProof: string;
}
interface CandidateRow {
  id: string;
  code: string;
  name: string;
  section: string | null;
  users: { full_name: string | null } | null;
  schedules: { weekday: number; start_time: string; end_time: string }[];
}
// Supabase คืนได้ไม่เกิน 1000 แถวต่อครั้ง
const PAGE = 500;

@Injectable()
export class TimetablesRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async reset(userId: string): Promise<void> {
    const { error } = await this.db.from('saved_timetables').delete().eq('user_id', userId);
    if (error) throw dbError();
  }

  async saved(userId: string): Promise<SavedTimetable | null> {
    const { data, error } = await this.db.from('saved_timetables')
      .select('rows, saved_at, expires_at, identity, ownership_proof').eq('user_id', userId)
      .gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error) throw dbError();
    return data ? { rows: data.rows, savedAt: data.saved_at, expiresAt: data.expires_at, identity: data.identity, ownershipProof: data.ownership_proof } : null;
  }

  async save(userId: string, timetable: SavedTimetable): Promise<SavedTimetable> {
    const { data, error } = await this.db.from('saved_timetables').upsert({
      user_id: userId, rows: timetable.rows,
      saved_at: timetable.savedAt, expires_at: timetable.expiresAt,
      identity: timetable.identity, ownership_proof: timetable.ownershipProof,
    }, { onConflict: 'user_id' }).select('rows, saved_at, expires_at, identity, ownership_proof').single();
    if (error || !data) throw dbError();
    return { rows: data.rows, savedAt: data.saved_at, expiresAt: data.expires_at, identity: data.identity, ownershipProof: data.ownership_proof };
  }

  async clearSchedules(courseIds: string[]) {
    if (!courseIds.length) return [];
    const { data, error } = await this.db.from('schedules').delete()
      .in('course_id', courseIds).select('course_id');
    if (error || !data) throw dbError();
    return data.map(slot => slot.course_id as string);
  }

  async teachingRows(teacherId: string) {
    const { data, error } = await this.db.from('courses')
      .select('code, name, section, schedules(weekday, start_time, end_time, rooms(name))')
      .eq('teacher_id', teacherId).order('code').order('section');
    if (error) throw dbError();
    const courses = data as unknown as {
      code: string; name: string; section: string | null;
      schedules: { weekday: number; start_time: string; end_time: string; rooms: { name: string } | null }[];
    }[];
    return courses.flatMap(course => course.schedules.map(slot => ({
      courseCode: course.code, courseName: course.name, section: course.section ?? '',
      weekday: slot.weekday, startTime: slot.start_time.slice(0, 5), endTime: slot.end_time.slice(0, 5),
      roomName: slot.rooms?.name ?? '',
    })));
  }

  async courseCodes(courseIds: string[]): Promise<string[]> {
    const { data, error } = await this.db.from('courses').select('code').in('id', courseIds);
    if (error) throw dbError();
    return data.map(course => course.code as string);
  }

  // นักศึกษาที่ตารางยังไม่หมดอายุและมีวิชาเหล่านี้ codes ต้องผ่าน normalizeCode แล้ว
  async savedWith(codes: string[]): Promise<SavedStudent[]> {
    const students: SavedStudent[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await this.db.rpc('saved_timetables_with', { p_codes: codes })
        .order('user_id').range(offset, offset + PAGE - 1);
      if (error) throw dbError();
      const rows = data as { user_id: string; student_code: string; rows: TimetableRow[]; ownership_proof: string }[];
      students.push(...rows.map(row => ({
        userId: row.user_id, studentCode: row.student_code, rows: row.rows, ownershipProof: row.ownership_proof,
      })));
      if (rows.length < PAGE) return students;
    }
  }

  async candidates(codes: string[]): Promise<MatchCourse[]> {
    const wanted = new Set(codes.map(normalizeCode));
    const matches: MatchCourse[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await this.db
        .from('courses')
        .select(
          'id, code, name, section, users!teacher_id(full_name), schedules(weekday, start_time, end_time)',
        )
        .order('id')
        .range(offset, offset + PAGE - 1);
      if (error) throw dbError();
      const rows = data as unknown as CandidateRow[];
      for (const row of rows) {
        if (!wanted.has(normalizeCode(row.code))) continue;
        matches.push({
          id: row.id,
          code: row.code,
          name: row.name,
          section: row.section,
          teacherName: row.users?.full_name ?? '',
          schedules: (row.schedules ?? []).map((slot) => ({
            weekday: slot.weekday,
            startTime: slot.start_time.slice(0, 5),
            endTime: slot.end_time.slice(0, 5),
          })),
        });
      }
      if (rows.length < PAGE) return matches;
    }
  }
}
