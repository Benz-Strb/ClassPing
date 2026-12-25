import { useSyncExternalStore } from 'react';
import { navigationFor } from './navigation.ts';
import type { Role } from './types.ts';

const KEY = 'classping:origins';
const CHANGED = 'classping:origins-changed';

interface Origins {
  // หน้าล่าสุดก่อนเข้ารายละเอียดรายวิชา และก่อนเข้าหน้ากล้องของคาบ
  course: string | null;
  live: string | null;
}
export interface BackLink { href: string; label: string }

const COURSE_PAGE = /^\/courses\/[^/]+/;
const LIVE_PAGE = /^\/live\/[^/]+/;

// หน้ารายละเอียดไม่นับเป็นต้นทางของกันเอง ไม่งั้นกดกลับแล้ววนไปมา
export function nextOrigins(origins: Origins, pathname: string): Origins {
  if (LIVE_PAGE.test(pathname)) return origins;
  if (COURSE_PAGE.test(pathname)) return { ...origins, live: pathname };
  return { course: pathname, live: pathname };
}

// กลับไปหน้าที่เข้ามา เปิดลิงก์มาตรงๆ หรือเป็นหน้าของบัญชีอื่น กลับไปหน้ารายการ
export function backTo(origin: string | null, role: Role | null, fallback: BackLink): BackLink {
  if (!origin) return fallback;
  if (COURSE_PAGE.test(origin)) return { href: origin, label: 'รายวิชา' };
  if (origin === fallback.href) return fallback;
  if (origin === '/') return role === 'teacher' ? { href: '/', label: 'หน้าหลัก' } : fallback;
  const page = navigationFor(role).findLast((link) => link.href !== '/' && (origin === link.href || origin.startsWith(`${link.href}/`)));
  return page ? { href: origin, label: page.label } : fallback;
}

const read = () => {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
};
const parse = (saved: string | null): Origins => {
  try { return { course: null, live: null, ...JSON.parse(saved ?? '{}') }; } catch { return { course: null, live: null }; }
};

export function recordPage(pathname: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(nextOrigins(parse(read()), pathname)));
    window.dispatchEvent(new Event(CHANGED));
  } catch { /* เก็บไม่ได้ก็กลับไปหน้ารายการ */ }
}

const subscribe = (update: () => void) => {
  window.addEventListener(CHANGED, update);
  return () => window.removeEventListener(CHANGED, update);
};

export function useBack(area: keyof Origins, role: Role | null, fallback: BackLink): BackLink {
  const saved = useSyncExternalStore(subscribe, read, () => null);
  return backTo(parse(saved)[area], role, fallback);
}
