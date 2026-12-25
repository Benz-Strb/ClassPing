"use client";

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { asLang, LANG_COOKIE, translate, type Lang } from "./translate";

const YEAR_SECONDS = 365 * 24 * 60 * 60;
const COOKIE = new RegExp(`(?:^|; )${LANG_COOKIE}=(\\w+)`);

const fromCookie = () => asLang(COOKIE.exec(document.cookie)?.[1]);
const listeners = new Set<() => void>();
let current: Lang | null = null;
const getLang = () => (current ??= fromCookie());

function apply(lang: Lang) {
  if (lang === current) return;
  current = lang;
  document.documentElement.lang = lang;
  listeners.forEach((notify) => notify());
}
// แท็บอื่นเปลี่ยนภาษาไว้ กลับมาแล้วเปลี่ยนตาม
const onFocus = () => apply(fromCookie());

function subscribe(notify: () => void) {
  if (!listeners.size) window.addEventListener("focus", onFocus);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.removeEventListener("focus", onFocus);
  };
}

const InitialLang = createContext<Lang>("th");

// ภาษาจาก cookie ที่เซิร์ฟเวอร์อ่านได้ ทำให้วาดถูกภาษาตั้งแต่แรก
export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  return <InitialLang value={initial}>{children}</InitialLang>;
}

export function useLang() {
  const initial = useContext(InitialLang);
  return useSyncExternalStore(subscribe, getLang, () => initial);
}

export function useT() {
  const lang = useLang();
  return useCallback((text: string) => translate(text, lang), [lang]);
}

let latest: ViewTransition | null = null;

// ข้อความใหม่กวาดจากซ้ายไปขวาทับของเดิม เบราว์เซอร์ที่ทำไม่ได้หรือปิด motion ไว้จะเปลี่ยนทันที
export function setLang(lang: Lang) {
  if (lang === getLang()) return;
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply(lang);
  const { dataset } = document.documentElement;
  dataset.langMoving = "";
  const transition = document.startViewTransition(() => flushSync(() => apply(lang)));
  latest = transition;
  // กดซ้ำเร็วๆ รอบเก่าจะถูกข้าม ไม่ใช่ข้อผิดพลาด
  transition.ready.catch(() => {});
  void transition.finished.finally(() => { if (latest === transition) delete dataset.langMoving; });
}

// ข้อความในหน้าที่วาดจากเซิร์ฟเวอร์
export function Text({ children }: { children: string }) {
  return useT()(children);
}
