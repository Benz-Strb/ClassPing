"use client";

import { useSyncExternalStore } from "react";

const KEY = "classping:theme";
const CHANGED = "classping:theme-changed";

const isDark = () => document.documentElement.dataset.theme === "dark";
const apply = (dark: boolean) => {
  if (dark) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
};

function subscribe(notify: () => void) {
  // สลับจากอีกแท็บ ให้แท็บนี้เปลี่ยนตาม
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    apply(event.newValue === "dark");
    notify();
  };
  window.addEventListener(CHANGED, notify);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener("storage", fromOtherTab);
  };
}

export const useDarkMode = () => useSyncExternalStore(subscribe, isDark, () => false);

let latest: ViewTransition | null = null;

// เปิดโหมดมืดแล้วแผ่ออกเป็นวงจากปุ่มที่กด ปิดแล้วหดกลับ เบราว์เซอร์ที่ทำไม่ได้หรือปิด motion ไว้จะสลับทันที
export function setDarkMode(dark: boolean, from: Element) {
  // เบราว์เซอร์ที่ปิดการเก็บข้อมูลยังสลับได้ แต่เปิดใหม่จะกลับเป็นโหมดสว่าง
  try { localStorage.setItem(KEY, dark ? "dark" : "light"); } catch {}
  const change = () => {
    apply(dark);
    window.dispatchEvent(new Event(CHANGED));
  };
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const { style, dataset } = document.documentElement;
  style.setProperty("--theme-x", `${x}px`);
  style.setProperty("--theme-y", `${y}px`);
  style.setProperty("--theme-reach", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
  dataset.themeMoving = "";
  const transition = document.startViewTransition(change);
  latest = transition;
  // กดซ้ำเร็วๆ รอบเก่าจะถูกข้าม ไม่ใช่ข้อผิดพลาด
  transition.ready.catch(() => {});
  void transition.finished.finally(() => { if (latest === transition) delete dataset.themeMoving; });
}
