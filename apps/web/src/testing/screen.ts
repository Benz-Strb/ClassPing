import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

// รันโค้ดของหน้าโดยไม่ต้องเปิดเบราว์เซอร์ React เป็นตัวจริง มีแค่ที่วาดที่เป็นของปลอม
function stage() {
  const page = { nodeType: 9, addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: { HTMLIFrameElement: class {} } };
  const place = { nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: page, textContent: "", firstChild: null, lastChild: null, addEventListener() {}, removeEventListener() {} };
  return place as unknown as HTMLElement;
}

const opened = new Set<Root>();
export const closeAll = () => { act(() => opened.forEach((root) => root.unmount())); opened.clear(); };

// เวลาในเทสต์เดินเอง เรียกก่อนทุกเทสต์
export function startClock(now = "2026-12-24T09:00:00+07:00") {
  vi.useFakeTimers({ now: new Date(now) });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // React ถามหา window ตอนวาด ใช้ตัวเดียวกับของเทสต์
  if (typeof window === "undefined") vi.stubGlobal("window", globalThis);
}

export const run = (change: () => unknown) => act(async () => { await change(); });
export const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

export async function mount<P, T>(hook: (props: P) => T, props: P) {
  const out = {} as { current: T };
  let root: Root;
  const Screen = ({ of }: { of: P }) => { out.current = hook(of); return null; };
  const draw = (next: P) => root.render(createElement(Screen, { of: next }));
  await act(async () => { root = createRoot(stage()); opened.add(root); draw(props); });
  return {
    out,
    update: (next: P) => act(async () => draw(next)),
    unmount: () => act(async () => { root.unmount(); opened.delete(root); }),
  };
}
