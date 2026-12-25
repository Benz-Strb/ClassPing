// ฉากหยดน้ำ เข้าสู่ระบบ: โลโก้กลายเป็นหยดน้ำ พุ่งไปที่รูปโปรไฟล์ แล้วแตกออกเป็นหน้าเว็บ
// ออกจากระบบ: ย้อนกลับ หน้าเว็บหุบเป็นหยดน้ำที่รูปโปรไฟล์ แล้วพุ่งกลับไปเป็นโลโก้
export type Point = { x: number; y: number };
export type Logo = Point & { size: number };

export const DROP_SIZE = 52;
export const LOGIN_TARGET = "data-login-target";
// จุดที่หยดน้ำค้างอยู่ก่อนโหลดหน้าเข้าสู่ระบบใหม่ สคริปต์ใน layout อ่านต่อ
export const RETURN_KEY = "classping:login-drop";
const FIND_LIMIT_MS = 1500;
const FLY_MS = 480;
const MORPH_MS = 320;
const SMALL = 0.72;
const BURST = "cubic-bezier(.3, .55, .2, 1)";
const GATHER = "cubic-bezier(.6, 0, .75, .6)";

// วางก่อนวาดหน้า หยดน้ำจะได้อยู่ที่เดิมตั้งแต่เฟรมแรกของหน้าใหม่ ค้างเกิน 10 วินาทีถือว่าไม่ใช่รอบนี้
export const RETURN_SCRIPT = `try{const k="${RETURN_KEY}",v=JSON.parse(sessionStorage.getItem(k));sessionStorage.removeItem(k);if(v&&location.pathname==="/login"&&Date.now()-v.at<1e4){const e=document.documentElement;e.dataset.returning="wait";e.style.setProperty("--drop-x",v.x+"px");e.style.setProperty("--drop-y",v.y+"px")}}catch{}`;

// รัศมีที่คลุมถึงมุมที่ไกลที่สุดของจอ
export const reach = ({ x, y }: Point, width: number, height: number) =>
  Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y)));

export function centreOf(element: Element): Logo {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, size: box.width };
}

export function findTarget(): { element: Element; at: Point } | null {
  for (const element of document.querySelectorAll(`[${LOGIN_TARGET}]`)) {
    const { x, y, size } = centreOf(element);
    if (size && x > 0 && x < innerWidth && y > 0 && y < innerHeight) return { element, at: { x, y } };
  }
  return null;
}

// จุดที่หยดน้ำรออยู่หลังโหลดหน้าใหม่ ใช้ได้ครั้งเดียว
export function returningFrom(): Point | null {
  const { dataset, style } = document.documentElement;
  if (dataset.returning !== "wait") return null;
  return { x: parseFloat(style.getPropertyValue("--drop-x")), y: parseFloat(style.getPropertyValue("--drop-y")) };
}

export type DropParts = Record<"cover" | "backdrop" | "across" | "up" | "ball" | "skin" | "logo" | "wave", HTMLElement>;

