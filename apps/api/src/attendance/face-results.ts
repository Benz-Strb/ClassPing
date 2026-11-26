import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import type { Liveness } from './decide.js';

// ผลของหน้าหนึ่งในเฟรมจากบอร์ด ให้บอร์ดตัดสินว่าจะซูมไหม
// settled = มีแถวมา/สายในคาบแล้ว และไม่มีรอบนอกห้องเปิดอยู่
export interface FaceResult {
  kind: 'match' | 'review' | 'unknown';
  settled: boolean;
  liveness: Liveness;
}

export const MAX_FRAMES = 10;
export const RESULTS_TTL_MS = 60_000;

interface Entry {
  frameId: string;
  at: number;
  results: FaceResult[];
}

// ผลรายหน้าล่าสุดของแต่ละกล้อง ไม่เกิน 10 เฟรม 60 วินาที เก็บในหน่วยความจำ
// API รันเป็น process เดียว worker กับ controller จึงเห็นของชุดเดียวกัน
@Injectable()
export class FaceResults {
  private readonly cameras = new Map<string, Entry[]>();

  constructor(@Inject(CLOCK) private readonly now: Clock) {}

  put(cameraId: string, frameId: string, results: FaceResult[]): void {
    const now = this.now().getTime();
    this.dropExpired(now);
    const frames = (this.cameras.get(cameraId) ?? []).filter((e) => e.frameId !== frameId);
    frames.push({ frameId, at: now, results });
    if (frames.length > MAX_FRAMES) frames.splice(0, frames.length - MAX_FRAMES);
    this.cameras.set(cameraId, frames);
  }

  get(cameraId: string, frameId: string): FaceResult[] | null {
    this.dropExpired(this.now().getTime());
    return this.cameras.get(cameraId)?.find((e) => e.frameId === frameId)?.results ?? null;
  }

  private dropExpired(now: number) {
    for (const [cameraId, frames] of this.cameras) {
      const kept = frames.filter((e) => now - e.at <= RESULTS_TTL_MS);
      if (kept.length) this.cameras.set(cameraId, kept);
      else this.cameras.delete(cameraId);
    }
  }
}
