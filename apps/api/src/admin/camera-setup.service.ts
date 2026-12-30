import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { inTurn } from '../common/in-turn.js';
import { parseBody } from '../common/validate.js';
import {
  CAMERA_REPO,
  type CameraIdentity,
  type CameraRepo,
  type CameraZones,
} from '../camera/camera.repo.js';
import { CameraService } from '../camera/camera.service.js';
import { SetupCommands, type CameraPreset, type CommandView } from '../camera/setup-commands.js';
import { ADMIN_REPO, type AdminRepo } from './admin.repo.js';

export const MAX_ZONES = 12;
export const MAX_ZOOMS = 8;

const uuid = z.uuid({ error: 'รหัสกล้องไม่ถูกต้อง' });
const preset = z
  .string({ error: 'กรุณาเลือก preset' })
  .trim()
  .min(1, { error: 'กรุณาเลือก preset' })
  .max(64, { error: 'ชื่อ preset ยาวเกิน 64 ตัว' });
const name = z
  .string({ error: 'กรุณาใส่ชื่อ' })
  .trim()
  .min(1, { error: 'กรุณาใส่ชื่อ' })
  .max(64, { error: 'ชื่อยาวเกิน 64 ตัว' });
const unit = z.number({ error: 'กรอบต้องเป็นตัวเลข' }).min(0).max(1);
const rectError = 'กรอบต้องอยู่ในภาพ (0–1) และมุมซ้ายบนต้องอยู่ก่อนมุมขวาล่าง';
const rect = z
  .object({ x1: unit, y1: unit, x2: unit, y2: unit }, { error: rectError })
  .refine((r) => r.x1 < r.x2 && r.y1 < r.y2, { error: rectError });
const zonesSchema = z.object({
  restPreset: preset.nullable().default(null),
  zones: z
    .array(
      z.object({
        name,
        widePreset: preset,
        zooms: z
          .array(z.object({ name, preset, rect }))
          .max(MAX_ZOOMS, { error: `ซูมได้ไม่เกิน ${MAX_ZOOMS} จุดต่อโซน` })
          .default([]),
      }),
    )
    .max(MAX_ZONES, { error: `ตั้งได้ไม่เกิน ${MAX_ZONES} โซน` }),
});
const commandSchema = z.object({
  preset,
  force: z.boolean({ error: 'force ต้องเป็น true หรือ false' }).optional(),
});

// หน้าแอดมินตั้งโซนของกล้องเช็คชื่อ (front) สั่งบอร์ดผ่าน SetupCommands
@Injectable()
export class CameraSetupService {
  // บันทึกโซนคือลบชุดเก่าแล้วใส่ชุดใหม่ สองคนกดพร้อมกันจะลบของกันเอง
  private readonly inTurn = inTurn();

  constructor(
    @Inject(CAMERA_REPO) private readonly cameras: CameraRepo,
    @Inject(ADMIN_REPO) private readonly repo: AdminRepo,
    private readonly commandStore: SetupCommands,
    private readonly cameraService: CameraService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async zones(cameraId: string): Promise<CameraZones> {
    const camera = await this.front(cameraId);
    return this.cameras.zones(camera.id);
  }

  // แทนทั้งชุด บอร์ดเคยส่งรายชื่อ preset แล้ว ทุก preset ที่ใช้ต้องมีในกล้อง
  async saveZones(cameraId: string, body: unknown): Promise<CameraZones> {
    const camera = await this.front(cameraId);
    const next: CameraZones = parseBody(zonesSchema, body);
    const used = [
      ...(next.restPreset === null ? [] : [next.restPreset]),
      ...next.zones.flatMap((z) => [z.widePreset, ...z.zooms.map((p) => p.preset)]),
    ];
    this.checkPresets(camera.id, used);
    await this.inTurn(() => this.repo.replaceZones(camera.id, next));
    return next;
  }

  async startSetup(cameraId: string): Promise<{ setupUntil: string; commandId: string }> {
    const camera = await this.front(cameraId);
    return this.commandStore.startSetup(camera.id);
  }

  async presets(
    cameraId: string,
  ): Promise<{ presets: CameraPreset[] | null; reportedAt: string | null }> {
    const camera = await this.front(cameraId);
    return this.commandStore.presets(camera.id);
  }

  async commands(cameraId: string): Promise<CommandView[]> {
    const camera = await this.front(cameraId);
    return this.commandStore.list(camera.id);
  }

  goto(cameraId: string, body: unknown): Promise<CommandView> {
    return this.move(cameraId, 'goto', body);
  }

  snapshot(cameraId: string, body: unknown): Promise<CommandView> {
    return this.move(cameraId, 'snapshot', body);
  }

  async snapshotImage(cameraId: string, query: unknown): Promise<Buffer> {
    const camera = await this.front(cameraId);
    const token = parseBody(preset, query);
    const jpeg = this.commandStore.snapshot(camera.id, token);
    if (!jpeg) {
      throw new AppError(404, 'NO_SNAPSHOT', 'ยังไม่มีภาพของ preset นี้ หรือภาพหมดอายุแล้ว');
    }
    return jpeg;
  }

  private async move(
    cameraId: string,
    type: 'goto' | 'snapshot',
    body: unknown,
  ): Promise<CommandView> {
    const camera = await this.front(cameraId);
    const input = parseBody(commandSchema, body ?? {});
    this.checkPresets(camera.id, [input.preset]);
    const force = input.force === true;
    if (!force && (await this.patrolling(camera))) {
      throw new AppError(
        409,
        'PATROL_ACTIVE',
        'กล้องกำลังหมุนเช็กชื่อในคาบนี้ ถ้าจะสั่งจริงให้ยืนยันอีกครั้ง',
      );
    }
    return this.commandStore.enqueue(camera.id, type, input.preset, force);
  }

  // ช่วงหมุนเช็คชื่อ = คาบที่กล้องเปิดอยู่ ก่อนเกณฑ์ขาด (ไม่มีเกณฑ์ขาด = ทั้งคาบ)
  private async patrolling(camera: CameraIdentity): Promise<boolean> {
    const now = this.now();
    const live = await this.cameraService.liveSessionFor(camera, now);
    if (!live) return false;
    const until = await this.cameraService.checkinUntil(live);
    return until === null || now < until;
  }

  private checkPresets(cameraId: string, used: string[]) {
    const known = this.commandStore.presets(cameraId).presets;
    if (!known) return;
    const tokens = new Set(known.map((p) => p.token));
    const missing = [...new Set(used.filter((p) => !tokens.has(p)))];
    if (missing.length) {
      throw new AppError(400, 'UNKNOWN_PRESET', `กล้องไม่มี preset ${missing.join(', ')}`);
    }
  }

  private async front(cameraId: string): Promise<CameraIdentity> {
    const id = parseBody(uuid, cameraId);
    const camera = await this.cameras.findById(id);
    if (!camera) throw new AppError(404, 'CAMERA_NOT_FOUND', 'ไม่พบกล้องนี้');
    if (camera.kind !== 'front') {
      throw new AppError(409, 'NOT_FRONT_CAMERA', 'ตั้งโซนได้เฉพาะกล้องเช็กชื่อ (front)');
    }
    return camera;
  }
}
