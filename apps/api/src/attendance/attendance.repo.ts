import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { chunk } from '../common/chunk.js';
import { dbError } from '../common/db-error.js';
import { DEFAULT_RULES } from '../courses/courses.service.js';
import type { Rules } from '../courses/courses.repo.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';
import { rulesFor, type AttendanceStatus } from './decide.js';

export interface SessionContext {
  courseId: string;
  startsAt: Date;
  endsAt: Date;
  rules: Rules;
}

export interface FaceEmbedding {
  userId: string;
  pose: string;
  embedding: number[];
}

export interface AttendanceRow {
  status: AttendanceStatus;
  // มีค่าเมื่ออาจารย์แก้เอง
  updatedBy: string | null;
  imagePath: string | null;
  // spoof = สงสัยว่าเป็นรูปหรือจอ · null = รอตรวจแบบเดิม
  reviewReason: 'spoof' | null;
  firstSeenAt: Date | null;
}

export interface CameraRecord {
  sessionId: string;
  userId: string;
  status: AttendanceStatus;
  firstSeenAt: Date;
  confidence: number;
  imagePath: string | null;
  reviewReason: 'spoof' | null;
}

export interface AttendanceRepo {
  sessionContext(sessionId: string): Promise<SessionContext | null>;
  faceEmbeddings(userIds: string[], model: string): Promise<FaceEmbedding[]>;
  // แถวเช็กชื่อของคนที่ระบุ ถามครั้งเดียวต่อเฟรม คนที่ยังไม่มีแถวไม่อยู่ใน Map
  findMany(sessionId: string, userIds: string[]): Promise<Map<string, AttendanceRow>>;
  // ผลจากกล้อง (updated_by ว่าง) เขียนได้เฉพาะตอนที่ยังไม่มีแถว คืน false ถ้ามีแถวอยู่แล้ว
  insertIfAbsent(record: CameraRecord): Promise<boolean>;
  // แทนแถวรอตรวจที่กล้องเขียนไว้ คืน false ถ้าอาจารย์แก้ไปแล้วหรือแถวหายไป
  replacePending(record: CameraRecord): Promise<boolean>;
  insertUnknown(sessionId: string, imagePath: string, seenAt: Date): Promise<void>;
  // หน้าที่ไม่รู้จักที่เก่ากว่า before ทีละไม่เกิน 1000 แถว
  unknownBefore(before: Date): Promise<{ id: string; imagePath: string }[]>;
  deleteUnknown(ids: string[]): Promise<void>;
  uploadCapture(path: string, bytes: Buffer): Promise<void>;
  removeCaptures(paths: string[]): Promise<void>;
}

export const ATTENDANCE_REPO = Symbol('ATTENDANCE_REPO');

const BUCKET = 'captures';
const BATCH = 50;

const cameraRow = (record: CameraRecord) => ({
  session_id: record.sessionId,
  student_id: record.userId,
  status: record.status,
  first_seen_at: record.firstSeenAt.toISOString(),
  confidence: record.confidence,
  image_path: record.imagePath,
  review_reason: record.reviewReason,
  updated_by: null,
  updated_at: new Date().toISOString(),
});

