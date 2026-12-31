import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { beam, disc, drawClassroom, GRADIENTS, ROOM, studentArm, teacherArm, type Box, type Group, type Item, type Seat } from '../lib/classroom';
import { SETTLE } from './motion';

const CALLS = 12, CALL_MS = 1750, RESUME_MS = 2400;
const FACE_UP = Easing.bezier(0.3, 1.4, 0.5, 1);

const isGroup = (item: Item): item is Group => 'items' in item;
const pick = (items: Item[], part: string): Group => {
  for (const item of items) {
    if (!isGroup(item)) continue;
    if (item.part === part) return item;
    const inside = pick(item.items, part);
    if (inside.items.length) return inside;
  }
  return { items: [] };
};
const without = (items: Item[], ...parts: string[]): Item[] => items.filter(item => !(isGroup(item) && item.part && parts.includes(item.part)));
// แขนท่ายก วาดด้วยสีเดิมแต่เปลี่ยนเส้น
const posed = (items: Item[], pose: Record<string, string>) => Object.keys(pose).flatMap(name => {
  const [shape] = [`teacher-${name}`, name].flatMap(part => pick(items, part).items);
  return shape && !isGroup(shape) ? [{ ...shape, d: pose[name] }] : [];
});

function Shapes({ items, ids, trail = '' }: { items: Item[]; ids: string; trail?: string }) {
  return items.map((item, index) => {
    if (!isGroup(item)) return <Path key={index} d={item.d} fill={item.fill?.replace('url(#', `url(#${ids}`) ?? 'none'} stroke={item.stroke} strokeWidth={item.width} strokeLinecap="round" strokeLinejoin="round" opacity={item.opacity} />;
    const { at, clip } = item, name = `${trail}-${index}`, clipId = `${ids}clip${name}`;
    return <G key={index} transform={at && `translate(${at[0]} ${at[1]}) scale(${at[2]})`} clipPath={clip && `url(#${clipId})`}>
      {clip && <Defs><ClipPath id={clipId}><Path d={clip} /></ClipPath></Defs>}
      <Shapes items={item.items} ids={ids} trail={name} />
    </G>;
  });
}

// ภาพหนึ่งชั้น ชิ้นที่ขยับแยกชั้นของตัวเอง เครื่องจะเลื่อนทั้งชั้นได้โดยไม่ต้องวาดใหม่ทุกเฟรม
const Layer = memo(function Layer({ items, box, scale = 1, style }: { items: Item[]; box: Box; scale?: number; style?: StyleProp<ViewStyle> }) {
  const ids = useId().replace(/\W/g, ''), used = JSON.stringify(items);
  return <Svg width={box.width * scale} height={box.height * scale} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} style={style}>
    <Defs>{Object.entries(GRADIENTS).filter(([name]) => used.includes(`url(#${name})`)).map(([name, { from, to, colors }]) =>
      <LinearGradient key={name} id={ids + name}><Stop offset={from} stopColor={colors[0]} /><Stop offset={to} stopColor={colors[1]} /></LinearGradient>)}</Defs>
    <Shapes items={items} ids={ids} />
  </Svg>;
}, (before, after) => before.items === after.items && before.scale === after.scale);

const range = (value: Animated.Value, inputRange: number[], outputRange: number[] | string[]) => value.interpolate({ inputRange, outputRange: outputRange as string[], extrapolate: 'clamp' }) as unknown as Animated.AnimatedInterpolation<number>;
const spot = (box: Box, at: readonly [number, number], scale: number): ViewStyle => ({ position: 'absolute', left: at[0] + box.x * scale, top: at[1] + box.y * scale, width: box.width * scale, height: box.height * scale });

