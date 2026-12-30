import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeAll, mount, run, startClock, wait } from "../testing/screen";
import { useAutoRefresh } from "./use-auto-refresh";

let page: EventTarget & { visibilityState: string };
beforeEach(() => {
  startClock();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", page);
});
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });
type Props = { refresh: () => Promise<unknown>; enabled?: boolean };
const open = (refresh: Props["refresh"], enabled?: boolean) => mount(({ refresh, enabled }: Props) => useAutoRefresh(refresh, 1000, enabled), { refresh, enabled } as Props);
const turnTo = (state: string) => run(() => { page.visibilityState = state; page.dispatchEvent(new Event("visibilitychange")); });

it("พับแท็บไว้ไม่ดึงข้อมูล กลับมาแล้วดึงทันที ปิดหน้าแล้วหยุด", async () => {
  const refresh = vi.fn(async () => undefined);
  const { unmount } = await open(refresh);
  await wait(3000);
  expect(refresh).toHaveBeenCalledTimes(3);
  await turnTo("hidden");
  await wait(5000);
  expect(refresh).toHaveBeenCalledTimes(3);
  await turnTo("visible");
  expect(refresh).toHaveBeenCalledTimes(4);
  await unmount();
  await turnTo("visible");
  await wait(5000);
  expect(refresh).toHaveBeenCalledTimes(4);
});

it("รอบก่อนยังไม่เสร็จไม่ยิงซ้อน พลาดแล้วลองใหม่รอบถัดไป", async () => {
  let fail: (cause: Error) => void = () => undefined;
  const refresh = vi.fn(() => new Promise((_, reject) => { fail = reject; }));
  await open(refresh);
  await wait(5000);
  expect(refresh).toHaveBeenCalledTimes(1);
  await run(() => fail(new Error("เน็ตหลุด")));
  await wait(1000);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("ปิดไว้ไม่ดึง เปิดแล้วเริ่มดึงด้วยคำสั่งล่าสุด", async () => {
  const [old, latest] = [vi.fn(async () => undefined), vi.fn(async () => undefined)];
  const { update } = await open(old, false);
  await wait(5000);
  await turnTo("visible");
  expect(old).not.toHaveBeenCalled();
  await update({ refresh: old, enabled: true });
  await update({ refresh: latest, enabled: true });
  await wait(1000);
  expect([old.mock.calls.length, latest.mock.calls.length]).toEqual([0, 1]);
});
