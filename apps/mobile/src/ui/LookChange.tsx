import { useCallback, useEffect, useRef, useState, type ComponentRef, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { setLang, setScheme, type Scheme } from '../lib/preferences';
import type { Lang } from '../lib/translate';
import { GLIDE, prefersStill } from './motion';
import { takeSnapshot } from './snapshot';
import { setRoot, useScreenSize } from './screen';

// type ของแพ็กเกจยังไม่ตรงกับ React Native รุ่นนี้
const Masked = MaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

const SPREAD = 720;
const MELT = 250;
// ขอบวงนุ่มพอไม่เป็นเส้นคม แต่ไม่กว้างจนตัวอักษรเก่ากับใหม่ซ้อนกัน
const EDGE = 36;
// Android เจาะภาพหน้าเดิมทีละเฟรมแล้วกระตุก จึงให้หน้าใหม่โผล่ในวงกลมที่ขยายแทน เครื่องขยับเองได้ลื่น
const LIVE_CIRCLE = Platform.OS === 'android';
const SMALL = 0.004;
// จับภาพไม่สำเร็จก็ต้องเปลี่ยนได้
const GIVE_UP = 800;
interface Point { x: number; y: number }
interface Shot { turn: number; uri: string; from?: Point }
interface Look { scheme?: Scheme; lang?: Lang }
let play: ((to: Look, from?: Point) => void) | null = null;

function apply({ scheme, lang }: Look) {
  if (scheme) setScheme(scheme);
  if (lang) setLang(lang);
}

// บอกจุดที่กดมาจะแผ่เป็นวงออกจากจุดนั้น ไม่บอกจะละลายเข้าหากันทั้งหน้า
export function changeLook(to: Look, from?: Point) {
  if (prefersStill() || !play) apply(to);
  else play(to, from);
}

// วางภาพหน้าเดิมทับไว้ เปลี่ยนหน้าข้างใต้ แล้วค่อยเอาภาพออก หน้าเดิมจึงอยู่ครบทั้งพื้นและตัวอักษรจนเปลี่ยนเสร็จ
export function LookStage({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const stage = useRef<ComponentRef<typeof View>>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const wanted = useRef<Look | null>(null);
  const change = useCallback(() => {
    const next = wanted.current;
    wanted.current = null;
    if (next) apply(next);
  }, []);
  useEffect(() => {
    let turn = 0;
    let giveUp: ReturnType<typeof setTimeout>;
    play = (to, from) => {
      if (wanted.current) {
        // กดซ้ำระหว่างรอภาพ ใช้ภาษาล่าสุด ส่วนโหมดสลับจากค่าที่กดไว้
        const scheme = to.scheme && wanted.current.scheme ? (wanted.current.scheme === 'dark' ? 'light' : 'dark') : to.scheme;
        wanted.current = { ...wanted.current, ...to, ...(scheme && { scheme }) };
        return;
      }
      wanted.current = to;
      const mine = ++turn;
      clearTimeout(giveUp);
      giveUp = setTimeout(() => { if (wanted.current) { turn += 1; setShot(null); change(); } }, GIVE_UP);
      takeSnapshot(stage).catch(() => null).then(uri => {
        if (mine !== turn) return;
        if (uri) setShot({ turn: mine, uri, from });
        else { setShot(null); change(); }
      });
    };
    return () => { play = null; clearTimeout(giveUp); };
  }, [change]);
  const old = shot && <OldLook key={shot.turn} {...shot} onCovered={change} onDone={() => setShot(now => now?.turn === shot.turn ? null : now)} />;
  useEffect(() => { setRoot(stage.current); return () => setRoot(null); }, []);
  return <View ref={stage} collapsable={false} style={style}>
    {LIVE_CIRCLE
      ? <NewLook key="page" shot={shot?.from ? shot : null} onCovered={change} onDone={turn => setShot(now => now?.turn === turn ? null : now)}>{children}</NewLook>
      : children}
    {(!LIVE_CIRCLE || !shot?.from) && old}
  </View>;
}

// หน้าแอปอยู่ในกรอบวงกลมที่ขยาย ข้างในขยายกลับเท่ากัน หน้าจึงอยู่นิ่ง ภาพหน้าเดิมรออยู่ข้างใต้
function NewLook({ shot, onCovered, onDone, children }: { shot: Shot | null; onCovered: () => void; onDone: (turn: number) => void; children: ReactNode }) {
  const { width, height } = useScreenSize();
  const [opening, setOpening] = useState<number | null>(null);
  const [scale] = useState(() => new Animated.Value(1));
  const [back] = useState(() => Animated.divide(1, scale));
  const { turn, uri, from } = shot ?? {};
  const spreading = turn !== undefined && opening === turn;
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (!spreading) return;
    let animation: Animated.CompositeAnimation | undefined;
    const frame = requestAnimationFrame(() => {
      animation = Animated.timing(scale, { toValue: 1, duration: SPREAD, easing: GLIDE, useNativeDriver: true });
      animation.start(({ finished }) => { if (finished) done.current(turn); });
    });
    return () => { cancelAnimationFrame(frame); animation?.stop(); scale.setValue(1); };
  }, [scale, spreading, turn]);
  const { x, y } = from ?? { x: 0, y: 0 };
  const far = Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y))) + 2;
  const image = shot && <Image key={turn} source={{ uri }} fadeDuration={0} resizeMode="stretch" style={[StyleSheet.absoluteFill, !spreading && styles.above]} onLoad={() => {
    requestAnimationFrame(() => { onCovered(); requestAnimationFrame(() => { scale.setValue(SMALL); setOpening(turn!); }); });
  }} />;
  return <>
    {image}
    <Animated.View key="page" style={spreading ? { position: 'absolute', overflow: 'hidden', left: x - far, top: y - far, width: far * 2, height: far * 2, borderRadius: far, transform: [{ scale }] } : styles.fill}>
      <Animated.View style={spreading ? { position: 'absolute', left: far - x, top: far - y, width, height, transformOrigin: [x, y, 0], transform: [{ scale: back }] } : styles.fill}>{children}</Animated.View>
    </Animated.View>
  </>;
}