// ค่าที่ไปหาเป้าหมายใหม่จากตรงที่อยู่ตอนนั้น
function useGlide(to: number, still: boolean, { duration = 260, delay = 0, easing = SETTLE } = {}) {
  const [value] = useState(() => new Animated.Value(to));
  const wait = useRef(delay);
  wait.current = delay;
  useEffect(() => {
    if (still) { value.setValue(to); return; }
    const animation = Animated.timing(value, { toValue: to, duration, delay: wait.current, easing, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [duration, easing, still, to, value]);
  return value;
}

// เล่นหนึ่งรอบทุกครั้งที่ turn เพิ่ม
function useOnce(turn: number, duration: number, still: boolean) {
  const [value] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!turn || still) return;
    value.setValue(0);
    const animation = Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true });
    animation.start();
    return () => { animation.stop(); value.setValue(1); };
  }, [duration, still, turn, value]);
  return value;
}
const sway = (value: Animated.Value, size: number) => range(value, [0, 0.12, 0.3, 0.48, 0.66, 0.84, 1], [0, size, -size * 0.8, size * 0.6, -size * 0.4, size * 0.2, 0].map(angle => `${angle}deg`));

const DESK: Box = { x: -120, y: 28, width: 262, height: 224 }, BODY: Box = { x: -62, y: -72, width: 124, height: 262 }, ARM: Box = { x: 24, y: -80, width: 68, height: 200 }, SHOULDER = [42, 60] as const;
const Student = memo(function Student({ art, seat, up, delay, still }: { art: Group; seat: Seat; up: boolean; delay: number; still: boolean }) {
  const { x, y, scale, person } = seat;
  const layers = useMemo(() => {
    const arm = pick(art.items, 'arm').items;
    return { desk: pick(art.items, 'behind').items, low: arm, high: posed(arm, studentArm(1)), body: pick(art.items, 'body').items };
  }, [art]);
  const raised = useGlide(up ? 1 : 0, still, { duration: up ? 300 : 220, delay });
  return <>
    <View style={spot(DESK, [x, y], scale)}><Layer items={layers.desk} box={DESK} scale={scale} /></View>
    {person && <>
      <Animated.View style={[spot(ARM, [x, y], scale), { opacity: range(raised, [0, 0.25], [1, 0]) }]}><Layer items={layers.low} box={ARM} scale={scale} /></Animated.View>
      {/* แขนยืดขึ้นจากไหล่ */}
      <Animated.View style={[spot(ARM, [x, y], scale), {
        opacity: range(raised, [0, 0.2], [0, 1]), transformOrigin: `${(SHOULDER[0] - ARM.x) * scale}px ${(SHOULDER[1] - ARM.y) * scale}px`,
        transform: [{ rotate: range(raised, [0, 1], ['38deg', '0deg']) }, { scaleY: range(raised, [0, 1], [0.3, 1]) }],
      }]}><Layer items={layers.high} box={ARM} scale={scale} /></Animated.View>
    </>}
    <Animated.View style={[spot(BODY, [x, y], scale), { transform: [{ translateY: range(raised, [0, 1], [0, -3 * scale]) }] }]}><Layer items={layers.body} box={BODY} scale={scale} /></Animated.View>
  </>;
});

const TEACHER: Box = { x: -72, y: -46, width: 150, height: 384 }, WAVE: Box = { x: -118, y: -34, width: 96, height: 216 }, ELBOW = [-44, 76] as const;
const Teacher = memo(function Teacher({ art, up, turn, still }: { art: Group; up: boolean; turn: number; still: boolean }) {
  const [x, y, scale] = art.at!;
  const layers = useMemo(() => {
    const arm = ['teacher-fore', 'teacher-palm', 'teacher-sleeve'], { fore, palm, sleeve } = teacherArm(1);
    return { legs: without(art.items, ...arm, 'teacher-body'), low: arm.map(name => pick(art.items, name)), high: posed(art.items, { fore, palm, sleeve }), body: [pick(art.items, 'teacher-body')] };
  }, [art]);
  const raised = useGlide(up ? 1 : 0, still, { duration: 300 }), wave = useOnce(turn, 1500, still);
  return <>
    <View style={spot(TEACHER, [x, y], scale)}><Layer items={layers.legs} box={TEACHER} scale={scale} /></View>
    <Animated.View style={[spot(WAVE, [x, y], scale), { opacity: range(raised, [0, 0.25], [1, 0]) }]}><Layer items={layers.low} box={WAVE} scale={scale} /></Animated.View>
    <Animated.View style={[spot(WAVE, [x, y], scale), {
      opacity: range(raised, [0, 0.2], [0, 1]), transformOrigin: `${(ELBOW[0] - WAVE.x) * scale}px ${(ELBOW[1] - WAVE.y) * scale}px`,
      transform: [{ rotate: range(raised, [0, 1], ['-50deg', '0deg']) }, { rotate: sway(wave, 9) }, { scaleY: range(raised, [0, 1], [0.4, 1]) }],
    }]}><Layer items={layers.high} box={WAVE} scale={scale} /></Animated.View>
    <View style={spot(TEACHER, [x, y], scale)}><Layer items={layers.body} box={TEACHER} scale={scale} /></View>
  </>;
});

