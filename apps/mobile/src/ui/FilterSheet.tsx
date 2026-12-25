import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, PanResponder, Platform, ScrollView, StyleSheet, View, type PanResponderCallbacks } from 'react-native';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { MOTION, ON_SCREEN, SETTLE, useReducedMotion } from './motion';
import { Pressable, Text } from './primitives';
import { useCover } from './swipe';
import { themed, useTheme } from './theme';
import { useInsets, useScreenSize } from './screen';

// key คือช่องของตัวกรอง ค่า null คือไม่กรอง
export type FilterGroup<F> = { key: keyof F & string; label: string } & (
  | { empty: string; options: { value: string; label: string }[]; calendar?: undefined }
  // text คือคำที่ขึ้นบนป้ายเมื่อเลือกแล้ว
  | { text: string; calendar: ReactNode; options?: undefined }
);

interface Props<F> {
  title: string;
  value: F;
  // ค่าหลังกดล้าง
  cleared: F;
  groups: (draft: F, change: (next: Partial<F>) => void) => FilterGroup<F>[];
  count: (draft: F) => number;
  show: (count: number) => string;
  none: string;
  onApply: (next: F) => void;
}

// หัวข้อกับปุ่มตัวกรอง กดแล้วเปิดแผ่นจากด้านล่าง เลือกให้ครบแล้วค่อยกดดูผล ปิดโดยไม่กดคือไม่เปลี่ยน
export function Filterable<F extends object>({ title, value, cleared, groups, count, show, none, onApply }: Props<F>) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const change = (next: Partial<F>) => setDraft(current => ({ ...current, ...next }));
  const picked = groups(value, () => {}).filter(({ key }) => value[key] !== null);
  const found = count(draft);
  return <View style={styles.root}>
    <View style={styles.head}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      <Pressable accessibilityLabel={picked.length ? `${t('ตัวกรอง')} ${picked.length}` : t('ตัวกรอง')} accessibilityState={{ expanded: open }} onPress={() => { setDraft(value); setOpen(true); }} style={styles.toggle}>
        <AppIcon name="filter" size={18} color={colors.ink} /><Text style={styles.toggleText}>{t('ตัวกรอง')}</Text>
        {picked.length > 0 && <Text style={styles.badge}>{picked.length}</Text>}
      </Pressable>
    </View>
    {picked.length > 0 && <View style={styles.wrap}>{picked.map(group => {
      const text = group.options ? group.options.find(option => option.value === value[group.key])?.label ?? '' : group.text;
      return <Pressable key={group.key} accessibilityLabel={t(`เลิกกรอง ${text}`)} onPress={() => onApply({ ...value, [group.key]: null })} style={[styles.chip, styles.chipOn]}><Text style={styles.chipTextOn}>{text}</Text><AppIcon name="close" size={15} color={colors.onSelected} /></Pressable>;
    })}</View>}
    <Sheet open={open} title={t('ตัวกรอง')} onClose={() => setOpen(false)} footer={<>
      <Pressable onPress={() => setDraft(cleared)} style={styles.clear}><Text style={styles.clearText}>{t('ล้างตัวกรอง')}</Text></Pressable>
      <Pressable disabled={found === 0} onPress={() => { onApply(draft); setOpen(false); }} style={styles.apply}><Text accessibilityLiveRegion="polite" style={styles.applyText}>{found ? show(found) : none}</Text></Pressable>
    </>}>
      {groups(draft, change).map(group => <View key={group.key} style={styles.group}>
        <Text style={styles.label}>{group.label}</Text>
        {group.options ? <View accessibilityRole="radiogroup" accessibilityLabel={group.label} style={styles.wrap}>{[{ value: null, label: group.empty }, ...group.options].map(option => {
          const selected = draft[group.key] === option.value;
          return <Pressable key={option.value ?? ''} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => change({ [group.key]: option.value } as Partial<F>)} style={[styles.chip, selected && styles.chipOn]}><Text style={selected ? styles.chipTextOn : styles.chipText}>{option.label}</Text></Pressable>;
        })}</View> : <View style={styles.calendar}>{group.calendar}</View>}
      </View>)}
    </Sheet>
  </View>;
}

// ลากหัวแผ่นลงเกินระยะนี้หรือปัดเร็วๆ คือปิด
const DRAG_CLOSE = 90;
const PULL_CLOSE = 56;

