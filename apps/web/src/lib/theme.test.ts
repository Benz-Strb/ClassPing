import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeAll, mount, run, startClock } from "../testing/screen";

const store = new Map<string, string>();
let root: { dataset: Record<string, string>; style: { setProperty: (name: string, value: string) => void } };
let sizes: Record<string, string>;
let still: boolean;
let page: Record<string, unknown>;
const button = { getBoundingClientRect: () => ({ left: 900, top: 20, width: 40, height: 40 }) } as unknown as Element;
beforeEach(() => {
  startClock();
  vi.resetModules();
  store.clear();
  sizes = {};
  still = false;
  root = { dataset: {}, style: { setProperty: (name, value) => { sizes[name] = value; } } };
  page = { documentElement: root };
  const bus = new EventTarget();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", {
    addEventListener: bus.addEventListener.bind(bus), removeEventListener: bus.removeEventListener.bind(bus), dispatchEvent: bus.dispatchEvent.bind(bus),
    matchMedia: () => ({ matches: still }),
  });
  vi.stubGlobal("innerWidth", 1000);
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("localStorage", { setItem: (key: string, value: string) => store.set(key, value) });
});
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const otherTab = (key: string, newValue: string) => window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));

it("สลับแล้วหน้าเปลี่ยนทันทีและจำไว้ใช้ครั้งหน้า", async () => {
  const { setDarkMode, useDarkMode } = await import("./theme");
  const { out } = await mount(() => useDarkMode(), null);
  expect(out.current).toBe(false);
  await run(() => setDarkMode(true, button));
  expect([out.current, root.dataset.theme, store.get("classping:theme")]).toEqual([true, "dark", "dark"]);
  await run(() => setDarkMode(false, button));
  expect([out.current, root.dataset.theme, store.get("classping:theme")]).toEqual([false, undefined, "light"]);
});

it("สลับจากอีกแท็บ แท็บนี้เปลี่ยนตาม ค่าอื่นที่เปลี่ยนไม่เกี่ยว ปิดหน้าแล้วเลิกฟัง", async () => {
  const { useDarkMode } = await import("./theme");
  const { out, unmount } = await mount(() => useDarkMode(), null);
  await run(() => otherTab("อย่างอื่น", "dark"));
  expect(out.current).toBe(false);
  await run(() => otherTab("classping:theme", "dark"));
  expect([out.current, root.dataset.theme]).toEqual([true, "dark"]);
  await unmount();
  otherTab("classping:theme", "light");
  expect(root.dataset.theme).toBe("dark");
});

it("เบราว์เซอร์ไม่ให้เก็บข้อมูลก็ยังสลับได้", async () => {
  vi.stubGlobal("localStorage", { setItem: () => { throw new Error("ปิดไว้"); } });
  (await import("./theme")).setDarkMode(true, button);
  expect(root.dataset.theme).toBe("dark");
});

it("แผ่ออกจากกลางปุ่มจนถึงมุมไกลสุด กดซ้ำเร็ว ๆ รอบเก่าจบไม่ตัดรอบใหม่", async () => {
  const finish: (() => void)[] = [];
  page.startViewTransition = (change: () => void) => {
    change();
    return { ready: Promise.reject(new Error("ข้าม")), finished: new Promise<void>((done) => finish.push(done)) };
  };
  const { setDarkMode } = await import("./theme");
  setDarkMode(true, button);
  expect(sizes).toEqual({ "--theme-x": "920px", "--theme-y": "40px", "--theme-reach": `${Math.hypot(920, 760)}px` });
  setDarkMode(false, button);
  finish[0]();
  await vi.advanceTimersByTimeAsync(0);
  expect(root.dataset).toEqual({ themeMoving: "" });
  finish[1]();
  await vi.advanceTimersByTimeAsync(0);
  expect(root.dataset).toEqual({});
});

it("ปิดการเคลื่อนไหวไว้ สลับทันทีไม่เล่นแอนิเมชัน", async () => {
  still = true;
  page.startViewTransition = vi.fn();
  (await import("./theme")).setDarkMode(true, button);
  expect(page.startViewTransition).not.toHaveBeenCalled();
  expect(root.dataset).toEqual({ theme: "dark" });
});
