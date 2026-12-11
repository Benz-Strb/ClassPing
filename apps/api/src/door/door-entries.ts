import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';

// เวลาที่กล้องประตูเห็นคนเดินเข้าห้อง ไว้เสนอเป็นเวลากลับให้อาจารย์
// เก็บในหน่วยความจำ หายตอน restart ได้ และลืมคาบที่จบแล้ว 24 ชั่วโมง
// (อาจารย์อาจมาระบุรอบหลังเลิกคาบ แล้วใช้เวลาเข้าเป็นค่าเริ่มต้น)
const KEEP_AFTER_END_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class DoorEntries {
  private readonly sessions = new Map<string, { endsAt: Date; times: Date[] }>();
  // ขาเข้าที่ปิดรอบไปแล้ว จำเป็นตัว ไม่ใช่ตามเวลา (สองคนเข้าพร้อมกันได้เวลาเดียวกัน)
  private readonly used = new WeakSet<Date>();

  constructor(@Inject(CLOCK) private readonly now: Clock) {}

  add(sessionId: string, at: Date, endsAt: Date): void {
    this.forgetEnded();
    const entry = this.sessions.get(sessionId) ?? { endsAt, times: [] };
    entry.times.push(at);
    this.sessions.set(sessionId, entry);
  }

  // เวลาเข้าที่อยู่ในช่วง from ถึง to (รวมปลายทั้งสอง) เรียงจากเก่าไปใหม่
  between(sessionId: string, from: Date, to: Date): Date[] {
    this.forgetEnded();
    return (this.sessions.get(sessionId)?.times ?? [])
      .filter((t) => t >= from && t <= to)
      .sort((a, b) => a.getTime() - b.getTime());
  }

  // คนเดินเข้า 1 ครั้งเป็นของคนเดียว at ต้องเป็นตัวที่ได้จาก between/unused
  use(at: Date): void {
    this.used.add(at);
  }

  unused(sessionId: string, from: Date, to: Date): Date[] {
    return this.between(sessionId, from, to).filter((t) => !this.used.has(t));
  }

  private forgetEnded() {
    const now = this.now().getTime();
    for (const [sessionId, entry] of this.sessions) {
      if (entry.endsAt.getTime() + KEEP_AFTER_END_MS <= now) this.sessions.delete(sessionId);
    }
  }
}
