import { beam, studentArm, teacherArm, type Classroom, type Point, type Seat } from "../../../mobile/src/lib/classroom";

type Paint = (...values: number[]) => void;
interface Flow { now: number[]; to: number[]; pace: number; wait: number; paint: Paint }

// ค่าที่ไหลไปหาเป้าหมาย เปลี่ยนใจกลางทางได้ ถึงที่แล้วหยุดวาดเอง
function createMover(still: boolean) {
  const flows = new Map<string, Flow>(), runs = new Map<string, { from: number; ms: number; paint: Paint }>();
  let frame = 0, last = 0;
  const moving = ({ now, to }: Flow) => now.some((value, i) => value !== to[i]);
  const tick = (now: number) => {
    const passed = Math.min(50, now - last);
    let more = false;
    last = now;
    for (const flow of flows.values()) {
      if (!moving(flow)) continue;
      if (flow.wait > 0) {
        flow.wait -= passed;
      } else {
        const step = 1 - Math.exp(-passed / flow.pace), near = flow.now.length > 1 ? 0.3 : 0.004;
        flow.now = flow.now.map((value, i) => Math.abs(flow.to[i] - value) < near ? flow.to[i] : value + (flow.to[i] - value) * step);
        flow.paint(...flow.now);
      }
      more ||= moving(flow);
    }
    for (const [name, run] of runs) {
      const t = Math.max(0, Math.min(1, (now - run.from) / run.ms));
      run.paint(t);
      if (t < 1) more = true;
      else runs.delete(name);
    }
    frame = more ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  return {
    flow(name: string, pace: number, start: number[], paint: Paint) {
      flows.set(name, { now: start, to: start, pace, wait: 0, paint });
      paint(...start);
    },
    to(name: string, to: number[], wait = 0) {
      const flow = flows.get(name);
      if (!flow || flow.to.every((value, i) => value === to[i])) return;
      Object.assign(flow, { to, wait });
      if (still) flow.paint(...(flow.now = to));
      else wake();
    },
    // เล่นครั้งเดียวจบ ชี้ซ้ำตอนยังเล่นอยู่ไม่เริ่มใหม่
    once(name: string, ms: number, paint: Paint) {
      if (still || runs.has(name)) return;
      runs.set(name, { from: performance.now(), ms, paint });
      wake();
    },
    stop: () => cancelAnimationFrame(frame),
  };
}

// คนที่เช็กไปแล้ว จำไว้ข้ามการวาดใหม่ตอนขนาดจอเปลี่ยน
export interface RollCall { seen: Set<string>; turn: number }

const CALLS = 12, CALL_MS = 1750, REST_MS = 900;
// รอนาฬิกาเปิดหน้าเล่นจบก่อน
const FIRST_MS = 1900;

const swing = (t: number, times: number) => Math.sin(t * times) * (1 - t);

export function playRoom(svg: SVGSVGElement, page: HTMLElement, room: Classroom, roll: RollCall, still: boolean) {
  const move = createMover(still), off = new AbortController();
  const all = <T extends SVGElement = SVGGElement>(name: string, within: Element = svg) => [...within.querySelectorAll<T>(`[data-part="${name}"]`)];
  const part = (name: string, within?: Element) => all(name, within)[0] as SVGGElement | undefined;
  const draw = (name: string, d: string, within?: Element) => part(name, within)?.firstElementChild?.setAttribute('d', d);
  const shift = (target: Element | undefined, transform: string) => target?.setAttribute('transform', transform);
  const byKey = (zone: string) => new Map([...svg.querySelectorAll<SVGGElement>(`[data-zone="${zone}"]`)].map((group) => [group.dataset.key!, group]));
  const students = byKey('seat'), cells = byKey('cell');

  const tick = ({ key }: Seat) => {
    roll.seen.add(key);
    cells.get(key)?.setAttribute('data-on', '');
  };
  room.seats.forEach((seat) => { if (still || roll.seen.has(seat.key)) tick(seat); });

  // ---- ท่าทางของแต่ละชิ้น ----
  for (const { key, person } of room.seats) {
    const group = students.get(key);
    if (!person || !group) continue;
    const head = part('head', group), hair = part('hair', group), tail = part('tail', group);
    move.flow(`hand-${key}`, 85, [0], (t) => {
      const arm = studentArm(t);
      draw('sleeve', arm.sleeve, group);
      draw('fore', arm.fore, group);
      draw('palm', arm.palm, group);
      shift(head, `translate(0 ${-3 * t}) rotate(${-4 * t})`);
      shift(hair, `translate(${-5 * t} 0)`);
      shift(tail, `rotate(${13 * t} 0 -12)`);
    });
  }

  let lift = 0, sway = 0;
  const pose = () => {
    const arm = teacherArm(lift, sway);
    draw('teacher-sleeve', arm.sleeve);
    draw('teacher-fore', arm.fore);
    draw('teacher-palm', arm.palm);
    draw('teacher-smile', arm.smile);
    shift(part('teacher-head'), `rotate(${-5 * lift})`);
  };
  move.flow('teacher', 100, [0], (t) => { lift = t; pose(); });
  const greet = (on: boolean) => {
    move.to('teacher', [on ? 1 : 0]);
    if (on) move.once('wave', 1500, (t) => { sway = swing(t, 21) * 15; pose(); });
  };

  const { width, puff } = room.window;
  move.flow('sky', 420, [0], (t) => {
    shift(part('cloud-near'), `translate(${width * 0.95 * t} 0)`);
    shift(part('cloud-far'), `translate(${width * 0.5 * t} 0)`);
    shift(part('sun'), `translate(0 ${-puff * 0.7 * t})`);
    part('sunlight')?.setAttribute('opacity', String(0.7 + 0.3 * t));
  });
  move.flow('door', 130, [0], (t) => {
    const door = room.doorAt(t);
    draw('door-leaf', door.leaf);
    draw('door-glass', door.glass);
    draw('door-knob', door.knob);
    shift(part('guest'), `translate(${door.guest} 0)`);
  });

  const cone = part('cone')!, light = svg.querySelector('[data-light]')!;
  move.flow('aim', 120, [...room.rest], (x, y) => {
    const { turn: [dx, dy], tip } = room.aim([x, y]);
    shift(part('camera-head'), `rotate(${-9 * dx}) translate(${5 * dx} ${3 * dy})`);
    shift(part('camera-eye'), `translate(${7 * dx} ${4 * dy})`);
    shift(part('camera-lens'), `translate(${14 * dx} ${8 * dy})`);
    draw('cone', beam(tip, [x, y], room.spot));
    Object.entries({ x1: tip[0], y1: tip[1], x2: x, y2: y }).forEach(([name, value]) => light.setAttribute(name, String(value)));
  });

  const curve = part('curve')?.firstElementChild, dot = part('curve-dot');
  curve?.setAttribute('pathLength', '1');
  const zones: Record<string, (on: boolean, group: Element) => void> = {
    window: (on) => move.to('sky', [on ? 1 : 0]),
    door: (on) => move.to('door', [on ? 1 : 0]),
    teacher: greet,
    board: (on) => on && curve && move.once('curve', 1100, (t) => {
      const drawn = 1 - (1 - t) ** 2, [x, y] = room.curve[Math.round(drawn * (room.curve.length - 1))];
      curve.setAttribute('stroke-dasharray', t < 1 ? `${drawn} 1` : 'none');
      dot?.toggleAttribute('data-on', t < 1);
      shift(dot, `translate(${x} ${y})`);
    }),
    plan: (on) => on && move.once('plan', 1000, (t) => all('plan-block').forEach((block, i) => shift(block, `translate(0 ${-9 * Math.sin(Math.max(0, Math.min(1, t * 2 - i * 0.12)) * Math.PI)})`))),
    plant: (on) => on && move.once('plant', 1500, (t) => all('leaf').forEach((leaf, i) => shift(leaf, `rotate(${Math.sin(t * 15 - i * 0.5) * 8 * (1 - t) ** 1.4} 0 -50)`))),
    bag: (on, group) => on && move.once(`bag-${group.closest<SVGGElement>('[data-zone="seat"]')?.dataset.key}`, 700, (t) => shift(group, `translate(0 ${-26 * Math.abs(swing(t, Math.PI * 2))})`)),
  };

  // ---- เรียกชื่อ ----
  const mark = part('mark')!;
  let called: Seat | null = null, everyone = false, timer = 0, reveal = 0;
  const hands = () => room.seats.forEach((seat, i) => move.to(`hand-${seat.key}`, [everyone || seat === called ? 1 : 0], everyone ? i * 53 % 330 : 0));
  const call = (seat: Seat | null) => {
    if (seat === called) return;
    called = seat;
    clearTimeout(reveal);
    mark.removeAttribute('data-on');
    cone.toggleAttribute('data-on', !!seat);
    hands();
    if (!seat) return;
    const { person, x, y, scale } = seat;
    shift(mark, `translate(${x - (person ? 34 * scale : 0)} ${y - (person ? 62 : -46) * scale}) scale(${Math.max(0.8, scale * 1.25)})`);
    mark.toggleAttribute('data-empty', !person);
    move.to('aim', [x, y]);
    const show = () => { mark.setAttribute('data-on', ''); tick(seat); };
    if (still) show();
    else reveal = window.setTimeout(show, 380);
  };
  // ชี้ที่ปุ่มเข้าสู่ระบบ ทุกคนยกมือพร้อมกัน
  const gather = (on: boolean) => {
    if (everyone === on) return;
    everyone = on;
    if (on) room.seats.forEach(tick);
    hands();
    greet(on);
  };

  if (still) {
    call(room.seats.find(({ row, person, x }) => row === 1 && person && x > room.rest[0]) ?? null);
    return () => {};
  }

  let zone: SVGGElement | null = null;
  const enter = (next: SVGGElement | null) => {
    if (next === zone) return;
    if (zone) zones[zone.dataset.zone!]?.(false, zone);
    if (next) zones[next.dataset.zone!]?.(true, next);
    zone = next;
  };
  const count = room.seats.length, stride = [7, 5, 11, 13, 3].find((step) => count % step) ?? 1;
  const next = () => {
    enter(null);
    gather(false);
    if (roll.turn >= Math.min(CALLS, count)) {
      call(null);
      move.to('aim', [...room.rest]);
      return;
    }
    call(room.seats[(roll.turn * stride + 4) % count]);
    roll.turn += 1;
    timer = window.setTimeout(next, CALL_MS);
  };
  const later = (ms: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(next, ms);
  };
  const point = (event: PointerEvent) => {
    clearTimeout(timer);
    const target = event.target instanceof Element ? event.target : null, group = target?.closest<SVGGElement>('[data-zone]') ?? null, box = svg.getBoundingClientRect();
    enter(group);
    gather(!!target?.closest('.signin-google') || !!page.querySelector('.signin-google:focus-visible'));
    call(room.seats.find(({ key }) => key === group?.dataset.key) ?? null);
    if (!called) move.to('aim', [event.clientX - box.left, event.clientY - box.top] satisfies Point);
    if (event.pointerType !== 'mouse') later(2400);
  };
  const listen = { signal: off.signal, passive: true };
  window.addEventListener('pointermove', point, listen);
  window.addEventListener('pointerdown', point, listen);
  document.documentElement.addEventListener('pointerleave', () => later(REST_MS), listen);
  page.addEventListener('focusin', () => { if (page.querySelector('.signin-google:focus-visible')) { clearTimeout(timer); gather(true); } }, listen);
  page.addEventListener('focusout', () => gather(false), listen);
  later(roll.turn || document.documentElement.dataset.returning ? REST_MS : FIRST_MS);
  return () => {
    off.abort();
    clearTimeout(timer);
    clearTimeout(reveal);
    move.stop();
  };
}

// ชี้ที่โลโก้ เข็มวิ่งครบรอบแล้วนาฬิกาสั่น ส่งเสียงปิ๊งเป็นวงออกไป
export function ringLogo(logo: HTMLElement) {
  const pick = (name: string) => logo.querySelectorAll(`[data-logo="${name}"]`);
  const [clock] = pick('clock');
  if (clock.getAnimations({ subtree: true }).length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pick('hand')[0].animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 820, easing: 'cubic-bezier(.45, 0, .2, 1)' });
  clock.animate(
    [0, -8, 8, -6, 6, -3, 2, 0].map((degree) => ({ transform: `rotate(${degree}deg)` })),
    { duration: 620, delay: 700, easing: 'ease-in-out' },
  );
  pick('wave').forEach((wave, i) => wave.animate(
    [{ transform: 'scale(.94)', opacity: 0.75 }, { transform: 'scale(1.5)', opacity: 0 }],
    { duration: 900, delay: 740 + i * 200, easing: 'cubic-bezier(.2, .6, .3, 1)' },
  ));
}
