import { dayOf, shortDate } from './agenda';
import { apiGet, apiQuiet } from './api';
import { recall, reuse } from './memory';
import type { Lang } from './translate';

const KINDS = ['checkin', 'leave', 'class', 'exam', 'exam_tomorrow'] as const;
export type NoticeKind = (typeof KINDS)[number];
export type Topic = 'checkin' | 'leave' | 'class' | 'exam';

export interface Notice {
  id: string;
  kind: NoticeKind;
  courseId: string | null;
  title: string;
  body: string;
  at: string;
  seen: boolean;
}
export type Tapped = Pick<Notice, 'kind' | 'courseId'>;

// กดแล้วไปหน้าที่ดูเรื่องนั้นได้ มี id คือหน้ารายวิชา
export function placeOf({ kind, courseId }: Tapped): 'home' | 'leave' | { id: string } {
  if (kind === 'leave') return 'leave';
  return kind === 'class' || !courseId ? 'home' : { id: courseId };
}

// ข้อมูลที่ติดมากับข้อความ เรื่องที่แอปรุ่นนี้ยังไม่รู้จักคืน null
export function readTap(data: unknown): Tapped | null {
  const { kind, courseId } = (data ?? {}) as Record<string, unknown>;
  if (!KINDS.includes(kind as NoticeKind)) return null;
  return { kind: kind as NoticeKind, courseId: typeof courseId === 'string' ? courseId : null };
}

export function byDay(notices: Notice[], now: number): { title: string; items: Notice[] }[] {
  const today = dayOf(now);
  const yesterday = dayOf(now - 86_400_000);
  const days: { day: string; title: string; items: Notice[] }[] = [];
  for (const notice of notices) {
    const day = dayOf(Date.parse(notice.at));
    if (days.at(-1)?.day !== day) days.push({ day, title: day === today ? 'วันนี้' : day === yesterday ? 'เมื่อวาน' : shortDate(day), items: [] });
    days.at(-1)!.items.push(notice);
  }
  return days.map(({ title, items }) => ({ title, items }));
}

export const UNREAD = '/me/notices/unread';
export const listPath = (lang: Lang) => `/me/notices?lang=${lang}`;
const TOPICS_PATH = '/me/notices/settings';

// เปลี่ยนได้ตลอดเวลา ต้องถามใหม่ทุกครั้ง
export const checkUnread = () => apiGet<{ unread: boolean }>(UNREAD, 0).then(() => undefined, () => undefined);
export const loadNotices = (lang: Lang) => apiGet<Notice[]>(listPath(lang), 0);

export async function markSeen(notices: Notice[], lang: Lang) {
  if (!notices.some(({ seen }) => !seen)) return;
  try {
    // เรื่องที่เข้ามาหลังโหลดรายการยังไม่เห็น จึงบอกแค่ถึงเรื่องบนสุด
    await apiQuiet('/me/notices/seen', { method: 'POST', body: JSON.stringify({ until: notices[0].at }) });
  } catch { return; }
  await reuse(listPath(lang), 0, async () => notices.map(notice => ({ ...notice, seen: true })));
  await checkUnread();
}

// ค่าล่าสุดที่เคยโหลด เข้าหน้าตั้งค่าอีกครั้งจะได้ไม่ต้องรอ
export const recallTopics = () => recall<{ off: Topic[] }>(TOPICS_PATH)?.off;
export const loadTopics = () => apiGet<{ off: Topic[] }>(TOPICS_PATH).then(({ off }) => off);

// กดหลายสวิตช์ติดกันต้องถึงเซิร์ฟเวอร์ตามลำดับที่กด
let saving: Promise<unknown> = Promise.resolve();
export function saveTopics(off: Topic[]): Promise<void> {
  const job = saving.then(async () => {
    const saved = await apiQuiet<{ off: Topic[] }>(TOPICS_PATH, { method: 'PUT', body: JSON.stringify({ off }) });
    await reuse(TOPICS_PATH, 0, async () => saved);
  });
  saving = job.catch(() => undefined);
  return job;
}
