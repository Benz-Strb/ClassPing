"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { addDays, bangkokDate } from "@/lib/time";
import type { SessionView } from "@/lib/types";

// API ให้ช่วงละไม่เกิน 31 วัน และเปิดคาบล่วงหน้า 7 วัน
const BACK_DAYS = 24;
const AHEAD_DAYS = 6;
// ปิดเทอมไม่มีคาบ ย้อนข้ามได้ไม่เกินเท่านี้
const MAX_EMPTY = 4;

export function useCourseSessions(courseId: string) {
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  const [done, setDone] = useState(false);
  const oldest = useRef("");

  useEffect(() => {
    let stopped = false;
    const today = bangkokDate(new Date());
    oldest.current = addDays(today, -BACK_DAYS);
    apiFetch<SessionView[]>(`/courses/${courseId}/sessions?from=${oldest.current}&to=${addDays(today, AHEAD_DAYS)}`)
      .then((rows) => { if (!stopped) setSessions([...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt))); })
      .catch((cause: unknown) => { if (!stopped) setError(cause); });
    return () => { stopped = true; };
  }, [courseId, revision]);

  // คืนคาบก่อนหน้าที่เจอ ไม่มีแล้วคืน null
  const loadEarlier = useCallback(async () => {
    for (let index = 0; index < MAX_EMPTY; index += 1) {
      const to = addDays(oldest.current, -1);
      const from = addDays(to, -30);
      const rows = [...await apiFetch<SessionView[]>(`/courses/${courseId}/sessions?from=${from}&to=${to}`)].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      oldest.current = from;
      if (rows.length) {
        setSessions((current) => [...rows, ...(current ?? [])]);
        return rows[rows.length - 1];
      }
    }
    setDone(true);
    return null;
  }, [courseId]);

  return { sessions, error, loadEarlier, noEarlier: done, retry: () => { setError(null); setSessions(null); setRevision((value) => value + 1); } };
}

// คาบที่ควรเปิดก่อน: กำลังเรียน แล้วคาบล่าสุดที่จบ แล้วคาบถัดไป
export function defaultSession(sessions: SessionView[]): SessionView | null {
  const active = sessions.filter((session) => !session.cancelled);
  return active.find((session) => session.status === "live")
    ?? active.findLast((session) => session.status === "ended")
    ?? active[0]
    ?? sessions[0]
    ?? null;
}
