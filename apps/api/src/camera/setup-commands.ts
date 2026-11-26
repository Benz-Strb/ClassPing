import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { looksLike } from '../common/image-type.js';
import type { UploadedImage } from '../enrollment/enrollment.service.js';
import type { CameraIdentity } from './camera.repo.js';

// บอร์ดอยู่หลัง NAT ต่อเข้าไม่ได้ บอร์ดจึงมาถามงานเอง (ถี่เฉพาะตอนเปิดโหมดตั้งค่า)
export const SETUP_MS = 10 * 60_000;
// ส่งแล้วบอร์ดไม่ตอบในเวลานี้ ส่งให้อีกรอบ (บอร์ดอาจเริ่มใหม่กลางงาน)
export const REDELIVER_MS = 60_000;
// ไม่มีใครตอบเลยในเวลานี้ เลิกส่ง แอดมินเห็นเป็น expired
export const COMMAND_TTL_MS = 5 * 60_000;
// ภาพนิ่งมีหน้าคน เก็บแค่ในหน่วยความจำ ไม่ลงดิสก์/Storage
export const SNAPSHOT_TTL_MS = 5 * 60_000;
export const MAX_SNAPSHOTS = 20;
const MAX_PENDING = 20;
// คำสั่งที่จบแล้วเก็บไว้ให้หน้าแอดมินดูผลได้อีกพักหนึ่ง
const KEEP_FINISHED_MS = 5 * 60_000;

export type CommandType = 'presets' | 'goto' | 'snapshot';
export type CommandStatus = 'queued' | 'delivered' | 'done' | 'error' | 'expired';

export interface BoardCommand {
  id: string;
  type: CommandType;
  preset?: string;
  force?: true;
}

export interface CommandView {
  id: string;
  type: CommandType;
  preset: string | null;
  status: CommandStatus;
  error: string | null;
  createdAt: string;
}

export interface CameraPreset {
  token: string;
  name: string;
}

interface Command {
  id: string;
  type: CommandType;
  preset: string | null;
  force: boolean;
  status: CommandStatus;
  error: string | null;
  createdAt: number;
  deliveredAt: number | null;
  finishedAt: number | null;
}

interface Snapshot {
  jpeg: Buffer;
  at: number;
  timer: ReturnType<typeof setTimeout>;
}

interface CameraState {
  setupUntil: number;
  commands: Command[];
  presets: CameraPreset[] | null;
  presetsAt: number | null;
  snapshots: Map<string, Snapshot>;
}

const resultSchema = z.union([
  z.object({ ok: z.literal(false), error: z.string().trim().min(1).max(200) }),
  z.object({
    ok: z.literal(true),
    presets: z
      .array(z.object({ token: z.string().min(1).max(64), name: z.string().max(128) }))
      .max(300)
      .optional(),
  }),
]);

const badResult = () => new AppError(400, 'BAD_RESULT', 'ผลที่บอร์ดส่งมาไม่ถูกต้อง');

const isPending = (c: Command) => c.status === 'queued' || c.status === 'delivered';

// งานตั้งโซนระหว่างหน้าแอดมินกับบอร์ด ทั้งหมดอยู่ในหน่วยความจำ (API เป็น process เดียว)
@Injectable()
export class SetupCommands implements OnModuleDestroy {
  private readonly cameras = new Map<string, CameraState>();

  constructor(@Inject(CLOCK) private readonly now: Clock) {}

  onModuleDestroy() {
    for (const state of this.cameras.values()) {
      for (const shot of state.snapshots.values()) clearTimeout(shot.timer);
    }
    this.cameras.clear();
  }

  // ---- หน้าแอดมิน ----

  startSetup(cameraId: string): { setupUntil: string; commandId: string } {
    const state = this.state(cameraId);
    const now = this.ms();
    state.setupUntil = now + SETUP_MS;
    this.expire(state, now);
    const pending = state.commands.find((c) => c.type === 'presets' && isPending(c));
    const commandId = pending?.id ?? this.add(state, 'presets', null, false).id;
    return { setupUntil: new Date(state.setupUntil).toISOString(), commandId };
  }

  enqueue(cameraId: string, type: CommandType, preset: string | null, force: boolean): CommandView {
    const state = this.state(cameraId);
    // มีงานแล้วให้บอร์ดถามถี่ด้วย ไม่ต้องรอรอบ 30 วิ
    state.setupUntil = Math.max(state.setupUntil, this.ms() + SETUP_MS);
    return this.view(this.add(state, type, preset, force));
  }

  list(cameraId: string): CommandView[] {
    const state = this.cameras.get(cameraId);
    if (!state) return [];
    this.expire(state, this.ms());
    return state.commands.map((c) => this.view(c));
  }

  presets(cameraId: string): { presets: CameraPreset[] | null; reportedAt: string | null } {
    const state = this.cameras.get(cameraId);
    return {
      presets: state?.presets ?? null,
      reportedAt: state?.presetsAt ? new Date(state.presetsAt).toISOString() : null,
    };
  }

  snapshot(cameraId: string, preset: string): Buffer | null {
    const shot = this.cameras.get(cameraId)?.snapshots.get(preset);
    if (!shot) return null;
    if (this.ms() - shot.at >= SNAPSHOT_TTL_MS) {
      this.dropSnapshot(cameraId, preset);
      return null;
    }
    return shot.jpeg;
  }

  snapshotCount(cameraId: string): number {
    return this.cameras.get(cameraId)?.snapshots.size ?? 0;
  }

  // ---- บอร์ด ----

