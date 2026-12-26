import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Animated, Keyboard, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { MOTION, ON_SCREEN, SETTLE, useReducedMotion } from './motion';
import { Pressable } from './primitives';
import { placePopover, type Box } from '../lib/popover';
import { useCover } from './swipe';
import { themed } from './theme';
import { measureOnScreen, useInsets, useScreenSize } from './screen';

interface Props {
  open: boolean;
  // กล่องที่กดเปิด รายการลอยติดอยู่ข้างใต้หรือข้างบนกล่องนี้
  anchor: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
  minWidth?: number;
  maxHeight?: number;
  children: ReactNode;
}

// รายการที่ลอยทับหน้า ส่วนอื่นของหน้าไม่ขยับ แตะข้างนอกคือปิด
export function Popover({ open, anchor, onClose, minWidth, maxHeight, children }: Props) {
  const styles = useStyles();
  const still = useReducedMotion();
  const insets = useInsets();
  const { width, height } = useScreenSize();
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // ตอนกำลังปิดคงรายการเดิมไว้ ไม่ให้เห็นรายการเปลี่ยนก่อนหาย
  const [held, setHeld] = useState(children);
  if (open && held !== children) setHeld(children);
  const [at, setAt] = useState<Box | null>(null);
  const [content, setContent] = useState(0);
  const [displayed, setDisplayed] = useState(ON_SCREEN);
  const [unfold] = useState(() => new Animated.Value(0));
  useCover(mounted);

  // แป้นพิมพ์หุบแล้วหน้าอาจเลื่อน รอให้หุบก่อนค่อยวัด
  useEffect(() => {
    if (!open) return;
    const measure = () => { if (anchor.current) measureOnScreen(anchor.current, (x, y, w, h) => setAt({ x, y, width: w, height: h })); };
    const typing = Keyboard.isVisible();
    const hidden = typing ? Keyboard.addListener('keyboardDidHide', measure) : null;
    Keyboard.dismiss();
    if (!typing) measure();
    // บางเครื่องไม่บอกว่าแป้นพิมพ์หุบแล้ว รายการต้องเปิดได้อยู่ดี
    const late = typing ? setTimeout(measure, 500) : undefined;
    return () => { hidden?.remove(); clearTimeout(late); };
  }, [anchor, height, open, width]);

  const ready = at !== null && content > 0 && displayed;
  const finish = useRef(() => {});
  useEffect(() => { finish.current = () => { setMounted(false); setAt(null); setContent(0); setDisplayed(ON_SCREEN); }; });
  useEffect(() => {
    if (!mounted || open && !ready) return;
    const animation = Animated.timing(unfold, { toValue: open ? 1 : 0, duration: still ? 0 : open ? MOTION.release : MOTION.press, easing: SETTLE, useNativeDriver: true });
    animation.start(({ finished }) => { if (finished && !open) finish.current(); });
    return () => animation.stop();
  }, [mounted, open, ready, still, unfold]);

  const place = at && placePopover(at, { width, height, top: insets.top, bottom: insets.bottom }, { content: content + 2, minWidth, maxHeight });
  // เปิดหลังแป้นพิมพ์หุบแล้วเท่านั้น ไม่งั้นพอปิดรายการ iOS จะเรียกแป้นพิมพ์กลับมา
  return <Modal visible={mounted && at !== null} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onShow={() => setDisplayed(true)} onRequestClose={onClose}>
    <Pressable still accessible={false} tabIndex={-1} importantForAccessibility="no" onPress={onClose} style={StyleSheet.absoluteFill} />
    {place && <Animated.View accessibilityViewIsModal onAccessibilityEscape={onClose} pointerEvents={open ? 'auto' : 'none'} style={[styles.panel, { left: place.left, top: place.top, width: place.width, height: content ? place.height : undefined, transformOrigin: place.above ? 'bottom' : 'top' }, {
      opacity: unfold,
      transform: [{ translateY: unfold.interpolate({ inputRange: [0, 1], outputRange: [place.above ? 6 : -6, 0] }) }, { scale: unfold.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }],
    }]}>
      <ScrollView keyboardShouldPersistTaps="handled" decelerationRate="fast" bounces={content + 2 > place.height} onContentSizeChange={(_width, tall) => { if (open) setContent(tall); }}>{held}</ScrollView>
    </Animated.View>}
  </Modal>;
}

const useStyles = themed(({ colors, workspace }) => StyleSheet.create({
  panel: { position: 'absolute', overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface, boxShadow: workspace.floatShadow },
}));
