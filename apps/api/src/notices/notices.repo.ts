import { Inject, Injectable } from '@nestjs/common';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { allRows } from '../common/all-rows.js';
import { chunk } from '../common/chunk.js';
import { dbError } from '../common/db-error.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';
import type { ClassState } from './changes.js';
import type { Lang, NoticeData, NoticeKind } from './notice-text.js';

export const TOPICS = ['checkin', 'leave', 'class', 'exam'] as const;
export type Topic = (typeof TOPICS)[number];
export const topicOf = (kind: NoticeKind): Topic => (kind === 'exam_tomorrow' ? 'exam' : kind);

// สอบถูกลบไปแล้วจะถามไม่ได้ จึงเก็บไว้ครบพอจะบอกว่ายกเลิก
export interface ExamBefore {
  title: string;
  startsAt: string;
  endsAt: string;
  roomId: string;
  roomName: string;
}

// at คือเวลาที่เกิดเรื่อง
export interface Payloads {
  checkin: { sessionId: string; courseId: string; studentId: string; time: string; late: boolean; at: string };
  leave: { studentId: string; ids: string[]; at: string };
  class: { scheduleId: string; courseId: string; date: string; before: ClassState; at: string };
  exam: { examId: string; courseId: string; before: ExamBefore | null; at: string };
  exam_tomorrow: { examId: string; courseId: string; date: string; at: string };
}

export type Job = {
  [K in NoticeKind]: { id: number; kind: K; payload: Payloads[K]; tries: number };
}[NoticeKind];

export interface NewNotice {
  userId: string;
  // เรื่องเดียวกันบอกแต่ละคนครั้งเดียว
  key: string;
  courseId: string | null;
  data: NoticeData;
}

export interface WaitingNotice {
  id: string;
  userId: string;
  key: string;
  courseId: string | null;
  data: NoticeData;
}

export interface SavedNotice extends WaitingNotice {
  createdAt: string;
  seen: boolean;
}

export interface Device {
  token: string;
  userId: string;
  language: Lang;
  off: string[];
}

interface NoticeRow {
  id: string;
  user_id: string;
  key: string;
  course_id: string | null;
  data: NoticeData;
  created_at: string;
  seen_at: string | null;
}

const COLUMNS = 'id, user_id, key, course_id, data, created_at, seen_at';
const LIST_MAX = 100;

const toNotice = (row: NoticeRow): SavedNotice => ({
  id: row.id,
  userId: row.user_id,
  key: row.key,
  courseId: row.course_id,
  data: row.data,
  createdAt: row.created_at,
  seen: row.seen_at !== null,
});

const short = (time: string | null) => time && time.slice(0, 5);

function done(error: PostgrestError | null) {
  if (error) throw dbError();
}

