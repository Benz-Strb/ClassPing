import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeAll, mount, run, startClock } from "../testing/screen";
import { forgetAll, recall } from "./memory";
import { useRemembered } from "./use-remembered";

const access = vi.hoisted(() => ({ id: "ครู ก" as string | undefined }));
vi.mock("@/components/web-access", () => ({ useWebUser: () => (access.id ? { id: access.id } : null) }));
beforeEach(() => { startClock(); forgetAll(); access.id = "ครู ก"; });
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const open = (key: string, options?: { maxAge?: number; keep?: boolean }) => mount((of: string) => useRemembered<string[]>(of, options), key);

it("กลับมาหน้าเดิมได้ค่าล่าสุดทันที แต่คนละบัญชีไม่เห็นของกัน", async () => {
  const first = await open("วิชา");
  expect(first.out.current[0]).toBeNull();
  await run(() => first.out.current[1](["CE360"]));
  await first.unmount();
  expect((await open("วิชา")).out.current[0]).toEqual(["CE360"]);
  access.id = "ครู ข";
  expect((await open("วิชา")).out.current[0]).toBeNull();
});

it("แก้จากค่าปัจจุบันได้ และล้างเป็นว่างได้", async () => {
  const { out } = await open("วิชา");
  await run(() => out.current[1]((before) => [...(before ?? []), "ก"]));
  await run(() => out.current[1]((before) => [...(before ?? []), "ข"]));
  expect(out.current[0]).toEqual(["ก", "ข"]);
  await run(() => out.current[1](null));
  expect(out.current[0]).toBeNull();
});

it("เปลี่ยนวิชาแล้วไม่โชว์ข้อมูลของวิชาเดิม วิชาที่เคยเปิดขึ้นทันที", async () => {
  const { out, update } = await open("a");
  await run(() => out.current[1](["ของ a"]));
  await update("b");
  expect(out.current[0]).toBeNull();
  await run(() => out.current[1]((before) => [...(before ?? ["เริ่มใหม่"]), "ของ b"]));
  expect(out.current[0]).toEqual(["เริ่มใหม่", "ของ b"]);
  await update("a");
  expect(out.current[0]).toEqual(["ของ a"]);
});

it("โหมด keep แสดงของเดิมไประหว่างรอ แต่ไม่จำว่าเป็นของหน้าใหม่", async () => {
  const { out, update } = await open("a", { keep: true });
  await run(() => out.current[1](["ของ a"]));
  await update("b");
  expect(out.current[0]).toEqual(["ของ a"]);
  expect(recall("ครู ก:b")).toBeNull();
  // แก้ต่อจากของเดิมไม่ได้ เพราะเป็นข้อมูลของอีกหน้า
  await run(() => out.current[1]((before) => [...(before ?? []), "ของ b"]));
  expect(out.current[0]).toEqual(["ของ b"]);
  expect(recall("ครู ก:b")).toEqual(["ของ b"]);
  await update("a");
  expect(out.current[0]).toEqual(["ของ a"]);
});

it("ของที่เก็บนานเกินกำหนดไม่เอามาแสดง", async () => {
  const first = await open("รูป", { maxAge: 1000 });
  await run(() => first.out.current[1](["ลิงก์"]));
  await first.unmount();
  vi.advanceTimersByTime(1000);
  const second = await open("รูป", { maxAge: 1000 });
  expect(second.out.current[0]).toEqual(["ลิงก์"]);
  await second.unmount();
  vi.advanceTimersByTime(1);
  expect((await open("รูป", { maxAge: 1000 })).out.current[0]).toBeNull();
});
