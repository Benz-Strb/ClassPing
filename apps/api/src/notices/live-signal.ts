import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

const TIMEOUT_MS = 5_000;

// บอกแอปที่เปิดอยู่ว่ามีเรื่องใหม่ผ่านช่องส่งสดของ Supabase ไม่มีเนื้อหาไปด้วย แอปมาขอเองทาง API
@Injectable()
export class LiveSignal {
  private readonly logger = new Logger(LiveSignal.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  // ไม่ throw ส่งไม่ถึงก็ยังเห็นตอนเปิดหน้าใหม่
  async tell(userIds: string[]): Promise<void> {
    const people = [...new Set(userIds)];
    if (!people.length) return;
    try {
      const res = await fetch(`${this.config.supabaseUrl}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: this.config.supabaseServiceRoleKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: people.map((id) => ({ topic: `notices-${id}`, event: 'new', payload: {} })) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Supabase ตอบ ${res.status}`);
    } catch (error) {
      this.logger.warn(`บอกแอปที่เปิดอยู่ ${people.length} คนไม่สำเร็จ: ${String(error)}`);
    }
  }
}
