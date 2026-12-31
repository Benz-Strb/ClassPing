import { FixedScheme, themes } from '../ui/theme';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Animated, Easing, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { CLOCK_MS, LoginClockIntro } from '../ui/LoginClockIntro';
import { LoginLogo } from '../ui/LoginLogo';
import { LoginRoom } from '../ui/LoginRoom';
import { classroomLayout, ROOM } from '../lib/classroom';
import { Pressable, Text } from '../ui/primitives';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from '../lib/supabase';
import { loginErrorMessage } from '../lib/errors';
import { getMobileAuthRedirectUri } from '../lib/auth-redirect';
import { finishSignIn, GOOGLE_PARAMS, openSignIn } from '../lib/sign-in-return';
import type { LoginDrop } from '../ui/login-drop';
import { LoginDropScene } from '../ui/LoginDropScene';
import { LanguageMenu } from '../ui/LanguageMenu';
import { TextSwap } from '../ui/TextSwap';
import { useLang, useT } from '../lib/preferences';
import { useInsets, useScreenSize } from '../ui/screen';

// หน้าเข้าสู่ระบบมีสีของตัวเอง ใช้เหมือนกันทั้งสองโหมด
const { colors } = themes.light;

WebBrowser.maybeCompleteAuthSession();

interface Props {
  error: string | null;
  // ส่งมาเมื่อเข้าสู่ระบบแล้ว หน้านี้กำลังเปลี่ยนเป็นหน้าแอป
  drop?: LoginDrop;
  preparing?: boolean;
  // แอปเพิ่งกลับมาจากหน้า Google กำลังเข้าสู่ระบบให้
  returning?: boolean;
}

