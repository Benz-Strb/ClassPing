import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../common/clock.js';
import { parseBody } from '../common/validate.js';
import type { AppUser } from '../users/users.service.js';
import { LANGS, noticeText, type Lang, type NoticeKind } from './notice-text.js';
import { NoticesRepo, TOPICS, type Topic } from './notices.repo.js';

export interface NoticeView {
  id: string;
  kind: NoticeKind;
  courseId: string | null;
  title: string;
  body: string;
  at: string;
  seen: boolean;
}

const seenSchema = z.object({ until: z.iso.datetime({ offset: true, error: 'เวลาไม่ถูกต้อง' }) });
const settingsSchema = z.object({ off: z.array(z.enum(TOPICS), { error: 'เลือกเรื่องไม่ถูกต้อง' }) });
const token = z
  .string({ error: 'ไม่พบรหัสเครื่อง' })
  .regex(/^Expo(nent)?PushToken\[[\w-]{10,100}\]$/, { error: 'รหัสเครื่องไม่ถูกต้อง' });
const deviceSchema = z.object({ token, language: z.enum(LANGS, { error: 'ภาษาไม่ถูกต้อง' }) });

@Injectable()
export class NoticesService {
  constructor(
    private readonly repo: NoticesRepo,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async list(user: AppUser, language: unknown): Promise<NoticeView[]> {
    const lang = LANGS.includes(language as Lang) ? (language as Lang) : 'th';
    return (await this.repo.list(user.id)).map(({ id, courseId, data, createdAt, seen }) => ({
      id,
      kind: data.kind,
      courseId,
      ...noticeText(data, lang),
      at: createdAt,
      seen,
    }));
  }

  async unread(user: AppUser): Promise<{ unread: boolean }> {
    return { unread: await this.repo.hasUnseen(user.id) };
  }

  async seen(user: AppUser, body: unknown): Promise<{ ok: true }> {
    const { until } = parseBody(seenSchema, body);
    await this.repo.markSeen(user.id, new Date(until), this.now());
    return { ok: true };
  }

  async settings(user: AppUser): Promise<{ off: Topic[] }> {
    return { off: await this.repo.offTopics(user.id) };
  }

  async saveSettings(user: AppUser, body: unknown): Promise<{ off: Topic[] }> {
    const chosen = new Set(parseBody(settingsSchema, body).off);
    const off = TOPICS.filter((topic) => chosen.has(topic));
    await this.repo.setOffTopics(user.id, off);
    return { off };
  }

  async setDevice(user: AppUser, body: unknown): Promise<{ ok: true }> {
    const device = parseBody(deviceSchema, body);
    await this.repo.setDevice(user.id, device.token, device.language);
    return { ok: true };
  }

  async removeDevice(user: AppUser, body: unknown): Promise<{ ok: true }> {
    await this.repo.removeDevice(user.id, parseBody(z.object({ token }), body).token);
    return { ok: true };
  }
}
