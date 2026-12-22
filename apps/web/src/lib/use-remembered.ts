"use client";

import { useCallback, useEffect, useState } from "react";
import { useWebUser } from "@/components/web-access";
import { recall, remember } from "./memory";

type Next<T> = T | null | ((current: T | null) => T | null);

// เหมือน useState แต่กลับมาหน้าเดิมแล้วได้ค่าล่าสุดทันที แยกตามผู้ใช้
// keep: เปลี่ยน key แล้วยังแสดงค่าของ key เดิมไประหว่างรอ
export function useRemembered<T>(key: string, { maxAge, keep = false }: { maxAge?: number; keep?: boolean } = {}) {
  const user = useWebUser()?.id ?? "";
  const full = `${user}:${key}`;
  const [state, setState] = useState(() => ({ key: full, value: recall<T>(full, maxAge), own: true }));

  if (state.key !== full) {
    const value = recall<T>(full, maxAge);
    setState({ key: full, value: value ?? (keep ? state.value : null), own: value !== null || !keep });
  }

  useEffect(() => {
    if (state.own && state.value !== null) remember(state.key, state.value);
  }, [state]);

  const set = useCallback((next: Next<T>) => {
    setState((current) => {
      const base = current.key === full && current.own ? current.value : null;
      return { key: full, value: typeof next === "function" ? (next as (value: T | null) => T | null)(base) : next, own: true };
    });
  }, [full]);

  return [state.value, set] as const;
}
