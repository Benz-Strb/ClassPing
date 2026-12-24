import { createContext, useContext } from 'react';
import { useScheme as useChosenScheme, type Scheme } from '../lib/preferences';

// ฟ้าโทนเดียวกับเว็บ (apps/web/src/app/globals.css) แต่ปุ่มและการ์ดเด่นใช้ฟ้าที่อ่อนกว่ากรมของเว็บ
const lightColors = {
  background: '#F4F7FA', surface: '#FFFFFF', raised: '#FFFFFF', ink: '#17293B', muted: '#566879',
  border: '#E2E9F0', outline: '#8BA3B9', action: '#1F5C94', fill: '#3474B4', chart: '#4F90D2',
  selected: '#E6F0F9', onAction: '#FFFFFF', danger: '#B82828', dangerBg: '#FDECEC',
  success: '#0F7A53', successBg: '#E9F7F1',
  warning: '#92580A', warningBg: '#FEF5E4', infoBg: '#E6F0F9',
  actionFill: '#A9CCEB', focus: 'rgba(169,204,235,0.5)',
  identity: '#17293B', subtle: '#F8FAFC', onSelected: '#1F5C94',
};
export type Colors = typeof lightColors;

// action คือสีตัวหนังสือและเส้น ส่วน fill คือพื้นปุ่ม โหมดมืดใช้คนละสีให้อ่านออกทั้งคู่
const darkColors: Colors = {
  background: '#111824', surface: '#1B2433', raised: '#34455F', ink: '#EEF3FB', muted: '#A9B6CA',
  border: '#2C384C', outline: '#64748F', action: '#9CC6F5', fill: '#3A78BC', chart: '#76B0EC',
  selected: '#263B58', onAction: '#FFFFFF', danger: '#FF9F94', dangerBg: '#3F252D',
  success: '#7AD8B0', successBg: '#1B3B37',
  warning: '#FFCD73', warningBg: '#3D3424', infoBg: '#263B58',
  actionFill: '#34557F', focus: 'rgba(156,198,245,0.28)',
  identity: '#EEF3FB', subtle: '#202A3B', onSelected: '#BBDAFA',
};

function makeTheme(colors: Colors, dark: boolean) {
  const workspace = {
    background: colors.background,
    tint: dark ? '#22344F' : '#DDEBF7',
    band: dark ? '#22395A' : '#CFE2F3',
    onBand: dark ? '#B9C9DF' : '#3D5A75',
    // เงาของแถบที่ลอยเหนือเนื้อหา
    floatShadow: dark ? '0 10px 28px rgba(0,0,0,0.5)' : '0 8px 26px rgba(22,42,62,0.16)',
    selectedStrong: dark ? '#30496C' : '#CFE2F3',
    divider: colors.border,
    title: colors.ink,
    camera: '#142638',
    cameraActive: '#AACCEB',
    cameraComplete: '#82D9BC',
    cameraScrim: 'rgba(20,38,56,0.82)',
  };
  // การ์ดคาบถัดไป จุดเด่นจุดเดียวของหน้าแรก
  const hero = dark
    ? { background: '#2C5484', ink: '#FFFFFF', muted: '#CFE2F3', track: 'rgba(207,226,243,0.2)', panel: '#1E3857', accent: '#9CC6F5' }
    : { background: '#BAD7F0', ink: '#17293B', muted: '#36516B', track: 'rgba(23,41,59,0.12)', panel: '#FFFFFF', accent: '#3474B4' };
  // แท่งเทาระหว่างโหลด สีเดียวกับเว็บ บนพื้นฟ้าใช้สีโปร่งให้กลืนกับพื้น
  const bone = dark
    ? { plain: { base: '#2A3548', light: '#3A475D' }, band: { base: 'rgba(238,243,251,0.15)', light: 'rgba(238,243,251,0.16)' }, hero: { base: 'rgba(238,243,251,0.17)', light: 'rgba(238,243,251,0.16)' } }
    : { plain: { base: '#E2E4E7', light: '#F3F4F5' }, band: { base: 'rgba(23,41,59,0.15)', light: 'rgba(255,255,255,0.4)' }, hero: { base: 'rgba(23,41,59,0.15)', light: 'rgba(255,255,255,0.4)' } };
  return {
    colors,
    workspace,
    hero,
    bone,
    cardSurface: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      boxShadow: dark ? '0 10px 28px -14px rgba(0,4,14,0.7)' : '0 1px 3px rgba(22,42,62,0.04), 0 8px 24px -6px rgba(22,42,62,0.07)',
    },
    typography: {
      pageTitle: { fontSize: 26, lineHeight: 38, fontWeight: '600', color: workspace.title },
      sectionTitle: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: workspace.title },
    } as const,
  };
}

export type Theme = ReturnType<typeof makeTheme>;
export const themes: Record<Scheme, Theme> = { light: makeTheme(lightColors, false), dark: makeTheme(darkColors, true) };

// หน้าที่ใช้สีเดียวทุกโหมด เช่นหน้าเข้าสู่ระบบ
export const FixedScheme = createContext<Scheme | null>(null);
function useScheme() {
  const fixed = useContext(FixedScheme);
  const chosen = useChosenScheme();
  return fixed ?? chosen;
}

export const useTheme = () => themes[useScheme()];

// สไตล์ที่ใช้สีของโหมด สร้างครั้งเดียวต่อโหมดแล้วใช้ซ้ำ
export function themed<T>(make: (theme: Theme) => T) {
  const made: Partial<Record<Scheme, T>> = {};
  return function useStyles(): T {
    const scheme = useScheme();
    return (made[scheme] ??= make(themes[scheme]));
  };
}

export const layout = { compact: 360, tablet: 768, desktop: 1024, content: 1040, form: 560, target: 48 } as const;
// ขอบซ้ายขวาของหน้า หัวด้านบนใช้ค่าเดียวกันจะได้ตรงกัน
export const pageGutter = (width: number) => width < layout.compact ? 14 : width < layout.tablet ? 18 : 32;

export const fontAssets = {
  'Kanit-Regular': require('../../assets/fonts/Kanit-400.ttf'),
  'Kanit-Medium': require('../../assets/fonts/Kanit-500.ttf'),
  'Kanit-SemiBold': require('../../assets/fonts/Kanit-600.ttf'),
  'Kanit-Bold': require('../../assets/fonts/Kanit-700.ttf'),
  'Geist-Regular': require('../../assets/fonts/Geist-400.ttf'),
  'Geist-Medium': require('../../assets/fonts/Geist-500.ttf'),
  'Geist-SemiBold': require('../../assets/fonts/Geist-600.ttf'),
  'Geist-Bold': require('../../assets/fonts/Geist-700.ttf'),
};
