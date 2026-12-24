import { Inject, Injectable, Logger } from '@nestjs/common';
import { rulesFor } from '../attendance/decide.js';
import { FaceResults, type FaceResult } from '../attendance/face-results.js';
import { FRAME_QUEUE, type FrameQueue } from '../attendance/frame-queue.js';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { looksLike } from '../common/image-type.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DEFAULT_RULES } from '../courses/courses.service.js';
import type { Rules } from '../courses/courses.repo.js';
import type { UploadedImage } from '../enrollment/enrollment.service.js';
import { cameraPath } from '../media/media-path.js';
import { signMediaToken } from '../media/media-token.js';
import { DoorEntries } from '../door/door-entries.js';
import { DoorProcessor, type TripResult } from '../door/door.processor.js';
import { OpenTrips } from '../door/open-trips.js';
import { ZONE_VISITS, type ZoneVisitSource } from '../attendance/zone-visits.js';
import { parseBoardFaces, parseFrameId, readCapturedAt } from './faces-body.js';
import {
  CAMERA_REPO,
  type CameraIdentity,
  type CameraRepo,
  type CameraZone,
  type LiveSession,
} from './camera.repo.js';

export interface CameraSession {
  session: {
    id: string;
    courseCode: string;
    courseName: string;
    startsAt: string;
    endsAt: string;
  } | null;
  fps: number;
  // กล้องนี้เป็นตัวเช็คชื่อไหม false = ส่งแค่วิดีโอ (กล้องภาพรวม)
  checkin: boolean;
  // ที่ส่งวิดีโอให้ media server null = ไม่ต้องส่ง (ไม่มีคาบ หรือยังไม่ได้ตั้ง media server)
  stream: { url: string; fps: number; bitrateKbps: number } | null;
  // บอร์ดหมุนโซน (front มีคาบ) ว่าง = ไม่หมุน ส่งภาพมุมเดิมแบบเว็บแคม
  zones: CameraZone[];
  restPreset: string | null;
  // หมุนถึงเวลานี้ (startsAt + เกณฑ์ขาด) แล้วไปพักที่ restPreset · null = หมุนทั้งคาบ
  checkinUntil: string | null;
  // ก่อนเวลานี้ (startsAt + เกณฑ์สาย) อยู่ที่ restPreset (ประตู) ไม่หมุน · null = ไม่มีช่วงนี้
  doorUntil: string | null;
}

type Patrol = Pick<CameraSession, 'zones' | 'restPreset' | 'checkinUntil' | 'doorUntil'>;
const NO_PATROL: Patrol = { zones: [], restPreset: null, checkinUntil: null, doorUntil: null };

const FRAMES_PER_SECOND = 1;
// วิดีโอดูสด/อัดเก็บ (กล้องหน้าห้องและกล้องประตู) วัดจากเว็บแคมจริงตอนแผน 7 Task 0 (1500 kbps ≈ 689 MB/ชม.)
const VIDEO_FPS = 15;
const VIDEO_BITRATE_KBPS = 1500;
// MediaMTX ถามสิทธิ์แค่ตอนเริ่มต่อ กล้องถามคาบทุก 30 วิ เริ่มส่งใหม่เมื่อไหร่ก็ได้ token ใหม่
const PUBLISH_TOKEN_MINUTES = 10;
// worker ตามไม่ทันเกินนี้ ให้กล้องข้ามภาพไปก่อน ผลจะได้ไม่ช้ากว่าความจริงมาก
export const MAX_WAITING_FRAMES = 20;