export function LoginScreen({ error: initialError, drop, preparing = false, returning = false }: Props) {
  const t = useT();
  const lang = useLang();
  const insets = useInsets();
  const [opened, setLoading] = useState(false);
  const signingIn = opened || returning;
  const loading = signingIn || !!drop;
  const [error, setError] = useState(initialError);
  const { width, height } = useScreenSize();
  const { logo, board, upright } = useMemo(() => classroomLayout(width, height, insets.top), [height, insets.top, width]);
  // ข้อความเตือนหรือตัวอักษรใหญ่ทำให้กระดานสูงขึ้น ห้องวาดตามขนาดจริง
  const [grown, setGrown] = useState(0);
  const drawn = useMemo(() => ({ ...board, height: Math.max(board.height, grown) }), [board, grown]);

  const entrance = useRef(new Animated.Value(1)).current;
  const press = useRef(new Animated.Value(1)).current;
  const [reduced, setReduced] = useState<boolean | null>(null);
  const motionReduced = reduced !== false;
  const [pressing, setPressing] = useState(false);
  const waitingMotion = useRef(new Animated.Value(0)).current;
  const waiting = drop ? preparing : signingIn;
  const drift = Animated.multiply(waitingMotion, drop ? drop.fold.interpolate({ inputRange: [0, 0.2, 1], outputRange: [1, 0, 0] }) : 1);
  const waitingTransform = [
    { translateY: drift.interpolate({ inputRange: [-1, 0, 1], outputRange: [2, 0, 2] }) },
    { rotate: drift.interpolate({ inputRange: [-1, 0, 1], outputRange: ['-5deg', '0deg', '5deg'] }) },
  ];

  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    const update = (state: string) => {
      animation?.stop();
      if (!waiting || motionReduced || state !== 'active') {
        animation = Animated.timing(waitingMotion, { toValue: 0, duration: motionReduced ? 0 : 140, useNativeDriver: true });
      } else {
        animation = Animated.loop(Animated.sequence([
          Animated.timing(waitingMotion, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(waitingMotion, { toValue: -1, duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(waitingMotion, { toValue: 0, duration: 550, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]));
      }
      animation.start();
    };
    update(AppState.currentState ?? 'active');
    const subscription = AppState.addEventListener('change', update);
    return () => { animation?.stop(); subscription.remove(); };
  }, [waiting, motionReduced, waitingMotion]);

  useEffect(() => {
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    const updateMotion = (reduced: boolean) => {
      setReduced(reduced);
      animation?.stop();
      entrance.setValue(1);
      press.setValue(1);
      if (reduced || !active || drop) return;
      entrance.setValue(0);
      animation = Animated.timing(entrance, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true });
      animation.start();
    };
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', updateMotion);
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) updateMotion(value); }).catch(() => {});
    return () => { active = false; subscription.remove(); animation?.stop(); press.stopAnimation(); };
  }, [entrance, press, drop]);

  function animatePress(pressed: boolean) {
    setPressing(pressed);
    if (motionReduced) return;
    Animated.timing(press, { toValue: pressed ? 0.97 : 1, duration: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }

  async function signIn() {
    setLoading(true);
    setError(null);
    try {
      if (Platform.OS === 'web') {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: `${window.location.origin}${window.location.pathname}`, queryParams: GOOGLE_PARAMS },
        });
        if (error) throw error;
        return;
      }

      const redirectTo = getMobileAuthRedirectUri(isRunningInExpoGo(), Constants.expoConfig?.hostUri);
      const url = await openSignIn(redirectTo);
      // Android ถ้าแยกแท็บไว้นอกแอป แท็บเก่าจะค้างอยู่ เลือกบัญชีผิดแล้วกดใหม่จะเจอหน้าเดิมที่หมดอายุ เข้าไม่ได้สักที
      const result = await WebBrowser.openAuthSessionAsync(url, redirectTo, { useProxyActivity: false, showInRecents: true });
      // ปิดหน้า Google เอง หรือแค่สลับกลับมาดูแอป ถ้าเลือกบัญชีทีหลัง watchSignInReturn รับต่อให้
      if (result.type !== 'success') return;
      await finishSignIn(result.url);
    } catch (e) {
      setError(loginErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <FixedScheme value="light">
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <ScrollView bounces={false} overScrollMode="never" contentContainerStyle={{ minHeight: height }}>
      <LoginRoom width={width} height={Math.max(height, drawn.y + drawn.height + insets.bottom + 24)} board={drawn} logo={logo} reduced={reduced} gathered={pressing || loading} delay={error ? 900 : CLOCK_MS}>
        <View style={{ marginTop: logo.y, alignSelf: 'center' }}>
          <LoginLogo size={logo.size} reduced={motionReduced} style={[{ transform: waitingTransform }, drop && styles.gone]} />
        </View>
        <View testID="login-board" onLayout={({ nativeEvent }) => setGrown(nativeEvent.layout.height)} style={[styles.board, { marginTop: board.y - logo.y - logo.size, width: board.width, minHeight: board.height }, upright ? styles.narrow : { paddingLeft: board.width * 0.3, paddingRight: board.width * 0.07 }]}>
      <Animated.View style={drop && {
        transformOrigin: 'center bottom',
        opacity: drop.fold.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 0.9, 0] }),
        transform: [{ perspective: 900 }, { translateY: drop.fold.interpolate({ inputRange: [0, 1], outputRange: [0, 36] }) }, { rotateX: drop.fold.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-78deg'] }) }],
      }}>
        <Animated.View style={[styles.form, { opacity: entrance.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }), transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
          {error && <View style={styles.errorBox}><Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{t(error)}</Text></View>}
          <Animated.View style={{ transform: [{ scale: press }] }}>
            <Pressable still accessibilityRole="button" accessibilityLabel={t("เข้าสู่ระบบด้วย Google")} accessibilityState={{ disabled: loading, busy: loading }} style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={signIn} onPressIn={() => animatePress(true)} onPressOut={() => animatePress(false)} disabled={loading}>
              <View style={styles.googleMark}>{loading ? <ActivityIndicator color={colors.ink} /> : <Svg width={21} height={21} viewBox="0 0 24 24" accessible={false}>
                <Path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z" />
                <Path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.76-5.6-4.13H3.05v2.59A10 10 0 0 0 12 22Z" />
                <Path fill="#FBBC05" d="M6.4 13.91a6 6 0 0 1 0-3.82V7.5H3.05a10 10 0 0 0 0 9l3.35-2.59Z" />
                <Path fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.5l3.35 2.59C7.19 7.72 9.4 5.96 12 5.96Z" />
              </Svg>}</View>
              <TextSwap id={`${lang} ${loading}`} reduced={motionReduced}><Text style={styles.buttonText}>{t(loading ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google')}</Text></TextSwap>
            </Pressable>
          </Animated.View>
          <TextSwap id={lang} order={1} reduced={motionReduced}><Text style={styles.subtitle}>{t('สำหรับบัญชี')} <Text style={styles.domain}>@dpu.ac.th</Text></Text></TextSwap>
        </Animated.View>
      </Animated.View>
        </View>
      </LoginRoom>
      </ScrollView>
      <LanguageMenu reduced={motionReduced} disabled={loading} />
      {!motionReduced && <LoginClockIntro hidden={loading || !!error} />}
      {drop && <LoginDropScene drop={drop} logo={logo} tilt={waitingTransform} />}
    </View>
    </FixedScheme>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ROOM.wall, overflow: 'hidden' },
  gone: { opacity: 0 },
  board: { alignSelf: 'center', justifyContent: 'center', paddingVertical: 20 },
  // แถวล่างของกระดานเป็นช่องเช็กชื่อ
  narrow: { paddingTop: 14, paddingBottom: 48, paddingHorizontal: 18 },
  form: { gap: 10, alignItems: 'stretch', width: '100%', maxWidth: 420, alignSelf: 'center' },
  subtitle: { fontSize: 13, lineHeight: 22, color: '#DCEBF8', textAlign: 'center' },
  domain: { fontSize: 13, color: colors.surface, fontWeight: '500' },
  errorBox: { padding: 12, backgroundColor: colors.dangerBg, borderRadius: 12 },
  error: { fontSize: 15, lineHeight: 24, color: colors.danger },
  button: { minHeight: 60, backgroundColor: colors.surface, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 46, justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  googleMark: { position: 'absolute', left: 14, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: colors.ink, fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
