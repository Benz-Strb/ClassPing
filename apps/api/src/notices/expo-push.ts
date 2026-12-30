import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import type { NoticeKind } from './notice-text.js';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  // วินาที เกินนี้มือถือยังไม่เปิดเครื่องก็ไม่ต้องส่งแล้ว
  ttl: number;
  // แอปใช้เปิดหน้าที่เกี่ยวข้องเมื่อกดข้อความ
  data: { id: string; kind: NoticeKind; courseId: string | null };
}

// gone = ถอนแอปไปแล้ว failed = ลองใหม่ได้
export type Outcome = 'ok' | 'gone' | 'failed';

interface Result {
  status: 'ok' | 'error';
  id?: string;
  details?: { error?: string };
}

const URL = 'https://exp.host/--/api/v2/push';
const TIMEOUT_MS = 15_000;
// Expo ให้ถามผลหลังส่งไปแล้ว 15 นาที และถามได้ครั้งละ 1000
const RESULT_AFTER_MS = 15 * 60_000;
const RESULTS = 1000;
const MIXED_APPS = 'PUSH_TOO_MANY_EXPERIENCE_IDS';

class ExpoError extends Error {
  constructor(readonly code: string) {
    super(`Expo ไม่รับ: ${code}`);
  }
}

@Injectable()
export class ExpoPush {
  private readonly logger = new Logger(ExpoPush.name);
  // ปิดเซิร์ฟเวอร์แล้วหายไปก็ได้ ส่งครั้งหน้าจะรู้เอง
  private tickets: { id: string; token: string; at: number }[] = [];

  constructor(@Inject(CLOCK) private readonly now: Clock) {}

  // ครั้งละไม่เกิน 100 ข้อความ คืนผลตามลำดับที่ส่ง
  async send(messages: PushMessage[]): Promise<Outcome[]> {
    try {
      return await this.sendOnce(messages);
    } catch (error) {
      // มีเครื่องจากแอปอื่นปนมา Expo ไม่รับทั้งชุด แบ่งครึ่งไปจนแยกออกจากกัน
      if (!(error instanceof ExpoError) || error.code !== MIXED_APPS || messages.length < 2) throw error;
      const half = Math.ceil(messages.length / 2);
      const results: Outcome[] = [];
      for (const part of [messages.slice(0, half), messages.slice(half)]) {
        results.push(...(await this.send(part).catch(() => part.map((): Outcome => 'failed'))));
      }
      return results;
    }
  }

  private async sendOnce(messages: PushMessage[]): Promise<Outcome[]> {
    const { data } = await this.post<{ data?: Result[] }>('send', messages.map((message) => ({
      ...message, sound: 'default', priority: 'high', channelId: 'default',
    })));
    if (!Array.isArray(data) || data.length !== messages.length) throw new Error('Expo ตอบไม่ครบ');
    const at = this.now().getTime();
    data.forEach(({ id }, n) => { if (id) this.tickets.push({ id, token: messages[n].to, at }); });
    return this.outcomes(data);
  }

  // Google เพิ่งบอกทีหลังว่าเครื่องไหนถอนแอปไปแล้ว
  async deadTokens(): Promise<string[]> {
    const due = this.now().getTime() - RESULT_AFTER_MS;
    const ready = this.tickets.filter(({ at }) => at <= due).slice(0, RESULTS);
    if (!ready.length) return [];
    this.tickets = this.tickets.filter((ticket) => !ready.includes(ticket));
    try {
      const { data = {} } = await this.post<{ data?: Record<string, Result> }>('getReceipts', { ids: ready.map(({ id }) => id) });
      const known = ready.filter(({ id }) => data[id]);
      const results = this.outcomes(known.map(({ id }) => data[id]));
      return known.filter((_, n) => results[n] === 'gone').map(({ token }) => token);
    } catch (error) {
      this.logger.warn(`ถามผลการส่งแจ้งเตือนไม่สำเร็จ: ${String(error)}`);
      return [];
    }
  }

  private outcomes(results: Result[]): Outcome[] {
    const problems = new Map<string, number>();
    const outcomes = results.map(({ status, details }): Outcome => {
      if (status !== 'error') return 'ok';
      const reason = details?.error ?? 'ไม่ทราบสาเหตุ';
      if (reason === 'DeviceNotRegistered') return 'gone';
      problems.set(reason, (problems.get(reason) ?? 0) + 1);
      return 'failed';
    });
    // ข้อความจาก Expo มีเลขเครื่องอยู่ เขียนแค่รหัส
    for (const [reason, count] of problems) this.logger.warn(`ส่งแจ้งเตือนไม่ได้ ${count} เครื่อง: ${reason}`);
    return outcomes;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${URL}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const reply = (await res.json().catch(() => null)) as (T & { errors?: { code?: string }[] }) | null;
    if (!res.ok || !reply || reply.errors?.length) throw new ExpoError(reply?.errors?.[0]?.code ?? `ตอบ ${res.status}`);
    return reply;
  }
}