const PLANT: Box = { x: -84, y: -182, width: 168, height: 194 };
const Plant = memo(function Plant({ art, turn, still }: { art: Group; turn: number; still: boolean }) {
  const [x, y, scale] = art.at!, shake = useOnce(turn, 1400, still);
  const leaves = useMemo(() => art.items.filter(item => isGroup(item)), [art]), pot = useMemo(() => art.items.filter(item => !isGroup(item)), [art]);
  return <>
    <View style={spot(PLANT, [x, y], scale)}><Layer items={pot} box={PLANT} scale={scale} /></View>
    <Animated.View style={[spot(PLANT, [x, y], scale), { transformOrigin: `${-PLANT.x * scale}px ${(-50 - PLANT.y) * scale}px`, transform: [{ rotate: sway(shake, 7) }] }]}><Layer items={leaves} box={PLANT} scale={scale} /></Animated.View>
  </>;
});

const CAMERA: Box = { x: -60, y: -62, width: 120, height: 104 };
const Camera = memo(function Camera({ art, turn: [dx, dy], still }: { art: Group; turn: readonly [number, number]; still: boolean }) {
  const [x, y, scale] = art.at!, across = useGlide(dx, still, { duration: 420 }), down = useGlide(dy, still, { duration: 420 });
  const layers = useMemo(() => {
    const head = pick(art.items, 'camera-head').items;
    return { mount: without(art.items, 'camera-head'), head: without(head, 'camera-eye', 'camera-lens'), eye: [pick(head, 'camera-eye')], lens: [pick(head, 'camera-lens')] };
  }, [art]);
  const shift = (right: number, low: number) => [{ translateX: Animated.multiply(across, right * scale) }, { translateY: Animated.multiply(down, low * scale) }];
  const piece = (items: Item[]) => <Layer items={items} box={CAMERA} scale={scale} />;
  return <View style={spot(CAMERA, [x, y], scale)}>
    {piece(layers.mount)}
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: `${-CAMERA.x * scale}px ${-CAMERA.y * scale}px`, transform: [{ rotate: range(across, [-1, 1], ['9deg', '-9deg']) }, ...shift(5, 3)] }]}>
      {piece(layers.head)}
      <Animated.View style={[StyleSheet.absoluteFill, { transform: shift(7, 4) }]}>{piece(layers.eye)}</Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: shift(14, 8) }]}>{piece(layers.lens)}</Animated.View>
    </Animated.View>
  </View>;
});

