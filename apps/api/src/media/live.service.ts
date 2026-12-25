import { Inject, Injectable } from '@nestjs/common';
import { LiveFaces } from '../attendance/live-faces.js';
import { CameraService } from '../camera/camera.service.js';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { RosterService } from '../courses/roster.service.js';
import { isDate } from '../sessions/plan-day.js';
import type { AppUser } from '../users/users.service.js';
import { LIVE_REPO, type LiveRepo } from './live.repo.js';
import { cameraPath } from './media-path.js';
import { signMediaToken } from './media-token.js';
import {
  anyCamera,
  cameraOf,
  canDownload,
  canWatch,
  type CameraKind,
  type WatchableSession,
} from './video-access.js';

export interface LiveSessionView {
  id: string;
  kind: 'class' | 'exam';
  title: string | null;
  courseCode: string;
  courseName: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  status: 'upcoming' | 'live' | 'ended';
  // กล้องกำลังเปิดอยู่ (รวมช่วงเปิดก่อนเวลา) ดูสดได้
  cameraOpen: boolean;
  hasCamera: boolean;
  hasDoorCamera: boolean;
  canDownload: boolean;
}

export interface LiveFacesView {
  // boxes = วาดกรอบบนภาพหน้าห้องเหมือนเดิม · list = ห้องมีกล้องภาพรวม ภาพสดกับกล้องเช็คชื่อคนละมุม
  // ไม่ส่งกรอบ ส่งรายชื่อคนที่เห็นใน 60 วิล่าสุดแทน
  mode: 'boxes' | 'list';
  // เวลาของเฟรมที่ตรวจ null = ยังไม่มีผล / กล้องหยุดส่ง
  at: string | null;
  // วิดีโอสดของคาบนี้กลับซ้ายขวาอยู่ไหม (กรอบเป็นพิกัดภาพที่ไม่กลับ)
  mirrored: boolean;
  // เรียงซ้ายไปขวา n คือเลขที่แสดงบนกรอบ
  faces: {
    n: number;
    box: [number, number, number, number];
    kind: 'match' | 'review' | 'unknown';
    name: string | null;
    studentCode: string | null;
  }[];
  // เฉพาะ mode list ล่าสุดก่อน คนละหนึ่งแถว
  recent?: {
    kind: 'match' | 'review';
    at: string;
    name: string | null;
    studentCode: string | null;
  }[];
}

export interface LiveTicket {
  whepUrl: string;
  token: string;
  expiresAt: string;
  session: LiveSessionView;
}

const MINUTE = 60_000;
// ใช้แค่ตอนเริ่มต่อ MediaMTX หลุดแล้วหน้าเว็บขอใหม่
const READ_TOKEN_MS = 60_000;
// ภาพไม่มา เว็บขอดูใหม่ทุก 3 วิ ห่างจากครั้งก่อนไม่เกินนี้ถือว่าเปิดดูครั้งเดิม ไม่บันทึกซ้ำ
const SAME_VIEW_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new AppError(404, 'SESSION_NOT_FOUND', 'ไม่พบคาบนี้');
// รายชื่อวิชาเปลี่ยนไม่บ่อย หน้ากล้องสดถามทุกวินาที
const ROSTER_CACHE_MS = 60_000;

type People = Map<string, { name: string | null; studentCode: string }>;

@Injectable()
export class LiveService {
  private readonly people = new Map<string, { at: number; value: People }>();

  // คาบ+คน+กล้อง → เวลาที่ขอดูล่าสุด
  private readonly lastAsked = new Map<string, number>();

  constructor(
    @Inject(LIVE_REPO) private readonly repo: LiveRepo,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(LiveFaces) private readonly liveFaces: Pick<LiveFaces, 'get' | 'recent'>,
    @Inject(RosterService) private readonly roster: Pick<RosterService, 'entries'>,
    @Inject(CameraService) private readonly cameras: Pick<CameraService, 'liveSessionFor'>,
  ) {}

  async listForDate(user: AppUser, date: string): Promise<LiveSessionView[]> {
    if (!isDate(date)) throw new AppError(400, 'BAD_REQUEST', 'วันที่ไม่ถูกต้อง');
    const sessions = (await this.repo.sessionsOnDate(date)).filter((s) => canWatch(user, s));
    const current = new Map<string, string | null>();
    for (const s of sessions) {
      if (anyCamera(s) && !current.has(s.roomId)) current.set(s.roomId, await this.currentIn(s));
    }
    return sessions.map((s) => this.view(user, s, current.get(s.roomId) === s.id));
  }

  async startLive(
    user: AppUser,
    sessionId: string,
    kind: CameraKind = 'front',
  ): Promise<LiveTicket> {
    const session = await this.watchable(user, sessionId);
    if (!this.cameraOpen(session)) {
      throw new AppError(409, 'NOT_LIVE', 'ตอนนี้กล้องของคาบนี้ไม่ได้เปิด');
    }
    const cameraId = cameraOf(session, kind);
    if (!cameraId) throw new AppError(409, 'NO_CAMERA', 'ห้องนี้ยังไม่มีกล้องนี้');
    // กล้องเปิดก่อนเวลา คาบก่อนหน้าในห้องเดียวกันอาจยังไม่จบ ห้ามเห็นคาบของคนอื่น
    if ((await this.currentIn(session)) !== session.id) {
      throw new AppError(409, 'NOT_LIVE', 'ห้องนี้ยังมีคาบก่อนหน้าอยู่ ดูได้เมื่อคาบนั้นจบ');
    }
    const secret = this.config.mediaTokenSecret;
    if (!secret) throw new AppError(503, 'MEDIA_NOT_CONFIGURED', 'ระบบกล้องสดยังไม่พร้อม');

    const path = cameraPath(cameraId);
    const exp = this.now().getTime() + READ_TOKEN_MS;
    const token = signMediaToken(secret, { sub: user.id, path, act: 'read', sid: session.id, exp });
    await this.logLiveView(session.id, user.id, kind);
    return {
      whepUrl: `${this.config.mediaWebrtcUrl}/${path}/whep`,
      token,
      expiresAt: new Date(exp).toISOString(),
      session: this.view(user, session, true),
    };
  }