@Injectable()
export class SupabaseAttendanceRepo implements AttendanceRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async sessionContext(sessionId: string): Promise<SessionContext | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select(
        'course_id, starts_at, ends_at, kind, late_after_min, absent_after_min, out_of_room_limit_min',
      )
      .eq('id', sessionId)
      .is('cancelled_at', null)
      .maybeSingle();
    if (error) throw dbError();
    if (!data) return null;
    const session = data as {
      course_id: string;
      starts_at: string;
      ends_at: string;
      kind: 'class' | 'exam';
      late_after_min: number | null;
      absent_after_min: number | null;
      out_of_room_limit_min: number | null;
    };

    const { data: rules, error: rulesError } = await this.db
      .from('attendance_rules')
      .select('late_after_min, absent_after_min, out_of_room_limit_min')
      .eq('course_id', session.course_id)
      .maybeSingle();
    if (rulesError) throw dbError();
    const r = rules as {
      late_after_min: number;
      absent_after_min: number | null;
      out_of_room_limit_min: number;
    } | null;

    return {
      courseId: session.course_id,
      startsAt: new Date(session.starts_at),
      endsAt: new Date(session.ends_at),
      rules: rulesFor(
        {
          kind: session.kind,
          lateAfterMin: session.late_after_min,
          absentAfterMin: session.absent_after_min,
          outOfRoomLimitMin: session.out_of_room_limit_min,
        },
        r
          ? {
              lateAfterMin: r.late_after_min,
              absentAfterMin: r.absent_after_min,
              outOfRoomLimitMin: r.out_of_room_limit_min,
            }
          : DEFAULT_RULES,
      ),
    };
  }

  // คนละไม่เกิน 5 แถว ก้อนละ 50 คนจึงไม่เกิน 1000 แถวที่ Supabase คืนได้
  async faceEmbeddings(userIds: string[], model: string): Promise<FaceEmbedding[]> {
    const rows: FaceEmbedding[] = [];
    for (const batch of chunk(userIds, BATCH)) {
      const { data, error } = await this.db
        .from('face_profiles')
        .select('user_id, pose, embedding')
        .in('user_id', batch)
        .eq('model', model);
      if (error) throw dbError();
      for (const r of data as { user_id: string; pose: string; embedding: string | number[] }[]) {
        rows.push({
          userId: r.user_id,
          pose: r.pose,
          // pgvector ส่งกลับมาเป็นข้อความ "[0.1,0.2,...]"
          embedding:
            typeof r.embedding === 'string' ? (JSON.parse(r.embedding) as number[]) : r.embedding,
        });
      }
    }
    return rows;
  }

  async findMany(sessionId: string, userIds: string[]): Promise<Map<string, AttendanceRow>> {
    const rows = new Map<string, AttendanceRow>();
    for (const batch of chunk(userIds, BATCH)) {
      const { data, error } = await this.db
        .from('attendance')
        .select('student_id, status, updated_by, image_path, review_reason, first_seen_at')
        .eq('session_id', sessionId)
        .in('student_id', batch);
      if (error) throw dbError();
      for (const row of data as {
        student_id: string;
        status: AttendanceStatus;
        updated_by: string | null;
        image_path: string | null;
        review_reason: 'spoof' | null;
        first_seen_at: string | null;
      }[]) {
        rows.set(row.student_id, {
          status: row.status,
          updatedBy: row.updated_by,
          imagePath: row.image_path,
          reviewReason: row.review_reason,
          firstSeenAt: row.first_seen_at ? new Date(row.first_seen_at) : null,
        });
      }
    }
    return rows;
  }

  async insertIfAbsent(record: CameraRecord): Promise<boolean> {
    const { data, error } = await this.db
      .from('attendance')
      .upsert(cameraRow(record), { onConflict: 'session_id,student_id', ignoreDuplicates: true })
      .select('student_id');
    if (error) throw dbError();
    return data.length > 0;
  }

  // เงื่อนไขอยู่ในคำสั่งเดียวกับการเขียน อาจารย์กดแก้ระหว่างนั้นก็ไม่ถูกทับ
  async replacePending(record: CameraRecord): Promise<boolean> {
    const { data, error } = await this.db
      .from('attendance')
      .update(cameraRow(record))
      .eq('session_id', record.sessionId)
      .eq('student_id', record.userId)
      .eq('status', 'pending')
      .is('updated_by', null)
      .select('student_id');
    if (error) throw dbError();
    return data.length > 0;
  }

  async insertUnknown(sessionId: string, imagePath: string, seenAt: Date): Promise<void> {
    const { error } = await this.db
      .from('unknown_faces')
      .insert({ session_id: sessionId, image_path: imagePath, seen_at: seenAt.toISOString() });
    if (error) throw dbError();
  }

  async unknownBefore(before: Date): Promise<{ id: string; imagePath: string }[]> {
    const { data, error } = await this.db
      .from('unknown_faces')
      .select('id, image_path')
      .lt('seen_at', before.toISOString())
      .limit(1000);
    if (error) throw dbError();
    return (data as { id: string; image_path: string }[]).map((r) => ({
      id: r.id,
      imagePath: r.image_path,
    }));
  }

  async deleteUnknown(ids: string[]): Promise<void> {
    for (const batch of chunk(ids, BATCH)) {
      const { error } = await this.db.from('unknown_faces').delete().in('id', batch);
      if (error) throw dbError();
    }
  }

  async uploadCapture(path: string, bytes: Buffer): Promise<void> {
    const { error } = await this.db.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
    if (error) throw dbError();
  }

  async removeCaptures(paths: string[]): Promise<void> {
    for (const batch of chunk(paths, 100)) {
      const { error } = await this.db.storage.from(BUCKET).remove(batch);
      if (error) throw dbError();
    }
  }
}