// ลำแสงวาดชี้ลงครั้งเดียว แล้วหมุนและยืดไปหาคนที่ถูกเรียก
function Beam({ from, to, radius, on, still }: { from: readonly [number, number]; to: readonly [number, number]; radius: number; on: boolean; still: boolean }) {
  const ids = useId().replace(/\W/g, ''), dx = to[0] - from[0], dy = to[1] - from[1], long = 400;
  const shown = useGlide(on ? 1 : 0, still, { duration: 220 }), angle = useGlide(Math.atan2(-dx, dy), still, { duration: 420 }), reach = useGlide(Math.hypot(dx, dy) / long, still, { duration: 420 });
  const left = useGlide(from[0], still, { duration: 420 }), top = useGlide(from[1], still, { duration: 420 });
  return <Animated.View style={[styles.beam, { width: radius * 2, height: long + radius, marginLeft: -radius, opacity: shown, transform: [{ translateX: left }, { translateY: top }, { rotate: range(angle, [-Math.PI, Math.PI], [`${-Math.PI}rad`, `${Math.PI}rad`]) }, { scaleY: reach }] }]}>
    <Svg width={radius * 2} height={long + radius}>
      <Defs><LinearGradient id={`${ids}ray`} x1="0" y1="0" x2="0" y2={long} gradientUnits="userSpaceOnUse"><Stop offset="0" stopColor={ROOM.ray} stopOpacity="0.7" /><Stop offset="1" stopColor={ROOM.ray} stopOpacity="0.05" /></LinearGradient></Defs>
      <Path d={beam([radius, 0], [radius, long], radius)} fill={`url(#${ids}ray)`} />
    </Svg>
  </Animated.View>;
}