  private async logLiveView(sessionId: string, userId: string, kind: CameraKind) {
    const now = this.now().getTime();
    for (const [key, at] of this.lastAsked) {
      if (now - at > SAME_VIEW_MS) this.lastAsked.delete(key);
    }
    const key = `${sessionId} ${userId} ${kind}`;
    // บันทึกไม่สำเร็จจะ throw ก่อนจำ ครั้งหน้าจึงบันทึกใหม่
    if (!this.lastAsked.has(key)) await this.repo.logView(sessionId, userId, 'live');
    this.lastAsked.set(key, now);
  }

  // กรอบหน้าล่าสุดจากกล้องเช็คชื่อ ไม่บันทึกการเปิดดูซ้ำ (บันทึกตอนขอดูสดแล้ว)
  async faces(user: AppUser, sessionId: string): Promise<LiveFacesView> {
    const session = await this.watchable(user, sessionId);
    if (session.hasOverview) return this.recentFaces(session);
    const latest = this.liveFaces.get(session.id, this.now());
    if (!latest) return { mode: 'boxes', at: null, mirrored: true, faces: [] };
    const people = await this.peopleOf(session.courseId);
    const faces = [...latest.faces]
      .sort((a, b) => a.box[0] + a.box[2] - (b.box[0] + b.box[2]))
      .map((face, i) => {
        const person = face.userId ? people.get(face.userId) : undefined;
        return {
          n: i + 1,
          box: face.box,
          kind: face.kind,
          name: person?.name ?? null,
          studentCode: person?.studentCode ?? null,
        };
      });
    return { mode: 'boxes', at: latest.at.toISOString(), mirrored: latest.mirrored, faces };
  }

  // ห้องมีกล้องภาพรวม: กล้องเช็คชื่อหมุนไปทีละโซน กรอบไม่ตรงภาพสด แสดงรายชื่อแทน
  private async recentFaces(session: WatchableSession): Promise<LiveFacesView> {
    const now = this.now();
    const latest = this.liveFaces.get(session.id, now);
    const seen = this.liveFaces.recent(session.id, now);
    const people: People = seen.length ? await this.peopleOf(session.courseId) : new Map();
    return {
      mode: 'list',
      at: latest?.at.toISOString() ?? null,
      mirrored: false,
      faces: [],
      recent: seen.map((p) => {
        const person = people.get(p.userId);
        return {
          kind: p.kind,
          at: p.at.toISOString(),
          name: person?.name ?? null,
          studentCode: person?.studentCode ?? null,
        };
      }),
    };
  }

  private async watchable(user: AppUser, sessionId: string): Promise<WatchableSession> {
    // id ผิดรูปแบบส่งไปถึง Postgres จะได้ error แทนที่จะเป็น 404
    const session = UUID.test(sessionId) ? await this.repo.session(sessionId) : null;
    if (!session || !canWatch(user, session)) throw notFound();
    return session;
  }

  private async peopleOf(courseId: string): Promise<People> {
    const cached = this.people.get(courseId);
    const now = this.now().getTime();
    if (cached && now - cached.at < ROSTER_CACHE_MS) return cached.value;
    const value: People = new Map();
    for (const entry of await this.roster.entries(courseId)) {
      if (entry.userId)
        value.set(entry.userId, { name: entry.fullName, studentCode: entry.studentCode });
    }
    this.people.set(courseId, { at: now, value });
    return value;
  }

  private async currentIn(session: WatchableSession): Promise<string | null> {
    const id = anyCamera(session);
    if (!id) return null;
    const camera = { id, roomId: session.roomId, kind: 'front' as const };
    return (await this.cameras.liveSessionFor(camera, this.now()))?.id ?? null;
  }

  private cameraOpen(session: WatchableSession): boolean {
    // ถูกลบแล้วภาพสดในห้องไม่ใช่ของคาบนี้
    if (session.cancelledAt) return false;
    const now = this.now().getTime();
    const opensAt = session.startsAt.getTime() - this.config.cameraOpenBeforeMin * MINUTE;
    return opensAt <= now && now < session.endsAt.getTime();
  }

  private view(user: AppUser, session: WatchableSession, roomIsOurs: boolean): LiveSessionView {
    const now = this.now();
    return {
      id: session.id,
      kind: session.kind,
      title: session.title,
      courseCode: session.courseCode,
      courseName: session.courseName,
      roomName: session.roomName,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      status: session.endsAt <= now ? 'ended' : session.startsAt <= now ? 'live' : 'upcoming',
      cameraOpen: anyCamera(session) !== null && roomIsOurs && this.cameraOpen(session),
      hasCamera: session.cameraId !== null,
      hasDoorCamera: (session.doorCameraId ?? null) !== null,
      canDownload: canDownload(user, session),
    };
  }
}
