"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { addDays, bangkokDate } from "@/lib/time";
import type { SessionView } from "@/lib/types";

// API ให้ช่วงละไม่เกิน 31 วัน และเปิดคาบล่วงหน้า 7 วัน
const BACK_DAYS = 24;
const AHEAD_DAYS = 6;
// ปิดเทอมไม่มีคาบ ย้อนข้ามได้ไม่เกินเท่านี้
const MAX_EMPTY = 4;

interface Earlier { rows: SessionView[]; from: string; done: boolean }

export function useCourseSessions(courseId: string) {
  const [recent, setRecent] = useRemembered<SessionView[]>(`sessions:${courseId}`);
  const [today] = useState(() => bangkokDate(new Date()));
  // เปลี่ยนคาบแล้วหน้าถูกสร้างใหม่ จำคาบเก่าที่ค้นมาแล้วไว้ด้วย ไม่งั้นย้อนต่อไม่ได้
  const [earlier, setEarlier] = useRemembered<Earlier>(`sessions-earlier:${courseId}:${today}`);
  const sessions = useMemo(() => recent && [...(earlier?.rows ?? []), ...recent], [earlier, recent]);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  const recentFrom = addDays(today, -BACK_DAYS);

  useEffect(() => {
    let stopped = false;
    apiGet<SessionView[]>(`/courses/${courseId}/sessions?from=${recentFrom}&to=${addDays(today, AHEAD_DAYS)}`)
      .then((rows) => { if (!stopped) setRecent([...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt))); })
      .catch((cause: unknown) => { if (!stopped) setError(cause); });
    return () => { stopped = true; };
  }, [courseId, revision, today, recentFrom, setRecent]);

  // คืนคาบก่อนหน้าที่เจอ ไม่มีแล้วคืน null
  const loadEarlier = useCallback(async () => {
    let oldest = earlier?.from ?? recentFrom;
    for (let index = 0; index < MAX_EMPTY; index += 1) {
      const to = addDays(oldest, -1);
      const from = addDays(to, -30);
      const rows = [...await apiGet<SessionView[]>(`/courses/${courseId}/sessions?from=${from}&to=${to}`)].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      oldest = from;
      if (rows.length) {
        setEarlier((current) => ({ rows: [...rows, ...(current?.rows ?? [])], from, done: false }));
        return rows[rows.length - 1];
      }
    }
    setEarlier((current) => ({ rows: current?.rows ?? [], from: oldest, done: true }));
    return null;
  }, [courseId, earlier, recentFrom, setEarlier]);

  return { sessions, error, loadEarlier, noEarlier: earlier?.done ?? false, retry: () => { setError(null); setRevision((value) => value + 1); } };
}

// คาบที่ควรเปิดก่อน: กำลังเรียน แล้วคาบล่าสุดที่จบ แล้วคาบถัดไป
export function defaultSession(sessions: SessionView[]): SessionView | null {
  const active = sessions.filter((session) => !session.cancelled);
  // ดูจากเวลา รายการที่จำไว้อาจบอกสถานะเก่า
  const now = Date.now();
  return active.find((session) => Date.parse(session.startsAt) <= now && now < Date.parse(session.endsAt))
    ?? active.findLast((session) => Date.parse(session.endsAt) <= now)
    ?? active[0]
    ?? sessions[0]
    ?? null;
}
