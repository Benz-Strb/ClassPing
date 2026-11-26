import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';

// ไม่มีคาบไหนยาวเกินนี้ ครบแล้วลบทั้งคาบ กันค้างในหน่วยความจำ
export const ZONE_TTL_MS = 12 * 60 * 60_000;

interface SessionZones {
  startedAt: number;
  byUser: Map<string, string>;
}

// preset ล่าสุดที่เห็นแต่ละคนแบบมั่นใจ (match + ตรวจครอปผ่าน) แยกตามคาบ เก็บในหน่วยความจำ
@Injectable()
export class StudentZones {
  private readonly sessions = new Map<string, SessionZones>();

  constructor(@Inject(CLOCK) private readonly now: Clock) {}

  set(sessionId: string, userId: string, preset: string): void {
    const now = this.dropExpired();
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = { startedAt: now, byUser: new Map() };
      this.sessions.set(sessionId, session);
    }
    session.byUser.set(userId, preset);
  }

  get(sessionId: string, userId: string): string | null {
    this.dropExpired();
    return this.sessions.get(sessionId)?.byUser.get(userId) ?? null;
  }

  // จำนวนคาบที่จำอยู่ ไว้เทสต์
  size(): number {
    return this.sessions.size;
  }

  private dropExpired(): number {
    const now = this.now().getTime();
    for (const [id, session] of this.sessions) {
      if (now - session.startedAt >= ZONE_TTL_MS) this.sessions.delete(id);
    }
    return now;
  }
}
