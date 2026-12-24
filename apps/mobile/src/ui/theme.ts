import { createContext, useContext } from 'react';
import { useScheme as useChosenScheme, type Scheme } from '../lib/preferences';

const lightColors = {
  background: '#F3F6FA', surface: '#FFFFFF', raised: '#FFFFFF', ink: '#162A3E', muted: '#51667C',
  border: '#DCE5F0', outline: '#8299B2', action: '#275380', fill: '#275380',
  selected: '#E6F0FA', onAction: '#FFFFFF', danger: '#B82828', dangerBg: '#FDECEC',
  success: '#0F7A53', successBg: '#E9F7F1',
  warning: '#92580A', warningBg: '#FEF5E4', infoBg: '#EAF3FB',
  actionFill: '#AACCEB', focus: 'rgba(39,83,128,0.16)',
  identity: '#162A3E', subtle: '#F8FAFD', onSelected: '#1D4166',
};
export type Colors = typeof lightColors;

// action คือสีตัวหนังสือและเส้น ส่วน fill คือพื้นปุ่ม โหมดมืดใช้คนละสีให้อ่านออกทั้งคู่
const darkColors: Colors = {
  background: '#0B101A', surface: '#141B29', raised: '#2B3D5E', ink: '#EEF3FB', muted: '#9DABC2',
  border: '#232E42', outline: '#4F6080', action: '#8CBAFF', fill: '#2F6FE0',
  selected: '#1E2F4E', onAction: '#FFFFFF', danger: '#FF9385', dangerBg: '#351F28',
  success: '#7AD8B0', successBg: '#16312D',
  warning: '#FFCD73', warningBg: '#2F2A22', infoBg: '#1A2F52',
  actionFill: '#2A4470', focus: 'rgba(140,186,255,0.24)',
  identity: '#EEF3FB', subtle: '#192233', onSelected: '#8CBAFF',
};

function makeTheme(colors: Colors, dark: boolean) {
  const workspace = {
    background: colors.background,
    tint: dark ? '#1B3560' : '#DCE8F6',
    onTint: dark ? '#B3C4DF' : colors.muted,
    divider: colors.border,
    title: colors.ink,
    camera: '#142638',
    cameraActive: '#AACCEB',
    cameraComplete: '#82D9BC',
    cameraScrim: 'rgba(20,38,56,0.82)',
  };
  return {
    colors,
    workspace,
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
