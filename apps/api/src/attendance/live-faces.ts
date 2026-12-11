import { Injectable } from '@nestjs/common';

// กรอบหน้าในเฟรมล่าสุด เป็นสัดส่วนของภาพ (0-1) [ซ้าย, บน, ขวา, ล่าง]
export interface LiveFace {
  box: [number, number, number, number];
  userId: string | null;
  kind: 'match' | 'review' | 'unknown';
}

// mirrored = วิดีโอสดของคาบนี้ถูกกลับซ้ายขวา (เว็บแคม) กรอบเป็นพิกัดภาพที่ไม่กลับเสมอ
export interface LiveEntry {
  at: Date;
  faces: LiveFace[];
  mirrored: boolean;
}

// คนที่กล้องเช็คชื่อเห็นล่าสุด (ไม่รวมคนที่ไม่รู้จัก)
export interface RecentFace {
  userId: string;
  kind: 'match' | 'review';
  at: Date;
}

// กล้องส่งภาพวินาทีละครั้ง ไม่มีผลใหม่นานกว่านี้ถือว่ากล้องหยุดแล้ว
const STALE_MS = 5000;
// ห้องที่มีกล้องภาพรวมแสดงรายชื่อคนที่เห็นในช่วงนี้แทนกรอบ (กล้องหมุนไปทีละโซน)
const RECENT_MS = 60_000;

// ผลตรวจหน้าล่าสุดของแต่ละคาบ ไว้วาดกรอบบนหน้ากล้องสด
// เก็บในหน่วยความจำอย่างเดียว ไม่มีรูป ไม่ลงฐานข้อมูล
@Injectable()
export class LiveFaces {
  private readonly latest = new Map<string, LiveEntry>();
  // ต่อคาบ: userId -> เห็นล่าสุดเมื่อไรและเป็นชนิดไหน
  private readonly seen = new Map<string, Map<string, RecentFace>>();

  set(sessionId: string, at: Date, faces: LiveFace[], mirrored: boolean) {
    this.latest.set(sessionId, { at, faces, mirrored });
    let people = this.seen.get(sessionId);
    for (const face of faces) {
      if (!face.userId || face.kind === 'unknown') continue;
      const before = people?.get(face.userId);
      if (before && before.at > at) continue;
      if (!people) this.seen.set(sessionId, (people = new Map()));
      people.set(face.userId, { userId: face.userId, kind: face.kind, at });
    }
    this.forgetOld(at);
  }

  // ล่าสุดก่อน
  recent(sessionId: string, now: Date): RecentFace[] {
    const people = this.seen.get(sessionId);
    if (!people) return [];
    const from = now.getTime() - RECENT_MS;
    return [...people.values()]
      .filter((p) => p.at.getTime() >= from && p.at <= now)
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  }

  // ทิ้งคนที่เกิน 60 วิของทุกคาบ คาบที่จบแล้วจะไม่ค้างในหน่วยความจำ
  private forgetOld(now: Date) {
    const from = now.getTime() - RECENT_MS;
    for (const [sessionId, people] of this.seen) {
      for (const [userId, p] of people) if (p.at.getTime() < from) people.delete(userId);
      if (!people.size) this.seen.delete(sessionId);
    }
  }

  get(sessionId: string, now: Date): LiveEntry | null {
    const entry = this.latest.get(sessionId);
    if (!entry) return null;
    if (now.getTime() - entry.at.getTime() > STALE_MS || now < entry.at) {
      if (now.getTime() - entry.at.getTime() > STALE_MS) this.latest.delete(sessionId);
      return null;
    }
    return entry;
  }
}
