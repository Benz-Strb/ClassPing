import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeAll, mount, run, startClock } from "../testing/screen";
import { useFoldList } from "./fold-list";

const motion = vi.hoisted(() => ({ still: false }));
vi.mock("./popover", () => ({ reducedMotion: () => motion.still }));
type Move = { from: string; to: string; fill: string; onfinish?: () => void; cancel: () => void; cancelled: boolean };
let moves: Move[];
let rows: number;
// แถวละ 40 รายการเริ่มที่ 100 ของจอ
const box = {
  get offsetHeight() { return rows * 40; },
  getBoundingClientRect: () => ({ top: 100 }),
  querySelector: () => null,
  get children() { return Array.from({ length: rows }, (_, index) => ({ getBoundingClientRect: () => ({ top: 100 + index * 40 }) })); },
  animate([a, b]: { height: string }[], { fill }: { fill: string }) {
    const move: Move = { from: a.height, to: b.height, fill, cancelled: false, cancel() { this.cancelled = true; } };
    moves.push(move);
    return move;
  },
  getAnimations: () => moves.filter((move) => !move.cancelled),
};
const open = (total: number) => mount((limit: number) => {
  const list = useFoldList<HTMLElement>(limit);
  // React ใส่ตัวจริงให้ตอนวาด ที่นี่ใส่เอง จำนวนแถวตามที่หน้าจะแสดง
  (list.box as { current: unknown }).current = box;
  rows = Math.min(total, list.limit ?? total);
  return list;
}, 3);
beforeEach(() => { startClock(); moves = []; motion.still = false; });
afterEach(() => { closeAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("กดดูทั้งหมด ความสูงไล่จากเดิมไปถึงครบทุกแถว", async () => {
  const { out } = await open(8);
  expect([out.current.open, out.current.limit]).toEqual([false, 3]);
  await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([true, undefined]);
  expect(moves.map(({ from, to }) => [from, to])).toEqual([["120px", "320px"]]);
});

it("กดย่อ แถวที่เกินยังอยู่จนพับเสร็จแล้วค่อยหาย", async () => {
  const { out } = await open(8);
  await run(() => out.current.toggle());
  await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([false, undefined]);
  expect(moves[0].cancelled).toBe(true);
  expect(moves[1]).toMatchObject({ from: "320px", to: "120px", fill: "forwards" });
  await run(() => moves[1].onfinish?.());
  expect(out.current.limit).toBe(3);
  expect(moves[1].cancelled).toBe(true);
});

it("กดขยายกลับทั้งที่ยังย่อไม่เสร็จ แถวไม่หาย", async () => {
  const { out } = await open(8);
  for (let press = 0; press < 3; press += 1) await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([true, undefined]);
  expect(moves[1].cancelled).toBe(true);
  expect(moves[2]).toMatchObject({ to: "320px", fill: "none" });
});

it("ปิดการเคลื่อนไหวไว้ เปลี่ยนทันที", async () => {
  motion.still = true;
  const { out } = await open(8);
  await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([true, undefined]);
  await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([false, 3]);
});

it("แถวไม่เกินที่ย่อไว้ กดย่อแล้วกลับมาเหมือนเดิมเลย", async () => {
  const { out } = await open(3);
  await run(() => out.current.toggle());
  await run(() => out.current.toggle());
  expect([out.current.open, out.current.limit]).toEqual([false, 3]);
});