function stageOf({ cover, across, up, ball, skin, logo, wave }: DropParts, signal: AbortSignal) {
  const run = (element: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
    signal.throwIfAborted();
    const animation = element.animate(frames, { fill: "both", ...timing });
    signal.addEventListener("abort", () => animation.cancel(), { once: true });
    // ฉากถูกปิดกลางคัน ตัวที่ไม่มีใครรอจะได้ไม่ขึ้น error
    animation.finished.catch(() => {});
    return animation.finished;
  };
  const x = (value: number) => ({ transform: `translateX(${value}px)` });
  const y = (value: number) => ({ transform: `translateY(${value}px)` });
  const circle = ({ x, y }: Point, radius: number) => ({ clipPath: `circle(${radius}px at ${x}px ${y}px)` });
  return {
    run,
    place(at: Point) {
      void run(across, [x(at.x), x(at.x)], { duration: 1 });
      void run(up, [y(at.y), y(at.y)], { duration: 1 });
    },
    // ลอยรออยู่ที่เดิม
    wait() {
      void run(skin, [{ transform: "none" }, { transform: "scale(1.08)" }, { transform: "none" }], { duration: 700, easing: "ease-in-out", iterations: Infinity });
    },
    fly(from: Point, to: Point) {
      // แกนตั้งออกตัวช้ากว่าแกนนอน เส้นทางเลยโค้งนิดๆ ตัวหยดยืดไปตามทางที่พุ่ง
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      void run(skin, [
        { transform: `rotate(${angle}rad)` },
        { transform: `rotate(${angle}rad) scale(1.45, .74)`, offset: 0.55 },
        { transform: `rotate(${angle}rad)` },
      ], { duration: FLY_MS, easing: "ease-in-out" });
      void run(across, [x(from.x), x(to.x)], { duration: FLY_MS, easing: "cubic-bezier(.5, 0, .5, 1)" });
      return run(up, [y(from.y), y(to.y)], { duration: FLY_MS, easing: "cubic-bezier(.65, 0, .6, 1)" });
    },
    // โลโก้กับหยดน้ำสลับร่างกัน
    morph(size: number, direction: "normal" | "reverse") {
      const scale = size / DROP_SIZE;
      const timing = { duration: MORPH_MS, easing: "ease-in-out", direction };
      void run(logo, [{ transform: "none", opacity: 1 }, { opacity: 0, offset: 0.6 }, { transform: `scale(${1 / scale})`, opacity: 0 }], timing);
      return run(ball, [{ transform: `scale(${scale})`, opacity: 0 }, { opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }], timing);
    },
    // วงสีฟ้ากับช่องที่มองเห็นหน้าเว็บ ขยายออกหรือหุบเข้าที่จุดเดียวกัน
    ring(at: Point, open: boolean) {
      const far = reach(at, innerWidth, innerHeight);
      cover.style.setProperty("--burst-x", `${at.x}px`);
      cover.style.setProperty("--burst-y", `${at.y}px`);
      const water = [circle(at, DROP_SIZE / 2 * SMALL), circle(at, far)];
      const hole = [{ "--burst": "0px" }, { "--burst": `${far + 2}px` }] as Keyframe[];
      if (open) {
        void run(wave, water, { duration: 640, easing: BURST });
        return run(cover, hole, { duration: 700, delay: 100, easing: BURST });
      }
      void run(cover, hole.reverse(), { duration: 480, easing: GATHER });
      return run(wave, water.reverse(), { duration: 480, delay: 90, easing: GATHER });
    },
  };
}

export async function playEnter(parts: DropParts, signal: AbortSignal, options: {
  logo: Logo; arrived: Promise<void>; onCovered: () => void; onMask: (on: boolean) => void;
}) {
  const { run, place, wait, fly, morph, ring } = stageOf(parts, signal);
  const start = options.logo;
  place(start);
  // พื้นหลังชุดเดียวกับหน้าเข้าสู่ระบบ คลุมให้มิดก่อนค่อยเปลี่ยนหน้าข้างใต้
  void run(parts.backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 200 }).then(options.onCovered, () => {});
  await morph(start.size, "normal");

  wait();
  await options.arrived;
  const deadline = performance.now() + FIND_LIMIT_MS;
  let target = findTarget();
  while (!target && !signal.aborted && performance.now() < deadline) {
    await new Promise(requestAnimationFrame);
    target = findTarget();
  }

  const end = target?.at ?? start;
  if (target) await fly(start, end);
  await run(parts.ball, [{ transform: "none" }, { transform: `scale(${SMALL})` }], { duration: 90, easing: "ease-out" });
  options.onMask(true);
  if (target) void run(target.element, [
    { transform: "scale(.4)" }, { transform: "scale(1.22)", offset: 0.5 }, { transform: "none" },
  ], { duration: 480, delay: 90, easing: "ease-out", fill: "backwards" });
  await ring(end, true);
}

export async function playLeave(parts: DropParts, signal: AbortSignal, options: { from: Point; onMask: (on: boolean) => void }) {
  const { run, place, wait, ring } = stageOf(parts, signal);
  place(options.from);
  void run(parts.backdrop, [{ opacity: 1 }, { opacity: 1 }], { duration: 1 });
  await ring(options.from, false);
  const grow = run(parts.ball, [{ transform: `scale(${SMALL})`, opacity: 1 }, { transform: "none", opacity: 1 }], { duration: 120, easing: "ease-out" });
  options.onMask(false);
  await grow;
  sessionStorage.setItem(RETURN_KEY, JSON.stringify({ ...options.from, at: Date.now() }));
  wait();
}

export async function playReturn(parts: DropParts, signal: AbortSignal, options: { from: Point; logo: Logo }) {
  const { run, place, fly, morph } = stageOf(parts, signal);
  const { dataset } = document.documentElement;
  place(options.from);
  void run(parts.ball, [{ opacity: 1 }, { opacity: 1 }], { duration: 1 });
  dataset.returning = "fly";
  await fly(options.from, options.logo);
  dataset.returning = "land";
  void morph(options.logo.size, "reverse");
  // รอการ์ดกางเสร็จ โลโก้จริงจะได้อยู่ตรงกับตัวที่ลอยอยู่พอดี
  await run(parts.skin, [{ transform: "none" }, { transform: "none" }], { duration: 420 });
}
