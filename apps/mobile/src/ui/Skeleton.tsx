import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, useWindowDimensions, View, type DimensionValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useReducedMotion, useShown } from './motion';
import { useTheme } from './theme';

// โครงหน้าระหว่างรอข้อมูล แบบเดียวกับเว็บ (apps/web/src/components/skeleton.tsx)
// ส่วนที่รู้อยู่แล้ว (หัวข้อ ป้าย ปุ่ม) แสดงของจริง มีแท่งเทาเฉพาะข้อมูล

const SHINE = 150;
const SLANT = 0.36;
const SWEEP_MS = 1800;

// แสงเส้นเดียววิ่งผ่านทั้งจอ ทุกแท่งใช้ค่าเดียวกัน หยุดเมื่อไม่มีแท่งเหลือบนจอ
const sweep = new Animated.Value(0);
let bones = 0;
let running: Animated.CompositeAnimation | null = null;
function runSweep() {
  sweep.setValue(0);
  // บนเบราว์เซอร์ loop แบบ native วิ่งแค่รอบเดียว
  const animation = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: SWEEP_MS, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
  running = animation;
  // แท่งชุดเก่าหายพร้อมชุดใหม่ขึ้น ระบบจะหยุดค่านี้ให้เอง จึงต้องเริ่มใหม่
  animation.start(() => {
    if (running !== animation) return;
    running = null;
    if (bones > 0) runSweep();
  });
}
function joinSweep() {
  bones += 1;
  if (!running) runSweep();
  return () => {
    bones -= 1;
    if (bones > 0) return;
    const last = running;
    running = null;
    last?.stop();
  };
}

type Tone = 'plain' | 'band' | 'hero';
const ToneContext = createContext<Tone>('plain');
export const BoneTone = ToneContext.Provider;

export const times = (count: number, render: (index: number) => ReactNode) => Array.from({ length: count }, (_, index) => render(index));
// ข้อความที่รออยู่ยาวไม่เท่ากัน
const TITLE = ['72%', '54%', '80%', '62%'] as const;
const DETAIL = ['46%', '58%', '40%', '52%'] as const;
export const titleWidth = (index: number) => TITLE[index % TITLE.length];
export const detailWidth = (index: number) => DETAIL[index % DETAIL.length];
// ยังไม่รู้ว่ามีกี่แถว ให้จางลงไปข้างล่าง
export const rowFade = (index: number) => ({ opacity: [1, 1, 0.65, 0.35][index] ?? 0.2 });

// โครงที่อยู่บนจอตอนนี้ หน้าใหม่ที่รอเรื่องเดียวกันรับช่วงต่อเลย ไม่จางเข้าใหม่
const waiting = new Map<string, number>();

// โปรแกรมอ่านจอได้ยินแค่ label โหลดเสร็จเร็วจะไม่ทันเห็นแท่งเทากะพริบ
export function Skeleton({ label, tone = 'plain', style, children }: { label: string; tone?: Tone; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(reduced || waiting.has(label) ? 1 : 0));
  useEffect(() => {
    waiting.set(label, (waiting.get(label) ?? 0) + 1);
    return () => { const left = waiting.get(label)! - 1; if (left) waiting.set(label, left); else waiting.delete(label); };
  }, [label]);
  useEffect(() => {
    if (reduced) { shown.setValue(1); return; }
    const animation = Animated.timing(shown, { toValue: 1, duration: 200, delay: 120, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduced, shown]);
  return <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={[style, { opacity: shown }]}>
    <ToneContext.Provider value={tone}>{children}</ToneContext.Provider>
  </Animated.View>;
}

// รูปทรงแทนปุ่ม ป้าย หรือแถบ
export function Bone({ style }: { style?: StyleProp<ViewStyle> }) {
  const { bone } = useTheme();
  const { base, light } = bone[useContext(ToneContext)];
  const reduced = useReducedMotion();
  const shown = useShown();
  const { width, height } = useWindowDimensions();
  const id = `shine${useId().replace(/\W/g, '')}`;
  const box = useRef<ComponentRef<typeof View>>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => reduced || !shown ? undefined : joinSweep(), [reduced, shown]);
  // แท่งที่อยู่ต่ำกว่าได้แสงช้ากว่าเล็กน้อย แสงจึงเอียงต่อกันทั้งจอ
  const start = at && -SHINE - at.x - at.y * SLANT;
  return <View ref={box} onLayout={() => box.current?.measureInWindow((x, y) => setAt(current => current?.x === x && current.y === y ? current : { x, y }))}
    style={[styles.bone, { backgroundColor: base }, style]}>
    {!reduced && start !== null && <Animated.View pointerEvents="none" style={[styles.shine, { transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [start, start + SHINE + width + height * SLANT] }) }] }]}>
      <Svg width={SHINE} height="100%" preserveAspectRatio="none" viewBox="0 0 1 1">
        <Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={light} stopOpacity={0} /><Stop offset="0.5" stopColor={light} /><Stop offset="1" stopColor={light} stopOpacity={0} /></LinearGradient></Defs>
        <Rect width="1" height="1" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>}
  </View>;
}

// แทนข้อความหนึ่งบรรทัด ส่งสไตล์ของข้อความจริงมาแล้วบรรทัดสูงเท่ากันเอง
export function TextBone({ like, width }: { like?: StyleProp<TextStyle>; width: DimensionValue }) {
  const { fontScale } = useWindowDimensions();
  const text = StyleSheet.flatten(like) ?? {};
  const size = text.fontSize ?? 16;
  return <View style={[styles.line, { width, height: (text.lineHeight ?? Math.ceil(size * 1.5)) * fontScale, paddingHorizontal: text.paddingHorizontal }]}>
    <Bone style={{ height: size * 0.78 * fontScale }} />
  </View>;
}

const styles = StyleSheet.create({
  bone: { overflow: 'hidden', borderRadius: 6 },
  shine: { position: 'absolute', top: 0, bottom: 0, left: 0, width: SHINE },
  line: { maxWidth: '100%', justifyContent: 'center' },
});
