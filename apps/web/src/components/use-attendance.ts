"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch, apiGet } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { PHOTO_LINK_MS } from "@/lib/memory";
import { useRemembered } from "@/lib/use-remembered";
import type { RosterEntry, SessionAttendance } from "@/lib/types";
import type { ReviewAction } from "./review-card";
import type { TripResult } from "./trip-dialog";

const POLL_MS = 5000;
// คาบจบแล้วไม่ดึงถี่ แต่ดึงเป็นระยะให้ URL รูปไม่หมดอายุ (อายุ 10 นาที)
const IDLE_POLL_MS = 4 * 60 * 1000;
// รูปโหลดไม่ได้ (URL หมดอายุ) ดึงใหม่ได้อย่างมากทุก 30 วินาที
const IMAGE_RELOAD_MS = 30_000;

// ผลเช็กชื่อของคาบเดียว ดึงใหม่เรื่อย ๆ และรับคำสั่งแก้
export function useAttendance(sessionId: string) {
  const router = useRouter();
  const [data, setData] = useRemembered<SessionAttendance>(`attendance:${sessionId}`, { maxAge: PHOTO_LINK_MS });
  // error จากการกดแก้ กับ error จากการดึงข้อมูลเป็นรอบ แยกกันเพื่อให้รอบที่สำเร็จล้างได้เฉพาะอย่างหลัง
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // นับตอนเริ่มและตอนจบการกดแก้ ผลจากรอบดึงข้อมูลที่เริ่มก่อนการแก้เสร็จจะไม่ถูกใช้
  const edits = useRef(0);
  // 403 คือไม่มีสิทธิ์ดูคาบนี้ ลองใหม่ก็ไม่หาย
  const forbidden = useRef(false);
  const lastImageReload = useRef(0);
  const base = `/sessions/${sessionId}/attendance`;
  const tripBase = `/sessions/${sessionId}/trips`;

  const load = useCallback(() => {
    const startedAt = edits.current;
    return apiFetch<SessionAttendance>(base)
      .then((next) => {
        if (edits.current === startedAt) {
          setData(next);
          setPollError(null);
        }
        return next;
      })
      .catch(async (e: unknown) => {
        if (e instanceof ApiError && e.status === 403) forbidden.current = true;
        setPollError(await handleApiError(e, router));
        return null;
      });
  }, [base, router, setData]);

  // ดึงใหม่เรื่อย ๆ จนคาบจบ (กล้องเริ่มก่อนเวลาคาบ) แท็บที่ซ่อนอยู่ข้ามรอบนั้นไป
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      let ended = false;
      if (document.visibilityState === "visible") {
        const next = await load();
        ended = next?.session.status === "ended";
      }
      if (!stopped && !forbidden.current) timer = setTimeout(tick, ended ? IDLE_POLL_MS : POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [load]);

  // คืนข้อความ error ให้ผู้เรียกเลือกที่แสดงเอง (ออกจากระบบแล้ว error เป็น null)
  async function run(path: string, method: string, body?: unknown): Promise<TripResult> {
    edits.current += 1;
    setBusy(true);
    let result: TripResult;
    // 409 (NOT_PENDING, PENDING_REVIEW) คือข้อมูลบนจอเก่า แสดงข้อความแล้วดึงใหม่
    let stale = false;
    try {
      const init = body === undefined ? { method } : { method, body: JSON.stringify(body) };
      setData(await apiFetch<SessionAttendance>(path, init));
      result = { ok: true, error: null };
    } catch (e) {
      stale = e instanceof ApiError && e.status === 409;
      result = { ok: false, error: await handleApiError(e, router) };
    }
    edits.current += 1;
    setBusy(false);
    if (stale) void load();
    return result;
  }

  // รูปโหลดไม่ได้มักเพราะ URL หมดอายุ (เปิดหน้าทิ้งไว้) ดึงข้อมูลใหม่ให้ได้ URL ใหม่
  function reloadImages() {
    const now = Date.now();
    if (now - lastImageReload.current < IMAGE_RELOAD_MS) return;
    lastImageReload.current = now;
    void load();
  }

  async function send(path: string, method: string, body?: unknown) {
    setError(null);
    const result = await run(path, method, body);
    if (!result.ok) setError(result.error);
  }

  return {
    data,
    error: error ?? pollError,
    busy,
    reloadImages,
    setStatus: (code: string, status: string) => send(`${base}/${code}`, "PATCH", { status }),
    review: (code: string, action: ReviewAction) => send(`${base}/${code}/review`, "POST", action),
    reviewTrip: (tripId: string, action: ReviewAction) => run(`${tripBase}/${tripId}/review`, "POST", action),
    saveTrip: (tripId: string, backAt: string) => run(`${tripBase}/${tripId}`, "PATCH", { backAt }),
    deleteTrip: (tripId: string) => run(`${tripBase}/${tripId}`, "DELETE"),
  };
}

export type AttendanceControl = ReturnType<typeof useAttendance>;

// รูปที่ลงทะเบียนไว้ ใช้เทียบตอนตรวจใบหน้า โหลดเมื่อมีคนให้ตรวจ และโหลดใหม่ก่อน URL หมดอายุ
const FACES_MS = 8 * 60 * 1000;
export function useRegisteredFaces(courseId: string | null | undefined, needed: boolean): Record<string, string> {
  const [faces, setFaces] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!courseId || !needed) return;
    let stopped = false;
    const load = () => apiGet<RosterEntry[]>(`/courses/${courseId}/students`)
      .then((rows) => {
        if (!stopped) setFaces(Object.fromEntries(rows.flatMap((row) => (row.faceImageUrl ? [[row.studentCode, row.faceImageUrl]] : []))));
      })
      .catch(() => {});
    void load();
    const timer = setInterval(() => void load(), FACES_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [courseId, needed]);
  return faces;
}
