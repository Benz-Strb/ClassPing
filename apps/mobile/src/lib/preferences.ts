import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useSyncExternalStore } from 'react';
import { Appearance, Platform } from 'react-native';
import { MESSAGES } from './messages';
import { asLang, createTranslate, type Lang } from './translate';

export type Scheme = 'light' | 'dark';
interface Preferences { lang: Lang; scheme: Scheme }

const KEY = 'classping-preferences';
const listeners = new Set<() => void>();
let current: Preferences = { lang: 'th', scheme: 'light' };

function apply(next: Preferences) {
  // แป้นพิมพ์และหน้าต่างของเครื่องเปลี่ยนสีตามแอป
  if (Platform.OS !== 'web') Appearance.setColorScheme(next.scheme);
  current = next;
  listeners.forEach(notify => notify());
}

function change(part: Partial<Preferences>) {
  apply({ ...current, ...part });
  // เก็บไม่ได้ก็ยังใช้ต่อได้จนปิดแอป
  AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
}

export async function loadPreferences() {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(KEY) ?? '{}');
    apply({ lang: asLang(saved.lang), scheme: saved.scheme === 'dark' ? 'dark' : 'light' });
  } catch {
    apply(current);
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

const getLang = () => current.lang;
const getScheme = () => current.scheme;
export const useLang = () => useSyncExternalStore(subscribe, getLang, getLang);
export const useScheme = () => useSyncExternalStore(subscribe, getScheme, getScheme);
export const setLang = (lang: Lang) => { if (lang !== current.lang) change({ lang }); };
export const setScheme = (scheme: Scheme) => { if (scheme !== current.scheme) change({ scheme }); };

const translate = createTranslate(MESSAGES);

export function useT() {
  const lang = useLang();
  return useCallback((text: string) => translate(text, lang), [lang]);
}
