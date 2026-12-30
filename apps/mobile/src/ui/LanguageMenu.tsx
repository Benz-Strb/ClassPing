import { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Platform, StyleSheet, View } from 'react-native';
import { setLang, useLang, useT } from '../lib/preferences';
import { LANGUAGES, type Lang } from '../lib/translate';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { TextSwap } from './TextSwap';
import { useInsets } from './screen';
import { themes } from './theme';

// หน้าเข้าสู่ระบบมีสีของตัวเอง ใช้เหมือนกันทั้งสองโหมด
const { colors } = themes.light;

const SHORT: Record<Lang, string> = { th: 'TH', en: 'EN', zh: '中' };

// ปุ่มรูปโลกมุมขวาบนของหน้าเข้าสู่ระบบ กดแล้วเมนูภาษากางออกจากปุ่ม
export function LanguageMenu({ reduced, disabled }: { reduced: boolean; disabled: boolean }) {
  const t = useT();
  const lang = useLang();
  const { top, right } = useInsets();
  const [wanted, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const open = wanted && !disabled;
  const [unfold] = useState(() => new Animated.Value(0));
  const [spin] = useState(() => new Animated.Value(0));
  const turned = useRef(lang);

  useEffect(() => {
    if (open) setMounted(true);
    const animation = Animated.timing(unfold, {
      toValue: open ? 1 : 0, duration: reduced ? 0 : open ? 300 : 200,
      easing: open ? Easing.bezier(0.2, 0.9, 0.3, 1) : Easing.out(Easing.quad), useNativeDriver: true,
    });
    animation.start(({ finished }) => { if (finished && !open) setMounted(false); });
    return () => animation.stop();
  }, [open, reduced, unfold]);

  // ลูกโลกหมุนหนึ่งรอบเมื่อเปลี่ยนภาษา
  useEffect(() => {
    if (turned.current === lang) return;
    turned.current = lang;
    if (reduced) return;
    spin.setValue(0);
    const animation = Animated.timing(spin, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [lang, reduced, spin]);

  useEffect(() => {
    if (!open || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setOpen(false); return true; });
    return () => back.remove();
  }, [open]);

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    {open && <Pressable still accessible={false} tabIndex={-1} style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />}
    <View pointerEvents="box-none" style={[styles.corner, { top: top + 8, right: right + 16 }]}>
      <Pressable still accessibilityRole="button" accessibilityLabel={`${t('ภาษา')}: ${LANGUAGES.find(item => item.code === lang)?.name}`} accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={() => setOpen(!open)} style={({ pressed }) => [styles.trigger, (open || pressed) && styles.triggerActive]}>
        <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}><AppIcon name="globe" size={20} color={colors.ink} /></Animated.View>
        <TextSwap id={lang} reduced={reduced}><Text maxFontSizeMultiplier={1.3} style={styles.code}>{SHORT[lang]}</Text></TextSwap>
      </Pressable>
      {(open || mounted) && <Animated.View accessibilityRole="radiogroup" accessibilityLabel={t('ภาษา')} pointerEvents={open ? 'auto' : 'none'} style={[styles.menu, {
        opacity: unfold,
        transform: [{ translateY: unfold.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }, { scale: unfold.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }],
      }]}>
        {LANGUAGES.map((item, index) => {
          const selected = item.code === lang;
          const from = 0.15 + index * 0.15;
          return <Animated.View key={item.code} style={{
            opacity: unfold.interpolate({ inputRange: [0, from, from + 0.5, 1], outputRange: [0, 0, 1, 1] }),
            transform: [{ translateY: unfold.interpolate({ inputRange: [0, from, 1], outputRange: [-8, -8, 0] }) }],
          }}>
            <Pressable still accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => { setLang(item.code); setOpen(false); }} style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
              <Text maxFontSizeMultiplier={1.4} style={[styles.name, selected && styles.selectedName]}>{item.name}</Text>
              {selected && <AppIcon name="check" size={18} color={colors.action} />}
            </Pressable>
          </Animated.View>;
        })}
      </Animated.View>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', alignItems: 'flex-end', gap: 8 },
  trigger: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, borderRadius: 22, borderWidth: 1, borderColor: '#C9D6E2', backgroundColor: colors.surface },
  triggerActive: { backgroundColor: colors.selected },
  code: { minWidth: 20, textAlign: 'center', fontSize: 13, lineHeight: 20, fontWeight: '600', color: colors.ink },
  menu: { width: 184, padding: 6, gap: 2, borderRadius: 18, backgroundColor: colors.surface, boxShadow: '0 12px 32px rgba(22,42,62,0.24)', transformOrigin: 'top right' },
  option: { minHeight: 46, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12 },
  selected: { backgroundColor: colors.selected },
  pressed: { backgroundColor: '#DDEBF7' },
  name: { fontSize: 15, lineHeight: 24, color: colors.ink },
  selectedName: { color: colors.onSelected, fontWeight: '600' },
});