const MINUTE = 60_000;
// บอร์ดเก็บข้ามเส้นที่ส่งไม่ได้ไว้ส่งซ้ำได้ไม่เกินนี้ (ต้องตรงกับ DOOR_RETRY_MAX_S ของบอร์ด)
const DOOR_LATE_MAX_MS = 10 * MINUTE;
// แอดมินแก้ preset พักกลางคาบ มีผลภายในเวลานี้
const REST_PRESET_CACHE_MS = MINUTE;
// จำผลข้ามเส้นไว้นานกว่าที่บอร์ดส่งซ้ำได้
const CROSSING_KEEP_MS = 15 * MINUTE;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class CameraService {
  private readonly logger = new Logger(CameraService.name);
  private readonly restPresets = new Map<string, { preset: string | null; loadedAt: number }>();

  // กล้อง+crossingId -> ผลที่จดไปแล้วหรือกำลังจด
  private readonly crossings = new Map<
    string,
    { result: Promise<{ trip: TripResult | null }>; startedAt: number }
  >();

  constructor(
    @Inject(CAMERA_REPO) private readonly repo: CameraRepo,
    @Inject(FRAME_QUEUE) private readonly queue: FrameQueue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly now: Clock,
    private readonly door: DoorProcessor,
    private readonly doorEntries: DoorEntries,
    private readonly faceResults: FaceResults,
    @Inject(ZONE_VISITS) private readonly zoneVisits: ZoneVisitSource,
    private readonly openTrips: OpenTrips,
  ) {}

  async currentSession(camera: CameraIdentity): Promise<CameraSession> {
    const live = await this.liveSessionFor(camera, this.now());
    return {
      session: live && {
        id: live.id,
        courseCode: live.courseCode,
        courseName: live.courseName,
        startsAt: live.startsAt.toISOString(),
        endsAt: live.endsAt.toISOString(),
      },
      fps: FRAMES_PER_SECOND,
      checkin: camera.kind !== 'overview',
      stream: live && (await this.sendsVideo(camera)) ? this.streamFor(camera, live.id) : null,
      ...(live && camera.kind === 'front' ? await this.patrolFor(camera, live) : NO_PATROL),
    };
  }

  // อ่านโซนไม่ได้ (เช่นยังไม่ได้สร้างตาราง) ให้กล้องทำงานแบบเดิม ไม่ให้ทั้งคาบพัง
  private async patrolFor(camera: CameraIdentity, live: LiveSession): Promise<Patrol> {
    try {
      const { restPreset, zones } = await this.repo.zones(camera.id);
      if (!zones.length) return NO_PATROL;
      const rules = await this.rulesOf(live);
      const until = rules && this.afterStart(live, rules.absentAfterMin);
      const door = rules && this.afterStart(live, rules.lateAfterMin);
      return {
        zones,
        restPreset,
        checkinUntil: until ? until.toISOString() : null,
        doorUntil: door ? door.toISOString() : null,
      };
    } catch (error) {
      this.logger.warn(`อ่านโซนของกล้อง ${camera.id} ไม่ได้: ${String(error)}`);
      return NO_PATROL;
    }
  }

  // ช่วงหมุนเช็คชื่อจบเมื่อไหร่ (startsAt + เกณฑ์ขาด) null = หมุนทั้งคาบ
  async checkinUntil(live: LiveSession): Promise<Date | null> {
    const rules = await this.rulesOf(live);
    return rules && this.afterStart(live, rules.absentAfterMin);
  }

  // เกณฑ์ของคาบนี้ (คาบสอบใช้ของคาบ คาบเรียนใช้ของวิชา) ไม่มีแถวคาบ = null
  private async rulesOf(live: LiveSession): Promise<Rules | null> {
    const row = await this.repo.sessionRules(live.id);
    return row ? rulesFor(row.session, row.course ?? DEFAULT_RULES) : null;
  }

  private afterStart(live: LiveSession, minutes: number | null): Date | null {
    return minutes === null ? null : new Date(live.startsAt.getTime() + minutes * MINUTE);
  }

  async acceptFrame(
    camera: CameraIdentity,
    file: UploadedImage | undefined,
  ): Promise<{ queued: true }> {
    if (camera.kind !== 'front') {
      throw new AppError(403, 'NOT_FRONT_CAMERA', 'กล้องนี้ไม่ใช่กล้องหน้าห้อง');
    }
    if (!file) throw new AppError(400, 'IMAGE_REQUIRED', 'ยังไม่ได้แนบรูป');
    if (!looksLike('image/jpeg', file.buffer)) {
      throw new AppError(400, 'UNSUPPORTED_IMAGE', 'ส่งได้เฉพาะรูป JPG');
    }

    const receivedAt = this.now();
    const live = await this.liveSessionFor(camera, receivedAt);
    if (!live) throw new AppError(409, 'NO_LIVE_SESSION', 'ตอนนี้ห้องนี้ไม่มีคาบ');
    if ((await this.queue.waiting()) > MAX_WAITING_FRAMES) {
      throw new AppError(429, 'BUSY', 'ภาพรอตรวจเยอะเกินไป ข้ามภาพนี้ไปก่อน');
    }

    await this.queue.add({
      sessionId: live.id,
      cameraId: camera.id,
      receivedAt: receivedAt.toISOString(),
      image: file.buffer.toString('base64'),
    });
    return { queued: true };
  }

  // บอร์ดหน้าห้องตรวจหน้ามาเองแล้ว เข้าคิวเดียวกับภาพ เวลาที่เห็นใช้เวลาที่ API รับ
  // (capturedAt ที่บอร์ดส่งมาไม่ใช้)
  // บอร์ดหมุนโซนส่ง frameId มาด้วย ได้ visit กลับ แล้วถามผลรายหน้าที่ /camera/results
  async acceptFaces(
    camera: CameraIdentity,
    body: unknown,
  ): Promise<{ queued: true; visit?: string[] }> {
    if (camera.kind !== 'front') {
      throw new AppError(403, 'NOT_FRONT_CAMERA', 'กล้องนี้ไม่ใช่กล้องหน้าห้อง');
    }
    const { result, frameId, preset, flags } = parseBoardFaces(body, this.config.boardFaceModel);
    this.logger.debug(`faces จากกล้อง ${camera.id} capturedAt=${readCapturedAt(body) ?? '-'}`);

    const receivedAt = this.now();
    const live = await this.liveSessionFor(camera, receivedAt);
    if (!live) throw new AppError(409, 'NO_LIVE_SESSION', 'ตอนนี้ห้องนี้ไม่มีคาบ');
    if ((await this.queue.waiting()) > MAX_WAITING_FRAMES) {
      throw new AppError(429, 'BUSY', 'ภาพรอตรวจเยอะเกินไป ข้ามภาพนี้ไปก่อน');
    }

    await this.queue.add({
      sessionId: live.id,
      cameraId: camera.id,
      receivedAt: receivedAt.toISOString(),
      result,
      // บอร์ดรุ่นเดิมไม่มี frameId งานหน้าตาเหมือนเดิม
      ...(frameId && { frameId, flags }),
      ...(preset && { preset }),
      ...(preset && (await this.isRestPreset(camera.id, preset)) && { atDoor: true as const }),
    });
    if (!frameId) return { queued: true };
    return { queued: true, visit: await this.zoneVisits.due(live.id, receivedAt) };
  }

  // preset พักคือมุมที่มองประตู ไม่ได้ตั้งไว้บอร์ดใช้โซนแรก
  private async isRestPreset(cameraId: string, preset: string): Promise<boolean> {
    const now = this.now().getTime();
    let hit = this.restPresets.get(cameraId);
    if (!hit || now - hit.loadedAt >= REST_PRESET_CACHE_MS) {
      try {
        const { restPreset, zones } = await this.repo.zones(cameraId);
        hit = { preset: restPreset ?? zones[0]?.widePreset ?? null, loadedAt: now };
        this.restPresets.set(cameraId, hit);
      } catch (error) {
        this.logger.warn(`อ่าน preset พักของกล้อง ${cameraId} ไม่ได้: ${String(error)}`);
      }
    }
    return hit?.preset === preset;
  }

  // ผลรายหน้าของเฟรมที่บอร์ดส่งมา null = ยังไม่ประมวลผล หรือไม่ใช่เฟรมของกล้องนี้
  async frameResults(
    camera: CameraIdentity,
    frameId: unknown,
  ): Promise<{ results: FaceResult[] | null; visit: string[] }> {
    if (camera.kind !== 'front') {
      throw new AppError(403, 'NOT_FRONT_CAMERA', 'กล้องนี้ไม่ใช่กล้องหน้าห้อง');
    }
    const id = parseFrameId(frameId);
    const now = this.now();
    const live = await this.liveSessionFor(camera, now);
    return {
      results: this.faceResults.get(camera.id, id),
      visit: live ? await this.zoneVisits.due(live.id, now) : [],
    };
  }

  // กล้องประตูส่งมาตอนมีคนข้ามเส้น เวลาออก/เข้าใช้เวลาเซิร์ฟเวอร์ตอนรับ
  // บอร์ดส่งซ้ำเมื่อไม่ได้คำตอบ crossingId เดิมใช้ผลเดิม ไม่จดรอบเพิ่ม (บอร์ดรุ่นเก่าไม่ส่งมา)
  async acceptDoorCrossing(
    camera: CameraIdentity,
    direction: string | undefined,
    files: UploadedImage[],
    at?: unknown,
    crossingId?: unknown,
  ): Promise<{ trip: TripResult | null }> {
    if (typeof crossingId !== 'string' || !UUID.test(crossingId)) {
      return this.recordCrossing(camera, direction, files, at);
    }
    const now = this.now().getTime();
    for (const [key, { startedAt }] of this.crossings) {
      if (now - startedAt >= CROSSING_KEEP_MS) this.crossings.delete(key);
    }
    const key = `${camera.id}:${crossingId}`;
    const known = this.crossings.get(key);
    if (known) return known.result;
    const result = this.recordCrossing(camera, direction, files, at);
    this.crossings.set(key, { result, startedAt: now });
    try {
      return await result;
    } catch (error) {
      // ยังไม่ได้จด ให้ส่งใหม่ได้
      this.crossings.delete(key);
      throw error;
    }
  }

  private async recordCrossing(
    camera: CameraIdentity,
    direction: string | undefined,
    files: UploadedImage[],
    at?: unknown,
  ): Promise<{ trip: TripResult | null }> {
    if (camera.kind !== 'door') {
      throw new AppError(403, 'NOT_DOOR_CAMERA', 'กล้องนี้ไม่ใช่กล้องประตู');
    }
    if (direction !== 'out' && direction !== 'in') {
      throw new AppError(400, 'BAD_DIRECTION', 'direction ต้องเป็น out หรือ in');
    }
    // รูปที่มากับ in ไม่ใช้ จึงไม่ตรวจ
    const images = direction === 'out' ? files : [];
    if (images.some((f) => !looksLike('image/jpeg', f.buffer))) {
      throw new AppError(400, 'UNSUPPORTED_IMAGE', 'ส่งได้เฉพาะรูป JPG');
    }

    const crossedAt = this.crossedAt(at);
    const live = await this.liveSessionFor(camera, crossedAt);
    if (!live) throw new AppError(409, 'NO_LIVE_SESSION', 'ตอนนี้ห้องนี้ไม่มีคาบ');

    if (direction === 'in') {
      this.doorEntries.add(live.id, crossedAt, live.endsAt);
      await this.requestVisits(live.id, crossedAt);
      return { trip: null };
    }
    const trip = await this.door.handleOut(
      live.id,
      images.map((f) => f.buffer),
      crossedAt,
    );
    return { trip };
  }

  // เวลาที่บอร์ดเห็นคนข้ามเส้น (ส่งช้าได้ตอนเน็ตหลุด) ใช้ได้ถ้าไม่เก่าเกิน 10 นาที
  // ไม่มี/อ่านไม่ได้/อนาคต (นาฬิกาบอร์ดเร็ว) ใช้เวลาที่ได้รับ
  private crossedAt(at: unknown): Date {
    const receivedAt = this.now();
    if (typeof at !== 'string') return receivedAt;
    const time = new Date(at);
    const age = receivedAt.getTime() - time.getTime();
    return age >= 0 && age <= DOOR_LATE_MAX_MS ? time : receivedAt;
  }

  // มีคนเข้าห้องขณะมีคนนอกห้อง ให้บอร์ดไปดูโซนล่าสุดของคนเหล่านั้น พังก็ไม่กระทบการจดเวลาเข้า
  private async requestVisits(sessionId: string, entryAt: Date) {
    try {
      const out = await this.openTrips.list(sessionId);
      if (out.length) this.zoneVisits.requestFromEntry(sessionId, entryAt, out);
    } catch (error) {
      this.logger.warn(`อ่านรอบนอกห้องตอนมีคนเข้าไม่ได้: ${String(error)}`);
    }
  }

  // ห้องที่มีกล้องภาพรวม กล้องภาพรวมส่งวิดีโอแทน บอร์ดหน้าห้อง (front) ไม่ส่ง
  private async sendsVideo(camera: CameraIdentity): Promise<boolean> {
    if (camera.kind !== 'front') return true;
    return !(await this.repo.roomHasOverview(camera.roomId));
  }

  private streamFor(camera: CameraIdentity, sessionId: string): CameraSession['stream'] {
    const { mediaTokenSecret, mediaServerSecret } = this.config;
    if (!mediaTokenSecret || !mediaServerSecret) return null;
    const path = cameraPath(camera.id);
    const token = signMediaToken(mediaTokenSecret, {
      sub: camera.id,
      path,
      act: 'publish',
      sid: sessionId,
      exp: this.now().getTime() + PUBLISH_TOKEN_MINUTES * MINUTE,
    });
    return {
      url: `${this.config.mediaRtspUrl}/${path}?token=${token}`,
      fps: VIDEO_FPS,
      bitrateKbps: VIDEO_BITRATE_KBPS,
    };
  }

  // คาบของห้องกล้องนี้ที่กล้องควรเปิดอยู่ (รวมช่วงเปิดก่อนเวลา)
  liveSessionFor(camera: CameraIdentity, now: Date) {
    const opensBy = new Date(now.getTime() + this.config.cameraOpenBeforeMin * MINUTE);
    return this.repo.liveSession(camera.roomId, opensBy, now);
  }
}