const MARK: Box = { x: -16, y: -16, width: 32, height: 32 };
const HERE: Item[] = [{ d: disc([0, 0], 15.5), fill: ROOM.page }, { d: disc([0, 0], 12.4), fill: ROOM.mark }, { d: 'M-5.4 .4L-1.6 4.2L5.8 -4', stroke: ROOM.page, width: 3 }];
const EMPTY: Item[] = [HERE[0], { d: disc([0, 0], 12.4), fill: ROOM.none }, { d: 'M-4.8 0H4.8', stroke: ROOM.page, width: 3 }];
function Mark({ seat, still }: { seat: Seat; still: boolean }) {
  const { x, y, scale, person } = seat, size = Math.max(0.8, scale * 1.25);
  const [grow] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) return;
    const animation = Animated.timing(grow, { toValue: 1, duration: 260, easing: FACE_UP, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [grow, still]);
  return <Animated.View testID="login-mark" style={[spot(MARK, [x - (person ? 34 * scale : 0), y - (person ? 62 : -46) * scale], size), { opacity: range(grow, [0, 0.5], [0, 1]), transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}><Layer items={person ? HERE : EMPTY} box={MARK} scale={size} /></Animated.View>;
}

interface Props {
  width: number;
  height: number;
  board: Box;
  logo: { x: number; y: number; size: number };
  // null คือยังไม่รู้ว่าเครื่องลดการเคลื่อนไหวไว้หรือไม่
  reduced: boolean | null;
  // กดปุ่มเข้าสู่ระบบ ทุกคนยกมือพร้อมกัน
  gathered: boolean;
  delay: number;
  children: ReactNode;
}

// ห้องเรียนหลังปุ่มเข้าสู่ระบบ กล้องเช็กชื่อทีละคนหนึ่งรอบแล้วหยุด แตะคนหรือของในห้องแล้วมีท่าทาง
export function LoginRoom({ width, height, board, logo, reduced, gathered, delay, children }: Props) {
  const room = useMemo(() => drawClassroom(width, height, board, logo), [board, height, logo, width]);
  const still = reduced !== false, { seats } = room;
  const [called, setCalled] = useState<number | null>(null);
  const [marked, setMarked] = useState<number | null>(null);
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const [look, setLook] = useState<readonly [number, number] | null>(null);
  const [turns, setTurns] = useState({ teacher: 0, plant: 0 });
  const [greeting, setGreeting] = useState(false);
  const turn = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const count = seats.length;

  const next = useRef(() => {});
  next.current = () => {
    setGreeting(false);
    setLook(null);
    if (turn.current >= Math.min(CALLS, count)) { setCalled(null); return; }
    const stride = [7, 5, 11, 13, 3].find(step => count % step) ?? 1;
    setCalled((turn.current * stride + 4) % count);
    turn.current += 1;
    later(CALL_MS);
  };
  const later = (ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => next.current(), ms); };

  useEffect(() => {
    if (still || gathered) return;
    timer.current = setTimeout(() => next.current(), turn.current ? CALL_MS : delay);
    return () => clearTimeout(timer.current);
  }, [delay, gathered, still]);
  useEffect(() => { if (gathered) { setCalled(null); setLook(null); setTurns(now => ({ ...now, teacher: now.teacher + 1 })); } }, [gathered]);

  // เครื่องที่ลดการเคลื่อนไหวเห็นภาพนิ่งที่เช็กครบแล้ว
  const star = reduced && !gathered ? seats.findIndex(({ row, person, x }) => row === 1 && person && x > width / 2) : -1;
  const active = star >= 0 ? star : called;
  useEffect(() => {
    setMarked(null);
    if (active === null) return;
    const show = () => { setMarked(active); setSeen(now => new Set(now).add(active)); };
    if (still) { show(); return; }
    const pause = setTimeout(show, 380);
    return () => clearTimeout(pause);
  }, [active, still]);

  function touch({ nativeEvent }: GestureResponderEvent) {
    if (still || gathered) return;
    const { pageX, pageY } = nativeEvent.touches[0] ?? nativeEvent;
    const near = (at: readonly [number, number, number], left: number, top: number, right: number, bottom: number) => pageX > at[0] + left * at[2] && pageX < at[0] + right * at[2] && pageY > at[1] + top * at[2] && pageY < at[1] + bottom * at[2];
    const seat = seats.findLastIndex(({ x, y, scale }) => near([x, y, scale], -62, -62, 62, 190));
    const teacher = seat < 0 && near(room.teacher.at!, -70, -50, 70, 320), plant = seat < 0 && near(room.plant.at!, -80, -180, 80, 10);
    if (teacher || plant) setTurns(now => ({ teacher: now.teacher + Number(teacher), plant: now.plant + Number(plant) }));
    setGreeting(teacher);
    setCalled(seat < 0 ? null : seat);
    setLook(seat < 0 ? [pageX, pageY] : null);
    later(RESUME_MS);
  }

  const target = active === null ? null : seats[active];
  const { turn: facing, tip } = room.aim(target ? [target.x, target.y] : look ?? room.rest);
  // แสงดับค้างไว้ที่คนเดิม ไม่กวาดกลับมา
  const lit = useRef({ from: tip, to: room.rest as readonly [number, number] });
  if (target) lit.current = { from: tip, to: [target.x, target.y] };

  const base = useMemo(() => [...room.room, ...room.cells.map(cell => ({ ...cell, items: without(cell.items, 'tick') }))], [room]);
  const ticks = useMemo(() => room.cells.filter((_, index) => reduced || gathered || seen.has(index)).map(cell => pick(cell.items, 'tick')), [gathered, reduced, room, seen]);
  const screen = { x: 0, y: 0, width, height };
  const hidden = { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none' } as const;
  return <View style={{ minHeight: height }} onTouchStart={touch}>
    <View testID="login-room" {...hidden} style={[styles.room, { width, height }]}>
      <Layer items={base} box={screen} style={styles.layer} />
      <View testID="login-ticks" style={spot(board, [0, 0], 1)}><Layer items={ticks} box={board} /></View>
      <Camera art={room.camera} turn={facing} still={still} />
      <Beam {...lit.current} radius={room.spot} on={!!target} still={still} />
      <Plant art={room.plant} turn={turns.plant} still={still} />
      <Teacher art={room.teacher} up={greeting || gathered} turn={turns.teacher} still={still} />
      {room.students.map((art, index) => <Student key={index} art={art} seat={seats[index]} up={gathered || index === active} delay={gathered ? index * 53 % 330 : 0} still={still} />)}
      {marked !== null && seats[marked] && <Mark key={marked} seat={seats[marked]} still={still} />}
    </View>
    {children}
  </View>;
}

const styles = StyleSheet.create({
  room: { position: 'absolute', top: 0, left: 0, overflow: 'hidden' },
  layer: { position: 'absolute', top: 0, left: 0 },
  beam: { position: 'absolute', top: 0, left: 0, transformOrigin: 'top center' },
});
