import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { setLang, useLang, useT } from '../lib/preferences';
import { LANGUAGES } from '../lib/translate';
import { Pressable, Text } from './primitives';
import { themed } from './theme';

const PAD = 4;

export function LanguagePicker() {
  const styles = useStyles();
  const t = useT();
  const lang = useLang();
  const at = LANGUAGES.findIndex(item => item.code === lang);
  const [width, setWidth] = useState(0);
  const [slide] = useState(() => new Animated.Value(at));
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value); }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (reduced) { slide.setValue(at); return; }
    const animation = Animated.timing(slide, { toValue: at, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [at, reduced, slide]);

  const step = Math.max(0, (width - PAD * 2) / LANGUAGES.length);
  return <View accessibilityRole="radiogroup" accessibilityLabel={t('ภาษา')} style={styles.track} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {step > 0 && <Animated.View pointerEvents="none" style={[styles.pill, { width: step, transform: [{ translateX: Animated.multiply(slide, step) }] }]} />}
    {LANGUAGES.map(item => {
      const selected = item.code === lang;
      return <Pressable key={item.code} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setLang(item.code)} style={styles.option}>
        <Text maxFontSizeMultiplier={1.4} style={[styles.label, selected && styles.selected]}>{item.name}</Text>
      </Pressable>;
    })}
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  track: { flexDirection: 'row', padding: PAD, borderRadius: 14, backgroundColor: colors.background },
  pill: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 10, backgroundColor: colors.raised, boxShadow: '0 2px 5px rgba(22,42,62,0.12)' },
  option: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 14, lineHeight: 22, color: colors.muted },
  selected: { color: colors.action, fontWeight: '600' },
}));
