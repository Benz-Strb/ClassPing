import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import { fontAssets, themed, useTheme } from './src/ui/theme';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import { onSessionEnded } from './src/lib/session';
import { forgetAll } from './src/lib/memory';
import { loadPreferences, useLang, useScheme } from './src/lib/preferences';
import { LoginScreen } from './src/screens/LoginScreen';
import { AuthEntrance } from './src/ui/AuthEntrance';
import { MeScreen } from './src/screens/MeScreen';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

// เปลี่ยนภาษาหรือโหมดแล้วหน้าใหม่ค่อยๆ ชัดขึ้นมา หน้าเข้าสู่ระบบขยับเฉพาะข้อความเอง
function useLookChange(onLogin: boolean) {
  const look = `${useLang()} ${useScheme()}`;
  const shown = useRef(look);
  const [opacity] = useState(() => new Animated.Value(1));
  const reduced = useRef(true);
  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced.current = value; });
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) reduced.current = value; }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);
  useLayoutEffect(() => {
    if (shown.current === look) return;
    const modeChanged = shown.current.split(' ')[1] !== look.split(' ')[1];
    shown.current = look;
    if (reduced.current || onLogin) return;
    opacity.setValue(modeChanged ? 0 : 0.25);
    const animation = Animated.timing(opacity, { toValue: 1, duration: modeChanged ? 480 : 360, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => { animation.stop(); opacity.setValue(1); };
  }, [look, onLogin, opacity]);
  return opacity;
}

export default function App() {
  const styles = useStyles();
  const { colors } = useTheme();
  const scheme = useScheme();
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const fade = useLookChange(session === null);
  const [loginError, setLoginError] = useState<string | null>(null);

  const userId = useRef<string | null>(null);

  useEffect(() => { void loadPreferences().finally(() => setReady(true)); }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // เปลี่ยนคนใช้แล้วต้องไม่เห็นข้อมูลของคนก่อน
      const nextId = next?.user.id ?? null;
      if (nextId !== userId.current) forgetAll();
      userId.current = nextId;
      setSession(next);
      if (event === 'SIGNED_IN') setLoginError(null);
    });
    const stop = onSessionEnded((message) => {
      forgetAll();
      userId.current = null;
      setLoginError(message);
      setSession(null);
    });
    return () => { stop(); data.subscription.unsubscribe(); };
  }, []);

  return (
    <SafeAreaProvider>
    <View style={[styles.root, session === null && styles.login]}>
    <Animated.View style={[styles.root, { opacity: fade }]}>
    <SafeAreaView edges={session && fontsLoaded || session === null ? [] : ['top', 'left', 'right']} style={styles.root}>
      {!fontsLoaded && !fontError || session === undefined || !ready ? (
        <ActivityIndicator color={colors.action} style={styles.root} />
      ) : session ? (
        <AuthEntrance key={session.user.id}>{onReady => <SafeAreaView edges={['top', 'left', 'right']} style={styles.authenticatedScreen}><MeScreen onReady={onReady} /></SafeAreaView>}</AuthEntrance>
      ) : (
        <LoginScreen key={loginError ?? ''} error={loginError} />
      )}
      <StatusBar style={session === null || scheme === 'dark' ? 'light' : 'dark'} />
    </SafeAreaView>
    </Animated.View>
    </View>
    </SafeAreaProvider>
  );
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  login: { backgroundColor: '#102133' },
  authenticatedScreen: { flex: 1, backgroundColor: colors.surface },
}));