  poll(camera: CameraIdentity): { setup: boolean; commands: BoardCommand[] } {
    requireFront(camera);
    const state = this.cameras.get(camera.id);
    if (!state) return { setup: false, commands: [] };
    const now = this.ms();
    this.expire(state, now);
    const due = state.commands.filter(
      (c) =>
        c.status === 'queued' ||
        (c.status === 'delivered' && now - (c.deliveredAt ?? 0) >= REDELIVER_MS),
    );
    for (const c of due) {
      c.status = 'delivered';
      c.deliveredAt = now;
    }
    return {
      setup: now < state.setupUntil,
      commands: due.map((c) => ({
        id: c.id,
        type: c.type,
        ...(c.preset !== null && { preset: c.preset }),
        ...(c.force && { force: true as const }),
      })),
    };
  }

  // ผล: JSON {ok:true, presets?} / {ok:false, error} หรือรูป JPEG (field image) ของคำสั่ง snapshot
  ack(camera: CameraIdentity, id: string, body: unknown, file: UploadedImage | undefined): void {
    requireFront(camera);
    const state = this.cameras.get(camera.id);
    const now = this.ms();
    if (state) this.expire(state, now);
    const cmd = state?.commands.find((c) => c.id === id);
    if (!state || !cmd) throw new AppError(404, 'COMMAND_NOT_FOUND', 'ไม่พบคำสั่งนี้');
    if (cmd.status === 'expired') {
      throw new AppError(409, 'COMMAND_EXPIRED', 'คำสั่งนี้หมดเวลาแล้ว');
    }
    if (!isPending(cmd)) throw new AppError(409, 'COMMAND_DONE', 'คำสั่งนี้ได้ผลแล้ว');

    if (file) {
      if (cmd.type !== 'snapshot' || cmd.preset === null) throw badResult();
      if (!looksLike('image/jpeg', file.buffer)) {
        throw new AppError(400, 'UNSUPPORTED_IMAGE', 'ส่งได้เฉพาะรูป JPG');
      }
      this.putSnapshot(camera.id, state, cmd.preset, file.buffer, now);
      this.finish(cmd, now, null);
      return;
    }

    const parsed = resultSchema.safeParse(body);
    if (!parsed.success) throw badResult();
    const result = parsed.data;
    if (!result.ok) {
      this.finish(cmd, now, result.error);
      return;
    }
    if (cmd.type === 'snapshot') throw badResult();
    if (cmd.type === 'presets') {
      if (!result.presets) throw badResult();
      state.presets = result.presets;
      state.presetsAt = now;
    }
    this.finish(cmd, now, null);
  }

  // ---- ภายใน ----

  private ms() {
    return this.now().getTime();
  }

  private state(cameraId: string): CameraState {
    let state = this.cameras.get(cameraId);
    if (!state) {
      state = { setupUntil: 0, commands: [], presets: null, presetsAt: null, snapshots: new Map() };
      this.cameras.set(cameraId, state);
    }
    return state;
  }

  private add(
    state: CameraState,
    type: CommandType,
    preset: string | null,
    force: boolean,
  ): Command {
    const now = this.ms();
    this.expire(state, now);
    if (state.commands.filter(isPending).length >= MAX_PENDING) {
      throw new AppError(429, 'TOO_MANY_COMMANDS', 'มีคำสั่งรอบอร์ดอยู่มากเกินไป รอสักครู่');
    }
    const cmd: Command = {
      id: randomUUID(),
      type,
      preset,
      force,
      status: 'queued',
      error: null,
      createdAt: now,
      deliveredAt: null,
      finishedAt: null,
    };
    state.commands.push(cmd);
    return cmd;
  }

  private finish(cmd: Command, now: number, error: string | null) {
    cmd.status = error === null ? 'done' : 'error';
    cmd.error = error;
    cmd.finishedAt = now;
  }

  // หมดเวลา -> expired · จบไปนานแล้ว -> ลบ
  private expire(state: CameraState, now: number) {
    for (const c of state.commands) {
      if (isPending(c) && now - c.createdAt >= COMMAND_TTL_MS) {
        c.status = 'expired';
        c.finishedAt = now;
      }
    }
    state.commands = state.commands.filter(
      (c) => isPending(c) || now - (c.finishedAt ?? now) < KEEP_FINISHED_MS,
    );
  }

  private putSnapshot(
    cameraId: string,
    state: CameraState,
    preset: string,
    jpeg: Buffer,
    now: number,
  ) {
    this.dropSnapshot(cameraId, preset);
    while (state.snapshots.size >= MAX_SNAPSHOTS) {
      const oldest = [...state.snapshots.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      this.dropSnapshot(cameraId, oldest[0]);
    }
    // ลบเองเมื่อครบเวลา แม้ไม่มีใครมาขอดู ภาพจะได้ไม่ค้างในหน่วยความจำ
    const timer = setTimeout(() => this.dropSnapshot(cameraId, preset), SNAPSHOT_TTL_MS);
    timer.unref?.();
    state.snapshots.set(preset, { jpeg: Buffer.from(jpeg), at: now, timer });
  }

  private dropSnapshot(cameraId: string, preset: string) {
    const snapshots = this.cameras.get(cameraId)?.snapshots;
    const shot = snapshots?.get(preset);
    if (!shot) return;
    clearTimeout(shot.timer);
    snapshots?.delete(preset);
  }

  private view(c: Command): CommandView {
    return {
      id: c.id,
      type: c.type,
      preset: c.preset,
      status: c.status,
      error: c.error,
      createdAt: new Date(c.createdAt).toISOString(),
    };
  }
}

function requireFront(camera: CameraIdentity) {
  if (camera.kind !== 'front') {
    throw new AppError(403, 'NOT_FRONT_CAMERA', 'กล้องนี้ไม่ใช่กล้องหน้าห้อง');
  }
}
