import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SessionRules } from '../attendance/decide.js';
import { dbError } from '../common/db-error.js';
import type { Rules } from '../courses/courses.repo.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';

export type CameraKind = 'front' | 'door' | 'overview';

export interface CameraIdentity {
  id: string;
  roomId: string;
  kind: CameraKind;
}

export interface LiveSession {
  id: string;
  courseCode: string;
  courseName: string;
  startsAt: Date;
  endsAt: Date;
}

// กรอบเป็นสัดส่วน 0-1 บนภาพมุมกว้างของโซน
export interface ZoomPreset {
  name: string;
  preset: string;
  rect: { x1: number; y1: number; x2: number; y2: number };
}

export interface CameraZone {
  name: string;
  widePreset: string;
  zooms: ZoomPreset[];
}

export interface CameraZones {
  restPreset: string | null;
  zones: CameraZone[];
}

// เกณฑ์ของแถวคาบและของวิชา (ยังไม่รวม ให้ rulesFor รวม) course null = วิชายังไม่มีแถวเกณฑ์
export interface SessionRulesRow {
  session: SessionRules;
  course: Rules | null;
}

export interface CameraRepo {
  findByTokenHash(hash: string): Promise<CameraIdentity | null>;
  findById(id: string): Promise<CameraIdentity | null>;
  touch(cameraId: string, at: Date): Promise<void>;
  // ห้องนี้มีกล้องภาพรวมไหม ถ้ามี กล้อง front คือบอร์ดที่ไม่ส่งวิดีโอ
  roomHasOverview(roomId: string): Promise<boolean>;
  // คาบของห้องที่เริ่มไม่เกิน opensBy และยังไม่จบ ณ now
  liveSession(roomId: string, opensBy: Date, now: Date): Promise<LiveSession | null>;
  // โซนและ preset พักของกล้องบอร์ด เรียงตาม position
  zones(cameraId: string): Promise<CameraZones>;
  sessionRules(sessionId: string): Promise<SessionRulesRow | null>;
}

export const CAMERA_REPO = Symbol('CAMERA_REPO');

interface SessionRow {
  id: string;
  starts_at: string;
  ends_at: string;
  courses: { code: string; name: string } | null;
}

interface ZoneRow {
  position: number;
  name: string;
  wide_preset: string;
  camera_zoom_presets: {
    position: number;
    name: string;
    preset: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }[];
}

interface RulesRow {
  late_after_min: number;
  absent_after_min: number | null;
  out_of_room_limit_min: number;
}

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

// ใช้ร่วมกับหน้าแอดมิน (อ่านชุดเดิมไว้คืนค่าตอนบันทึกไม่สำเร็จ)
export async function readZones(db: SupabaseClient, cameraId: string): Promise<CameraZones> {
  const { data, error } = await db
    .from('cameras')
    .select(
      'rest_preset, camera_zones(position, name, wide_preset, ' +
        'camera_zoom_presets(position, name, preset, x1, y1, x2, y2))',
    )
    .eq('id', cameraId)
    .maybeSingle();
  if (error) throw dbError();
  if (!data) return { restPreset: null, zones: [] };
  const row = data as unknown as { rest_preset: string | null; camera_zones: ZoneRow[] | null };
  return {
    restPreset: row.rest_preset,
    zones: [...(row.camera_zones ?? [])].sort(byPosition).map((z) => ({
      name: z.name,
      widePreset: z.wide_preset,
      zooms: [...(z.camera_zoom_presets ?? [])].sort(byPosition).map((p) => ({
        name: p.name,
        preset: p.preset,
        rect: { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2 },
      })),
    })),
  };
}

@Injectable()
export class SupabaseCameraRepo implements CameraRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async findByTokenHash(hash: string): Promise<CameraIdentity | null> {
    const { data, error } = await this.db
      .from('cameras')
      .select('id, room_id, kind')
      .eq('token_hash', hash)
      .maybeSingle();
    if (error) throw dbError();
    if (!data) return null;
    const row = data as { id: string; room_id: string; kind: CameraKind };
    return { id: row.id, roomId: row.room_id, kind: row.kind };
  }

  async findById(id: string): Promise<CameraIdentity | null> {
    const { data, error } = await this.db
      .from('cameras')
      .select('id, room_id, kind')
      .eq('id', id)
      .maybeSingle();
    if (error) throw dbError();
    if (!data) return null;
    const row = data as { id: string; room_id: string; kind: CameraKind };
    return { id: row.id, roomId: row.room_id, kind: row.kind };
  }

  async roomHasOverview(roomId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('cameras')
      .select('id')
      .eq('room_id', roomId)
      .eq('kind', 'overview')
      .maybeSingle();
    if (error) throw dbError();
    return data !== null;
  }

  async touch(cameraId: string, at: Date): Promise<void> {
    const { error } = await this.db
      .from('cameras')
      .update({ last_seen_at: at.toISOString() })
      .eq('id', cameraId);
    if (error) throw dbError();
  }

  async liveSession(roomId: string, opensBy: Date, now: Date): Promise<LiveSession | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, starts_at, ends_at, courses(code, name)')
      .eq('room_id', roomId)
      .is('cancelled_at', null)
      .lte('starts_at', opensBy.toISOString())
      .gt('ends_at', now.toISOString())
      .order('starts_at')
      .limit(1)
      .maybeSingle();
    if (error) throw dbError();
    if (!data) return null;
    const row = data as unknown as SessionRow;
    return {
      id: row.id,
      courseCode: row.courses?.code ?? '',
      courseName: row.courses?.name ?? '',
      startsAt: new Date(row.starts_at),
      endsAt: new Date(row.ends_at),
    };
  }

  zones(cameraId: string): Promise<CameraZones> {
    return readZones(this.db, cameraId);
  }

  async sessionRules(sessionId: string): Promise<SessionRulesRow | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select(
        'kind, late_after_min, absent_after_min, out_of_room_limit_min, ' +
          'courses(attendance_rules(late_after_min, absent_after_min, out_of_room_limit_min))',
      )
      .eq('id', sessionId)
      .maybeSingle();
    if (error) throw dbError();
    if (!data) return null;
    const row = data as unknown as {
      kind: 'class' | 'exam';
      late_after_min: number | null;
      absent_after_min: number | null;
      out_of_room_limit_min: number | null;
      courses: { attendance_rules: RulesRow | RulesRow[] | null } | null;
    };
    // attendance_rules มี course_id เป็น primary key ได้มาเป็นแถวเดียว แต่กันไว้เผื่อเป็น array
    const embedded = row.courses?.attendance_rules ?? null;
    const r = Array.isArray(embedded) ? (embedded[0] ?? null) : embedded;
    return {
      session: {
        kind: row.kind,
        lateAfterMin: row.late_after_min,
        absentAfterMin: row.absent_after_min,
        outOfRoomLimitMin: row.out_of_room_limit_min,
      },
      course: r && {
        lateAfterMin: r.late_after_min,
        absentAfterMin: r.absent_after_min,
        outOfRoomLimitMin: r.out_of_room_limit_min,
      },
    };
  }
}
