import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import type { FaceFlags } from '../camera/faces-body.js';
import type { DetectResult } from '../face/face.client.js';

export const FRAMES_QUEUE_NAME = 'frames';

// หนึ่งเฟรมจากกล้องหน้าห้อง receivedAt คือเวลาที่ API รับ ใช้เป็นเวลาที่เห็นหน้า
// image = ภาพให้ face service ตรวจ, result = บอร์ดตรวจหน้ามาแล้ว
// บอร์ดหมุนโซนส่ง frameId (เก็บผลรายหน้าให้บอร์ดถาม), preset และป้ายต่อหน้าตามลำดับหน้า
// atDoor = ถ่ายตอนมองประตู อาจเห็นคนที่ยืนอยู่นอกห้อง
export type FrameJob = {
  sessionId: string;
  cameraId: string;
  receivedAt: string;
} & (
  | { image: string }
  | {
      result: DetectResult;
      frameId?: string;
      preset?: string;
      atDoor?: true;
      flags?: FaceFlags[];
    }
);

export interface FrameQueue {
  add(job: FrameJob): Promise<void>;
  waiting(): Promise<number>;
}

export const FRAME_QUEUE = Symbol('FRAME_QUEUE');

export function redisConnection(config: AppConfig) {
  return {
    host: config.redisHost,
    port: config.redisPort,
    // Redis ล่มหรือหลุดกลางทางให้ error ทันที ไม่ค้างรอจนกล้องส่งภาพถัดไป
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
  };
}

const unavailable = () =>
  new AppError(503, 'QUEUE_UNAVAILABLE', 'ระบบคิวภาพใช้งานไม่ได้ตอนนี้ ลองใหม่อีกครั้ง');

@Injectable()
export class BullFrameQueue implements FrameQueue, OnModuleDestroy {
  private readonly logger = new Logger(BullFrameQueue.name);
  private readonly queue: Queue<FrameJob>;
  // ก่อนต่อ Redis ได้ครั้งแรก BullMQ จะรอไปเรื่อย ๆ ไม่ error คำขอจากกล้องจะค้าง
  private connected = false;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.queue = new Queue<FrameJob>(FRAMES_QUEUE_NAME, {
      connection: redisConnection(config),
      // BullMQ ถามรุ่นของ Redis ครั้งเดียวตอนเริ่ม ถ้าสายหลุดตอนนั้นจะใช้คิวไม่ได้จนกว่าจะเปิด API ใหม่
      skipVersionCheck: true,
      // งานที่พังก็ไม่เก็บไว้ เพราะในงานมีภาพทั้งห้อง
      defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
    });
    // ไม่ให้ error ของ connection ทำ API ล้ม
    this.queue.on('error', (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue.waitUntilReady().then(
      () => (this.connected = true),
      () => undefined,
    );
  }

  async add(job: FrameJob): Promise<void> {
    if (!this.connected) throw unavailable();
    try {
      await this.queue.add('frame', job);
    } catch (error) {
      this.logger.warn(`เพิ่มภาพเข้าคิวไม่ได้: ${String(error)}`);
      throw unavailable();
    }
  }

  async waiting(): Promise<number> {
    if (!this.connected) throw unavailable();
    try {
      return await this.queue.getWaitingCount();
    } catch (error) {
      this.logger.warn(`อ่านคิวไม่ได้: ${String(error)}`);
      throw unavailable();
    }
  }

  async onModuleDestroy() {
    await this.queue.close();
  }
}
