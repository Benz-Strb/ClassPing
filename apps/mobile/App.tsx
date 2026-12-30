import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet } from 'react-native';
import { useFonts } from 'expo-font';
import { fontAssets, themed, useTheme } from './src/ui/theme';
import { LookStage } from './src/ui/LookChange';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import { onSessionEnded, savedSession } from './src/lib/session';
import { watchSignInReturn } from './src/lib/sign-in-return';
import { ROOM } from './src/lib/classroom';
import { forgetAll } from './src/lib/memory';
import { loadPreferences, useScheme } from './src/lib/preferences';
import { dropDevice } from './src/lib/push';
import { LoginScreen } from './src/screens/LoginScreen';
import { AuthEntrance } from './src/ui/AuthEntrance';
import { MeScreen } from './src/screens/MeScreen';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

const DROP_RETRY_MS = 30_000;

export default function App() {
  const styles = useStyles();
  const { colors } = useTheme();
  const scheme = useScheme();
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [loginError, setLoginError] = useState<string | null>(null);
  // กลับมาจากหน้า Google แล้ว กำลังแลกรหัส
  const [returning, setReturning] = useState(false);

  const userId = useRef<string | null>(null);

  useEffect(() => { void loadPreferences().finally(() => setReady(true)); }, []);

  useEffect(() => {
    void savedSession().then((saved) => {
      userId.current ??= saved?.user.id ?? null;
      setSession(current => current === undefined ? saved : current);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // ค่าตั้งต้นใช้จาก savedSession อันนี้เป็นว่างเมื่อไม่มีเน็ต
      if (event === 'INITIAL_SESSION') return;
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

  // ออกตอนไม่มีเน็ตเครื่องยังเลิกรับไม่ได้ ลองซ้ำจนกว่าจะได้
  useEffect(() => {
    if (session !== null) return;
    void dropDevice();
    const timer = setInterval(() => void dropDevice(), DROP_RETRY_MS);
    return () => clearInterval(timer);
  }, [session]);

  // บนเว็บ supabase อ่านรหัสจากที่อยู่หน้าเว็บให้เอง
  useEffect(() => Platform.OS === 'web' ? undefined : watchSignInReturn({
    onStart: () => { setLoginError(null); setReturning(true); },
    onEnd: (message) => { setReturning(false); setLoginError(message); },
  }), []);

  return (
    <SafeAreaProvider>
    <LookStage style={[styles.root, session === null && styles.login]}>
    <SafeAreaView edges={session && fontsLoaded || session === null ? [] : ['top', 'left', 'right']} style={styles.root}>
      {!fontsLoaded && !fontError || session === undefined || !ready ? (
        <ActivityIndicator color={colors.action} style={styles.root} />
      ) : session ? (
        <AuthEntrance key={session.user.id}>{onReady => <SafeAreaView edges={['left', 'right']} style={styles.authenticatedScreen}><MeScreen onReady={onReady} /></SafeAreaView>}</AuthEntrance>
      ) : (
        <LoginScreen key={loginError ?? ''} error={loginError} returning={returning} />
      )}
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
    </SafeAreaView>
    </LookStage>
    </SafeAreaProvider>
  );
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  login: { backgroundColor: ROOM.wall },
  authenticatedScreen: { flex: 1, backgroundColor: colors.surface },
}));
