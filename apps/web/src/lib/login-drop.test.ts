import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type DropParts, findTarget, playEnter, playLeave, playReturn, reach, RETURN_KEY, RETURN_SCRIPT, returningFrom } from "./login-drop";

type Played = { part: string; frames: Record<string, unknown>[]; duration: number; delay: number; direction?: string; iterations?: number; cancelled: boolean };
let played: Played[];
let targets: Element[];
let root: { dataset: Record<string, string>; style: Map<string, string> & { getPropertyValue?: (name: string) => string; setProperty?: (name: string, value: string) => void } };
const store = new Map<string, string>();

// ชิ้นส่วนที่เล่นแอนิเมชันตามเวลาในเทสต์
function part(name: string) {
  return {
    name, style: { setProperty() {} },
    animate(frames: Keyframe[], { duration = 0, delay = 0, direction, iterations }: KeyframeAnimationOptions) {
      const one: Played = { part: name, frames: frames as Record<string, unknown>[], duration: Number(duration), delay, direction, iterations, cancelled: false };
      played.push(one);
      let stop: (cause: Error) => void = () => {};
      const finished = new Promise<void>((done, fail) => {
        stop = fail;
        if (iterations !== Infinity) setTimeout(done, Number(duration) + delay);
      });
      return { finished, cancel() { one.cancelled = true; stop(new DOMException("ปิดฉาก", "AbortError")); } };
    },
  } as unknown as HTMLElement;
}
const parts = () => Object.fromEntries(["cover", "backdrop", "across", "up", "ball", "skin", "logo", "wave"].map((name) => [name, part(name)])) as DropParts;
const avatar = (left: number, top: number, width = 40) => Object.assign(part("รูปโปรไฟล์"), { getBoundingClientRect: () => ({ left, top, width, height: width }) }) as unknown as Element;
const last = (name: string) => played.filter((one) => one.part === name).at(-1)!;
const end = (name: string) => last(name).frames.at(-1)!.transform;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T09:00:00+07:00"), toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  played = [];
  targets = [];
  store.clear();
  const style = new Map<string, string>();
  root = { dataset: {}, style: Object.assign(style, { getPropertyValue: (name: string) => style.get(name) ?? "", setProperty: (name: string, value: string) => { style.set(name, value); } }) };
  vi.stubGlobal("document", { documentElement: root, querySelectorAll: () => targets });
  vi.stubGlobal("innerWidth", 1000);
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) });
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 16));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("วงแตกออกคลุมถึงมุมไกลสุด", () => {
  expect(reach({ x: 0, y: 0 }, 300, 400)).toBe(500);
  expect(reach({ x: 300, y: 400 }, 300, 400)).toBe(500);
});

it("พุ่งไปที่รูปโปรไฟล์ที่เห็นอยู่จริง ข้ามตัวที่ซ่อนหรืออยู่นอกจอ", () => {
  expect(findTarget()).toBeNull();
  const shown = avatar(900, 20);
  targets = [avatar(100, 100, 0), avatar(-60, 20), avatar(1000, 20), avatar(100, -60), avatar(100, 800), shown];
  expect(findTarget()).toEqual({ element: shown, at: { x: 920, y: 40 } });
});

it("เข้าสู่ระบบ: คลุมจอก่อนเปลี่ยนหน้า รอหน้าใหม่พร้อม แล้วพุ่งไปแตกออกที่รูปโปรไฟล์", async () => {
  const steps: string[] = [];
  let arrive: () => void = () => {};
  void playEnter(parts(), new AbortController().signal, {
    logo: { x: 500, y: 300, size: 104 }, arrived: new Promise((ok) => { arrive = ok; }), onCovered: () => steps.push("คลุมมิด"), onMask: (on) => steps.push(`เปิดช่อง ${on}`),
  }).then(() => steps.push("จบ"));
  await vi.advanceTimersByTimeAsync(349);
  expect(steps).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(steps).toEqual(["คลุมมิด"]);
  // หน้าใหม่ยังไม่มา ลอยรออยู่ที่เดิม
  await vi.advanceTimersByTimeAsync(5000);
  expect([end("across"), end("up"), last("skin").iterations]).toEqual(["translateX(500px)", "translateY(300px)", Infinity]);
  targets = [avatar(900, 20)];
  arrive();
  await vi.advanceTimersByTimeAsync(0);
  expect([end("across"), end("up")]).toEqual(["translateX(920px)", "translateY(40px)"]);
  await vi.advanceTimersByTimeAsync(480 + 90);
  expect(steps).toEqual(["คลุมมิด", "เปิดช่อง true"]);
  expect(last("รูปโปรไฟล์").duration).toBe(480);
  const hole = last("cover").frames.map((frame) => frame["--burst"]);
  expect(hole).toEqual(["0px", `${Math.ceil(Math.hypot(920, 760)) + 2}px`]);
  expect(last("wave").frames.at(-1)!.clipPath).toBe(`circle(${Math.ceil(Math.hypot(920, 760))}px at 920px 40px)`);
  await vi.advanceTimersByTimeAsync(800);
  expect(steps.at(-1)).toBe("จบ");
});

