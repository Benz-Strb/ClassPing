import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import { DoorEntries } from '../door/door-entries.js';
import { OpenTrips } from '../door/open-trips.js';
import { StudentZones, ZONE_TTL_MS } from './student-zones.js';

// กันพลาด: คนที่ยังนอกห้อง เยี่ยมโซนเดิมทุก 90 วิ
export const REVISIT_MS = 90_000;
// เห็นตัวภายใน 3 นาทีหลังขาเข้า เวลากลับ = เวลาขาเข้า
export const ENTRY_BACK_MS = 3 * 60_000;
// กล้องมองประตูเห็นหน้าคนเดินเข้าราว 10 วิหลังข้ามเส้น และอาจเห็นก่อนข้ามเล็กน้อย
const DOOR_SEEN_AFTER_MS = 15_000;
const DOOR_SEEN_BEFORE_MS = 5_000;

// preset ที่บอร์ดควรไปเยี่ยมเพราะมีคนนอกห้อง (ขาเข้าประตู หรือครบ 90 วิ)
export interface ZoneVisitSource {
  due(sessionId: string, now: Date): Promise<string[]>;
  requestFromEntry(sessionId: string, entryAt: Date, userIds: string[]): void;
}

export const ZONE_VISITS = Symbol('ZONE_VISITS');

// ไม่ขอเยี่ยมโซนเลย (เทสต์ e2e)
export const noZoneVisits: ZoneVisitSource = {
  due: async () => [],
  requestFromEntry: () => undefined,
};

interface SessionVisits {
  startedAt: number;
  // คนที่ขอให้ไปดูจากขาเข้า -> เวลาขาเข้าล่าสุด
  requests: Map<string, number>;
  // preset -> เวลาที่ส่งให้บอร์ดล่าสุด (หรือเวลาที่เริ่มนับ 90 วิ)
  served: Map<string, number>;
}

// เก็บในหน่วยความจำแยกตามคาบ ไม่มีใครนอกห้องแล้วลบทิ้ง และลบทั้งคาบเมื่อครบ 12 ชั่วโมง
@Injectable()
export class ZoneVisits implements ZoneVisitSource {
  private readonly logger = new Logger(ZoneVisits.name);
  private readonly sessions = new Map<string, SessionVisits>();

  constructor(
    private readonly zones: StudentZones,
    private readonly openTrips: OpenTrips,
    private readonly entries: DoorEntries,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  requestFromEntry(sessionId: string, entryAt: Date, userIds: string[]): void {
    const session = this.session(sessionId);
    const at = entryAt.getTime();
    for (const userId of userIds) {
      session.requests.set(userId, Math.max(session.requests.get(userId) ?? at, at));
    }
  }

  // preset ที่ส่งแล้วจดเวลาไว้ ถามซ้ำจะไม่ได้อีกจนมีขาเข้าใหม่หรือครบ 90 วิ
  async due(sessionId: string, now: Date): Promise<string[]> {
    let out: string[];
    try {
      out = await this.openTrips.list(sessionId);
    } catch (error) {
      this.logger.warn(`อ่านรอบนอกห้องของคาบ ${sessionId} ไม่ได้: ${String(error)}`);
      return [];
    }
    // หลัง await ห้ามมี await อีก บอร์ดถามพร้อมกันจะได้ไม่ส่งขาเข้าเดียวกันซ้ำ
    this.dropExpired();
    if (!out.length) {
      this.sessions.delete(sessionId);
      return [];
    }
    const session = this.session(sessionId);
    const outSet = new Set(out);
    for (const userId of session.requests.keys()) {
      if (!outSet.has(userId)) session.requests.delete(userId);
    }

    const usersByPreset = new Map<string, string[]>();
    for (const userId of out) {
      const preset = this.zones.get(sessionId, userId);
      if (preset) usersByPreset.set(preset, [...(usersByPreset.get(preset) ?? []), userId]);
    }
    for (const preset of session.served.keys()) {
      if (!usersByPreset.has(preset)) session.served.delete(preset);
    }

    const at = now.getTime();
    const due: string[] = [];
    for (const [preset, userIds] of usersByPreset) {
      const served = session.served.get(preset);
      const requested = userIds.some(
        (u) => (session.requests.get(u) ?? -Infinity) > (served ?? -Infinity),
      );
      if (requested || (served !== undefined && at - served >= REVISIT_MS)) due.push(preset);
      else if (served === undefined) session.served.set(preset, at);
    }
    for (const preset of due) session.served.set(preset, at);
    return due;
  }

  // ขาเข้าล่าสุดที่ไม่หลังเวลาที่เห็น และห่างไม่เกิน 3 นาที (กล้องประตูไม่รู้ว่าใครเข้า จึงไม่แยกคน)
  entryFor(sessionId: string, seenAt: Date): Date | null {
    const from = new Date(seenAt.getTime() - ENTRY_BACK_MS);
    return this.entries.between(sessionId, from, seenAt).at(-1) ?? null;
  }

  // ขาเข้าที่ยังไม่ได้ใช้และใกล้กับตอนเห็นหน้าจากมุมประตู ไม่มี = คนนี้อาจยังยืนอยู่นอกห้อง
  entriesNear(sessionId: string, seenAt: Date): Date[] {
    const from = new Date(seenAt.getTime() - DOOR_SEEN_AFTER_MS);
    const to = new Date(seenAt.getTime() + DOOR_SEEN_BEFORE_MS);
    return this.entries.unused(sessionId, from, to);
  }

  useEntry(entry: Date): void {
    this.entries.use(entry);
  }

  // จำนวนคาบที่จำอยู่ ไว้เทสต์
  size(): number {
    return this.sessions.size;
  }

  private session(sessionId: string): SessionVisits {
    this.dropExpired();
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = { startedAt: this.now().getTime(), requests: new Map(), served: new Map() };
      this.sessions.set(sessionId, session);
    }
    return session;
  }

  private dropExpired() {
    const now = this.now().getTime();
    for (const [id, session] of this.sessions) {
      if (now - session.startedAt >= ZONE_TTL_MS) this.sessions.delete(id);
    }
  }
}