function OldLook({ uri, from, onCovered, onDone }: Shot & { onCovered: () => void; onDone: () => void }) {
  const [covered, setCovered] = useState(false);
  const Leave = from ? Spread : Melt;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    <Leave from={from} started={covered} onDone={onDone}>
      <Image source={{ uri }} fadeDuration={0} resizeMode="stretch" style={styles.fill} onLoad={() => {
        // ให้ภาพขึ้นจอก่อนหนึ่งเฟรม หน้าใหม่จะได้ไม่แวบออกมา
        requestAnimationFrame(() => { onCovered(); setCovered(true); });
      }} />
    </Leave>
  </View>;
}

interface LeaveProps { from?: Point; started: boolean; onDone: () => void; children: ReactElement }

function Melt({ started, onDone, children }: LeaveProps) {
  const [opacity] = useState(() => new Animated.Value(1));
  const done = useRef(onDone);
  useEffect(() => {
    if (!started) return;
    let animation: Animated.CompositeAnimation | undefined;
    // รอหน้าใหม่ลงจอก่อนค่อยเริ่มจาง
    const frame = requestAnimationFrame(() => {
      animation = Animated.timing(opacity, { toValue: 0, duration: MELT, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
      animation.start(({ finished }) => { if (finished) done.current(); });
    });
    return () => { cancelAnimationFrame(frame); animation?.stop(); };
  }, [opacity, started]);
  return <Animated.View style={[styles.fill, { opacity }]}>{children}</Animated.View>;
}

function Spread({ from: { x, y } = { x: 0, y: 0 }, started, onDone, children }: LeaveProps) {
  const { width, height } = useScreenSize();
  const [progress, setProgress] = useState(0);
  const done = useRef(onDone);
  useEffect(() => {
    if (!started) return;
    let startedAt = 0;
    let frame = requestAnimationFrame(function step() {
      startedAt ||= Date.now();
      const next = Math.min(1, (Date.now() - startedAt) / SPREAD);
      setProgress(next);
      if (next < 1) frame = requestAnimationFrame(step);
      else done.current();
    });
    return () => cancelAnimationFrame(frame);
  }, [started]);
  const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + EDGE;
  const outer = GLIDE(progress) * far;
  const hole = outer < 1 ? { backgroundColor: '#000000' } : {
    backgroundImage: `radial-gradient(circle ${far}px at ${x}px ${y}px, #00000000 ${Math.max(0, outer - EDGE)}px, #000000FF ${outer}px)`,
  };
  return <Masked style={styles.fill} maskElement={<View style={[styles.fill, hole]} />}>{children}</Masked>;
}

const styles = StyleSheet.create({ fill: { flex: 1 }, above: { zIndex: 1 } });