@Injectable()
export class NoticesRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  // งานที่รอส่ง

  async queue<K extends NoticeKind>(
    key: string,
    kind: K,
    payload: Payloads[K],
    sendAt: Date,
  ): Promise<void> {
    const { error } = await this.db.rpc('queue_notice', {
      p_key: key,
      p_kind: kind,
      p_payload: payload,
      p_send_at: sendAt.toISOString(),
    });
    done(error);
  }

  async claim(now: Date, limit: number): Promise<Job[]> {
    const { data, error } = await this.db.rpc('claim_notice_jobs', {
      p_now: now.toISOString(),
      p_limit: limit,
    });
    done(error);
    return data as Job[];
  }

  async retryAt(id: number, at: Date): Promise<void> {
    const { error } = await this.db
      .from('notice_jobs')
      .update({ send_at: at.toISOString() })
      .eq('id', id);
    done(error);
  }

  async finish(ids: number[]): Promise<void> {
    const { error } = await this.db.from('notice_jobs').delete().in('id', ids);
    done(error);
  }

  // ข้อมูลล่าสุดตอนจะส่ง

  async session(id: string): Promise<{ code: string; exam: boolean } | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('kind, courses(code)')
      .eq('id', id)
      .maybeSingle();
    done(error);
    const row = data as unknown as { kind: string; courses: { code: string } } | null;
    return row && { code: row.courses.code, exam: row.kind === 'exam' };
  }

  async courseCode(id: string): Promise<string | null> {
    const { data, error } = await this.db.from('courses').select('code').eq('id', id).maybeSingle();
    done(error);
    return (data as { code: string } | null)?.code ?? null;
  }

  async leaveCodes(ids: string[]): Promise<string[]> {
    const { data, error } = await this.db
      .from('leave_requests')
      .select('sessions(courses(code))')
      .in('id', ids)
      .neq('status', 'pending');
    done(error);
    return (data as unknown as { sessions: { courses: { code: string } } }[]).map(
      (row) => row.sessions.courses.code,
    );
  }

  async leaveStudent(requestId: string): Promise<string | null> {
    const { data, error } = await this.db
      .from('leave_requests')
      .select('student_id')
      .eq('id', requestId)
      .maybeSingle();
    done(error);
    return (data as { student_id: string } | null)?.student_id ?? null;
  }

  // ตารางกับที่เปลี่ยนไว้เฉพาะวันนั้น
  async classOn(scheduleId: string, date: string) {
    const { data, error } = await this.db
      .from('schedules')
      .select(
        'weekday, start_time, end_time, room_id, rooms(name), schedule_overrides(cancelled, start_time, end_time, room_id, rooms(name))',
      )
      .eq('id', scheduleId)
      .eq('schedule_overrides.on_date', date)
      .maybeSingle();
    done(error);
    if (!data) return null;
    type Room = { name: string } | null;
    const row = data as unknown as {
      weekday: number;
      start_time: string;
      end_time: string;
      room_id: string;
      rooms: Room;
      schedule_overrides: {
        cancelled: boolean;
        start_time: string | null;
        end_time: string | null;
        room_id: string | null;
        rooms: Room;
      }[];
    };
    const [change] = row.schedule_overrides;
    const rooms: Record<string, string> = { [row.room_id]: row.rooms?.name ?? '' };
    if (change?.room_id) rooms[change.room_id] = change.rooms?.name ?? '';
    return {
      weekday: row.weekday,
      schedule: { startTime: short(row.start_time)!, endTime: short(row.end_time)!, roomId: row.room_id },
      change: change
        ? {
            cancelled: change.cancelled,
            startTime: short(change.start_time),
            endTime: short(change.end_time),
            roomId: change.room_id,
          }
        : null,
      rooms,
    };
  }

  async exam(id: string) {
    const { data, error } = await this.db
      .from('sessions')
      .select('course_id, title, on_date, starts_at, ends_at, room_id, rooms(name)')
      .eq('id', id)
      .eq('kind', 'exam')
      .is('cancelled_at', null)
      .maybeSingle();
    done(error);
    if (!data) return null;
    const row = data as unknown as {
      course_id: string;
      title: string | null;
      on_date: string;
      starts_at: string;
      ends_at: string;
      room_id: string;
      rooms: { name: string } | null;
    };
    return {
      courseId: row.course_id,
      title: row.title ?? '',
      onDate: row.on_date,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      roomId: row.room_id,
      roomName: row.rooms?.name ?? '',
    };
  }

  async examsOn(date: string): Promise<{ id: string; courseId: string }[]> {
    const rows = await allRows<{ id: string; course_id: string }>((from, to) =>
      this.db
        .from('sessions')
        .select('id, course_id')
        .eq('kind', 'exam')
        .eq('on_date', date)
        .is('cancelled_at', null)
        .order('id')
        .range(from, to),
    );
    return rows.map((row) => ({ id: row.id, courseId: row.course_id }));
  }

  // รายการของแต่ละคน

  async add(rows: NewNotice[], at: Date): Promise<void> {
    for (const part of chunk(rows, 500)) {
      const { error } = await this.db.from('notices').upsert(
        part.map((row) => ({
          user_id: row.userId,
          key: row.key,
          kind: row.data.kind,
          course_id: row.courseId,
          data: row.data,
          created_at: at.toISOString(),
        })),
        { onConflict: 'user_id,key', ignoreDuplicates: true },
      );
      done(error);
    }
  }

  async waiting(keys: string[]): Promise<WaitingNotice[]> {
    const rows = await allRows<NoticeRow>((from, to) =>
      this.db
        .from('notices')
        .select(COLUMNS)
        .in('key', keys)
        .is('pushed_at', null)
        .order('id')
        .range(from, to),
    );
    return rows.map(toNotice);
  }

  async pushed(ids: string[], at: Date): Promise<void> {
    for (const part of chunk(ids, 100)) {
      const { error } = await this.db
        .from('notices')
        .update({ pushed_at: at.toISOString() })
        .in('id', part);
      done(error);
    }
  }

  async removeBefore(at: Date): Promise<void> {
    const { error } = await this.db.from('notices').delete().lt('created_at', at.toISOString());
    done(error);
  }

  async list(userId: string): Promise<SavedNotice[]> {
    const { data, error } = await this.db
      .from('notices')
      .select(COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .order('id')
      .limit(LIST_MAX);
    done(error);
    return (data as NoticeRow[]).map(toNotice);
  }

  async hasUnseen(userId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('notices')
      .select('id')
      .eq('user_id', userId)
      .is('seen_at', null)
      .limit(1);
    done(error);
    return data!.length > 0;
  }

  // เรื่องที่เข้ามาหลังโหลดรายการ ยังไม่ถือว่าเห็นแล้ว
  async markSeen(userId: string, until: Date, at: Date): Promise<void> {
    const { error } = await this.db
      .from('notices')
      .update({ seen_at: at.toISOString() })
      .eq('user_id', userId)
      .is('seen_at', null)
      .lte('created_at', until.toISOString());
    done(error);
  }

  // เครื่องและเรื่องที่ปิด

  async devices(userIds: string[]): Promise<Device[]> {
    const found: Device[] = [];
    for (const part of chunk(userIds, 100)) {
      const { data, error } = await this.db
        .from('push_devices')
        .select('token, user_id, language, users(notices_off)')
        .in('user_id', part);
      done(error);
      type Row = { token: string; user_id: string; language: Lang; users: { notices_off: string[] } };
      for (const row of data as unknown as Row[]) {
        found.push({ token: row.token, userId: row.user_id, language: row.language, off: row.users.notices_off });
      }
    }
    return found;
  }

  async setDevice(userId: string, token: string, language: Lang): Promise<void> {
    const { error } = await this.db.rpc('set_push_device', {
      p_user_id: userId,
      p_token: token,
      p_language: language,
    });
    done(error);
  }

  // เครื่องอาจเป็นของคนอื่นไปแล้ว ลบได้เฉพาะที่ยังเป็นของตัวเอง
  async removeDevice(userId: string, token: string): Promise<void> {
    const { error } = await this.db
      .from('push_devices')
      .delete()
      .eq('user_id', userId)
      .eq('token', token);
    done(error);
  }

  async dropDevices(tokens: string[]): Promise<void> {
    for (const part of chunk(tokens, 50)) {
      const { error } = await this.db.from('push_devices').delete().in('token', part);
      done(error);
    }
  }

  async offTopics(userId: string): Promise<Topic[]> {
    const { data, error } = await this.db
      .from('users')
      .select('notices_off')
      .eq('id', userId)
      .single();
    done(error);
    return (data as { notices_off: Topic[] }).notices_off;
  }

  async setOffTopics(userId: string, off: Topic[]): Promise<void> {
    const { error } = await this.db.from('users').update({ notices_off: off }).eq('id', userId);
    done(error);
  }
}