it("หารูปโปรไฟล์ไม่เจอใน 1.5 วินาที แตกออกตรงที่เดิม ไม่ค้าง", async () => {
  const finished = vi.fn();
  void playEnter(parts(), new AbortController().signal, { logo: { x: 500, y: 300, size: 52 }, arrived: Promise.resolve(), onCovered() {}, onMask() {} }).then(finished);
  await vi.advanceTimersByTimeAsync(320 + 1400);
  expect(played.some((one) => one.part === "wave")).toBe(false);
  await vi.advanceTimersByTimeAsync(200 + 90);
  expect(last("wave").frames.at(-1)!.clipPath).toMatch(/at 500px 300px\)$/);
  await vi.advanceTimersByTimeAsync(800);
  expect(finished).toHaveBeenCalled();
});

it("ปิดฉากกลางคัน ทุกชิ้นหยุดและไม่เล่นต่อ", async () => {
  const stop = new AbortController();
  const failed = vi.fn();
  const covered = vi.fn();
  void playEnter(parts(), stop.signal, { logo: { x: 500, y: 300, size: 52 }, arrived: Promise.resolve(), onCovered: covered, onMask() {} }).catch(failed);
  await vi.advanceTimersByTimeAsync(100);
  stop.abort();
  const count = played.length;
  await vi.advanceTimersByTimeAsync(5000);
  expect(failed).toHaveBeenCalled();
  expect(covered).not.toHaveBeenCalled();
  expect(played).toHaveLength(count);
  expect(played.every((one) => one.cancelled || one.duration === 1)).toBe(true);
});

it("ออกจากระบบ: หุบเข้าที่รูปโปรไฟล์ แล้วฝากจุดไว้ให้หน้าเข้าสู่ระบบ", async () => {
  const masks: boolean[] = [];
  const finished = vi.fn();
  void playLeave(parts(), new AbortController().signal, { from: { x: 920, y: 40 }, onMask: (on) => masks.push(on) }).then(finished);
  const far = Math.ceil(Math.hypot(920, 760));
  expect(last("wave").frames.map((frame) => frame.clipPath)).toEqual([`circle(${far}px at 920px 40px)`, expect.stringMatching(/^circle\(18\.7\d*px at 920px 40px\)$/)]);
  expect(last("cover").frames.map((frame) => frame["--burst"])).toEqual([`${far + 2}px`, "0px"]);
  await vi.advanceTimersByTimeAsync(569);
  expect(masks).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect([masks, store.size]).toEqual([[false], 0]);
  await vi.advanceTimersByTimeAsync(120);
  expect(finished).toHaveBeenCalled();
  expect(JSON.parse(store.get(RETURN_KEY)!)).toEqual({ x: 920, y: 40, at: Date.now() });
});

it("หน้าเข้าสู่ระบบรับช่วงต่อจากจุดเดิม ใช้ได้ครั้งเดียว ไม่เกิน 10 วินาที", () => {
  const boot = (pathname: string, age: number) => {
    root.dataset = {};
    store.set(RETURN_KEY, JSON.stringify({ x: 920, y: 40, at: Date.now() - age }));
    vi.stubGlobal("location", { pathname });
    new Function(RETURN_SCRIPT)();
    expect(store.size).toBe(0);
    return returningFrom();
  };
  expect(boot("/login", 9999)).toEqual({ x: 920, y: 40 });
  expect(boot("/login", 10_000)).toBeNull();
  expect(boot("/", 0)).toBeNull();
});

it("กลับถึงหน้าเข้าสู่ระบบ: หยดน้ำพุ่งไปที่โลโก้แล้วกลายเป็นโลโก้", async () => {
  const finished = vi.fn();
  void playReturn(parts(), new AbortController().signal, { from: { x: 920, y: 40 }, logo: { x: 500, y: 300, size: 104 } }).then(finished);
  expect(root.dataset.returning).toBe("fly");
  expect([end("across"), end("up")]).toEqual(["translateX(500px)", "translateY(300px)"]);
  await vi.advanceTimersByTimeAsync(480);
  expect(root.dataset.returning).toBe("land");
  expect(last("ball")).toMatchObject({ direction: "reverse", frames: [{ transform: "scale(2)", opacity: 0 }, {}, { opacity: 1 }] });
  await vi.advanceTimersByTimeAsync(419);
  expect(finished).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(finished).toHaveBeenCalled();
});
