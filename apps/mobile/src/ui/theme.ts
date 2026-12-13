export const colors = {
  background: '#F3F6FA', surface: '#FFFFFF', ink: '#162A3E', muted: '#51667C',
  border: '#DCE5F0', outline: '#8299B2', action: '#275380', actionHover: '#1D4166',
  selected: '#E6F0FA', onAction: '#FFFFFF', danger: '#B82828', dangerBg: '#FDECEC',
  success: '#0F7A53', successBg: '#E9F7F1',
  warning: '#92580A', warningBg: '#FEF5E4', info: '#1D4166', infoBg: '#EAF3FB',
  actionFill: '#AACCEB', actionFillPressed: '#99BFE3',
  identity: '#162A3E', subtle: '#F8FAFD', onSelected: '#1D4166',
} as const;

export const cardSurface = {
  backgroundColor: colors.surface,
  borderRadius: 18,
  borderWidth: 1,
  borderColor: colors.border,
  boxShadow: '0 1px 3px rgba(22,42,62,0.04), 0 8px 24px -6px rgba(22,42,62,0.07)',
} as const;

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

export const workspace = {
  background: '#F3F6FA',
  tint: '#DCE8F6',
  divider: '#DCE5F0',
  title: '#162A3E',
  camera: '#142638',
  cameraActive: '#AACCEB',
  cameraComplete: '#82D9BC',
  cameraScrim: 'rgba(20,38,56,0.82)',
} as const;

export const typography = {
  pageTitle: { fontSize: 26, lineHeight: 38, fontWeight: '600', color: workspace.title },
  sectionTitle: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: workspace.title },
} as const;
