import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { chunk } from '../common/chunk.js';
import { dbError } from '../common/db-error.js';
import { isComplete } from '../enrollment/pose-check.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';

export interface StudentAccount {
  studentCode: string;
  userId: string;
  fullName: string | null;
  // ยืนยันตัวตนด้วยบัตรแล้ว ยังไม่ยืนยันไม่นับว่าลงทะเบียนใบหน้า
  identityVerified: boolean;
}

export interface RosterRepo {
  listCodes(courseId: string): Promise<string[]>;
  // เวลาที่เพิ่มเข้ารายชื่อ key = รหัสนักศึกษา
  addedDates(courseId: string): Promise<Map<string, Date>>;
  addCodes(courseId: string, codes: string[]): Promise<void>;
  // เอาออกแล้วจำไว้ด้วย ระบบจะไม่ดึงคนนี้กลับเข้าวิชาเอง
  removeCode(courseId: string, code: string): Promise<boolean>;
  removedCodes(courseId: string): Promise<string[]>;
  courseIdsOf(code: string): Promise<string[]>;
  removedCourseIds(code: string): Promise<string[]>;
  accountsByCodes(codes: string[]): Promise<StudentAccount[]>;
  faceEnrolledUserIds(userIds: string[]): Promise<string[]>;
  // URL ชั่วคราวของรูปหน้าตรง (ท่าที่เทียบกับบัตรแล้ว) key = userId
  frontImageUrls(userIds: string[], seconds: number): Promise<Map<string, string>>;
}

export const ROSTER_REPO = Symbol('ROSTER_REPO');

// Supabase คืนได้ไม่เกิน 1000 แถวต่อครั้ง และ URL ยาวเกินไม่ได้ เลยส่ง id ทีละก้อน
const BATCH = 50;

@Injectable()
export class SupabaseRosterRepo implements RosterRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async listCodes(courseId: string): Promise<string[]> {
    const { data, error } = await this.db
      .from('enrollments')
      .select('student_code')
      .eq('course_id', courseId)
      .order('student_code');
    if (error) throw dbError();
    return (data as { student_code: string }[]).map((r) => r.student_code);
  }

  async addedDates(courseId: string): Promise<Map<string, Date>> {
    const { data, error } = await this.db
      .from('enrollments')
      .select('student_code, added_at')
      .eq('course_id', courseId);
    if (error) throw dbError();
    return new Map(
      (data as { student_code: string; added_at: string }[]).map((r) => [
        r.student_code,
        new Date(r.added_at),
      ]),
    );
  }

  async addCodes(courseId: string, codes: string[]): Promise<void> {
    if (!codes.length) return;
    const { error } = await this.db.from('enrollments').upsert(
      codes.map((code) => ({ course_id: courseId, student_code: code })),
      { onConflict: 'course_id,student_code', ignoreDuplicates: true },
    );
    if (error) throw dbError();
  }

  async removeCode(courseId: string, code: string): Promise<boolean> {
    const { data, error } = await this.db.rpc('remove_enrollment', {
      p_course_id: courseId,
      p_student_code: code,
    });
    if (error) throw dbError();
    return data === true;
  }

  async removedCodes(courseId: string): Promise<string[]> {
    const { data, error } = await this.db
      .from('enrollment_removals')
      .select('student_code')
      .eq('course_id', courseId);
    if (error) throw dbError();
    return data.map((r) => r.student_code as string);
  }

  courseIdsOf(code: string): Promise<string[]> {
    return this.courseIds('enrollments', code);
  }

  removedCourseIds(code: string): Promise<string[]> {
    return this.courseIds('enrollment_removals', code);
  }

  private async courseIds(table: string, code: string): Promise<string[]> {
    const { data, error } = await this.db.from(table).select('course_id').eq('student_code', code);
    if (error) throw dbError();
    return data.map((r) => r.course_id as string);
  }

  async accountsByCodes(codes: string[]): Promise<StudentAccount[]> {
    const accounts: StudentAccount[] = [];
    for (const batch of chunk(codes, BATCH)) {
      const { data, error } = await this.db
        .from('users')
        .select('id, full_name, student_id, identity_verified_at')
        .in('student_id', batch);
      if (error) throw dbError();
      const rows = data as {
        id: string;
        full_name: string | null;
        student_id: string;
        identity_verified_at: string | null;
      }[];
      for (const r of rows) {
        accounts.push({
          studentCode: r.student_id,
          userId: r.id,
          fullName: r.full_name,
          identityVerified: r.identity_verified_at !== null,
        });
      }
    }
    return accounts;
  }

  // ลงทะเบียนครบทุกท่าแล้วเท่านั้น คนละไม่เกิน 5 แถว ก้อนละ 50 คนจึงไม่เกิน 1000 แถว
  async faceEnrolledUserIds(userIds: string[]): Promise<string[]> {
    const poses = new Map<string, string[]>();
    for (const batch of chunk(userIds, BATCH)) {
      const { data, error } = await this.db
        .from('face_profiles')
        .select('user_id, pose')
        .in('user_id', batch);
      if (error) throw dbError();
      for (const r of data as { user_id: string; pose: string }[]) {
        poses.set(r.user_id, [...(poses.get(r.user_id) ?? []), r.pose]);
      }
    }
    return [...poses].filter(([, list]) => isComplete(list)).map(([id]) => id);
  }

  async frontImageUrls(userIds: string[], seconds: number): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    for (const batch of chunk(userIds, BATCH)) {
      const { data, error } = await this.db
        .from('face_profiles')
        .select('user_id, image_path')
        .eq('pose', 'front')
        .in('user_id', batch);
      if (error) throw dbError();
      const rows = data as { user_id: string; image_path: string }[];
      if (!rows.length) continue;
      const signed = await this.db.storage.from('faces').createSignedUrls(
        rows.map((r) => r.image_path),
        seconds,
      );
      if (signed.error) throw dbError();
      const byPath = new Map(rows.map((r) => [r.image_path, r.user_id]));
      for (const item of signed.data) {
        const userId = item.path && byPath.get(item.path);
        if (userId && item.signedUrl) urls.set(userId, item.signedUrl);
      }
    }
    return urls;
  }
}