function Sheet({ open, title, footer, onClose, children }: { open: boolean; title: string; footer: ReactNode; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useInsets();
  const still = useReducedMotion();
  const { height: screen } = useScreenSize();
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState(0);
  const [displayed, setDisplayed] = useState(ON_SCREEN);
  const [y] = useState(() => new Animated.Value(screen));
  if (open && !mounted) setMounted(true);
  const ready = height > 0 && displayed;

  // รู้ความสูงแล้วค่อยเลื่อนขึ้น ปิดแล้วเลื่อนลงให้พ้นจอก่อนเอาออก
  const tall = useRef(0);
  useEffect(() => {
    if (!mounted || !ready) return;
    const animation = Animated.timing(y, { toValue: open ? 0 : tall.current, duration: still ? 0 : open ? MOTION.slide : MOTION.release, easing: SETTLE, useNativeDriver: true });
    animation.start(({ finished }) => { if (finished && !open) { setMounted(false); setHeight(0); setDisplayed(ON_SCREEN); } });
    return () => animation.stop();
  }, [mounted, open, ready, still, y]);

  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useCover(mounted);
  // Android แย่งการลากไปเลื่อนก่อน เนื้อหาพอดีแผ่นแล้วจึงปิดการเลื่อน ให้ลากแผ่นลงได้
  const [room, setRoom] = useState(0);
  const [inside, setInside] = useState(0);
  const fits = Platform.OS === 'android' && inside <= room + 1;
  const pullable = useRef(fits);
  useEffect(() => { pullable.current = fits; });
  const [[drag, pull]] = useState(() => {
    const back = () => Animated.timing(y, { toValue: 0, duration: MOTION.release, easing: SETTLE, useNativeDriver: true }).start();
    const follow: PanResponderCallbacks = {
      onPanResponderMove: (_event, { dy }) => y.setValue(Math.max(0, dy)),
      onPanResponderRelease: (_event, { dy, vy }) => { if (dy > DRAG_CLOSE || vy > 0.6) close.current(); else back(); },
      onPanResponderTerminate: back,
    };
    return [
      PanResponder.create({ ...follow, onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: (_event, { dx, dy }) => dy > 6 && dy > Math.abs(dx) }),
      // Android ดึงเลยขอบบนไม่ได้ จึงลากทั้งแผ่นลงแทน
      PanResponder.create({ ...follow, onStartShouldSetPanResponder: () => pullable.current, onMoveShouldSetPanResponder: (_event, { dx, dy }) => pullable.current && dy > 6 && dy > Math.abs(dx) }),
    ];
  });

  return <Modal visible={mounted} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onShow={() => setDisplayed(true)} onRequestClose={onClose}>
    <View style={styles.screen}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: ready ? y.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: 'clamp' }) : 0 }]}>
        <Pressable still accessible={false} importantForAccessibility="no" onPress={onClose} style={styles.fill} />
      </Animated.View>
      <Animated.View accessibilityViewIsModal onLayout={({ nativeEvent: { layout } }) => {
        tall.current = layout.height;
        if (!height && layout.height > 0) { y.setValue(layout.height); setHeight(layout.height); }
      }} style={[styles.sheet, { maxHeight: screen - insets.top - 24, paddingBottom: Math.max(insets.bottom, 12), opacity: ready ? 1 : 0, transform: [{ translateY: y }] }]}>
        {/* iOS ยุบกล่องที่ไม่มีสีพื้น แล้วแตะที่ว่างไม่โดน */}
        <View collapsable={false} {...drag.panHandlers}>
          <View style={styles.grabber} />
          <View style={styles.sheetHead}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>{title}</Text>
            <Pressable accessibilityLabel={t('ปิด')} onPress={onClose} style={styles.close}><AppIcon name="close" size={20} color={colors.ink} /></Pressable>
          </View>
        </View>
        {/* เนื้อหาอยู่บนสุดแล้วยังดึงลงต่อ คือจะปิดแผ่น */}
        <View collapsable={false} {...pull.panHandlers} style={styles.body}><ScrollView scrollEnabled={!fits} onLayout={({ nativeEvent: { layout } }) => setRoom(layout.height)} onContentSizeChange={(_wide, high) => setInside(high)} onScrollEndDrag={({ nativeEvent }) => { if (nativeEvent.contentOffset.y < -PULL_CLOSE) onClose(); }} style={styles.body} contentContainerStyle={styles.bodyContent}>{children}</ScrollView></View>
        <View style={styles.footer}>{footer}</View>
      </Animated.View>
    </View>
  </Modal>;
}

// ปุ่มตัวกรองระหว่างโหลด
export function FilterableSkeleton({ title }: { title: string }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  return <View style={styles.head}><Text accessibilityRole="header" style={styles.heading}>{title}</Text><View style={styles.toggle}><AppIcon name="filter" size={18} color={colors.muted} /><Text style={[styles.toggleText, styles.waiting]}>{t('ตัวกรอง')}</Text></View></View>;
}

const useStyles = themed(({ colors, workspace, typography }) => StyleSheet.create({
  root: { gap: 12 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  heading: { ...typography.sectionTitle },
  toggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  toggleText: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  waiting: { color: colors.muted },
  badge: { minWidth: 20, height: 20, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 5, fontSize: 12, lineHeight: 20, fontWeight: '600', textAlign: 'center', color: colors.onAction, backgroundColor: colors.fill },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.action, backgroundColor: colors.selected },
  chipText: { fontSize: 15, lineHeight: 23 },
  chipTextOn: { fontSize: 15, lineHeight: 23, color: colors.onSelected },
  screen: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(8,16,28,0.5)' },
  fill: { flex: 1 },
  sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: colors.surface, boxShadow: workspace.floatShadow },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: 8, backgroundColor: colors.outline, opacity: 0.55 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 8, paddingVertical: 4 },
  sheetTitle: { ...typography.sectionTitle },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 20, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  group: { gap: 8 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.muted },
  // เผื่อเดือนที่มี 6 แถว เปลี่ยนเดือนแล้วปุ่มลูกศรอยู่ที่เดิม
  calendar: { minHeight: 348 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderColor: colors.border },
  clear: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 8 },
  clearText: { fontSize: 15, lineHeight: 23, fontWeight: '500', color: colors.action },
  apply: { flexGrow: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.fill },
  applyText: { fontSize: 16, lineHeight: 25, fontWeight: '500', color: colors.onAction },
}));
