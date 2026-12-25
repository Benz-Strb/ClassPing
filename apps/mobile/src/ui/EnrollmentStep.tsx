import { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, type AppIconName } from './AppIcon';
import { EnrollmentProgress } from './EnrollmentProgress';
import { Page, Reveal, type From } from './motion';
import { ScrollView, Text } from './primitives';
import { pageGutter, themed, useTheme } from './theme';
import { TopBlur } from './TopBlur';

// ความสูงแถบขั้นตอนก่อนวัดจริง
const STEPS = 69;

// โครงเดียวกันทุกขั้น แถบขั้นตอนอยู่บนสุดและปุ่มอยู่ล่างสุดที่เดิมเสมอ เปลี่ยนขั้นแล้วขยับเฉพาะเนื้อหา
export function EnrollmentStep({ current, from = 1, icon, title, footer, children }: {
  current: 0 | 1 | 2; from?: From; icon?: AppIconName; title?: string; footer?: ReactNode; children?: ReactNode;
}) {
  const styles = useStyles();
  const { workspace } = useTheme();
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const [stepsHeight, setStepsHeight] = useState(top + STEPS);
  const gutter = { paddingHorizontal: pageGutter(width) };
  // วางจอแนวนอนแล้วเหลือที่อ่านน้อย ให้ทุกอย่างเลื่อนไปด้วยกัน
  const short = height < 500;
  const covered = short ? top : stepsHeight;
  const steps = <View style={[styles.steps, !short && gutter]}><EnrollmentProgress current={current} /></View>;
  const actions = footer && <View style={styles.footer}><Reveal rise={0} style={[styles.actions, gutter]}>{footer}</Reveal></View>;
  return <View style={styles.root}>
    <Page from={from}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: covered + 20 }]}>
        {short && steps}
        {icon && <View style={styles.icon}><AppIcon name={icon} size={32} /></View>}
        {title && <Text accessibilityRole="header" style={styles.title}>{title}</Text>}
        {children}
        {short && footer && <View style={styles.inline}>{footer}</View>}
      </ScrollView>
      {/* เนื้อหาเลื่อนลอดใต้แถบขั้นตอนขึ้นไปถึงขอบจอ */}
      <TopBlur solid height={covered} tint={workspace.background} />
    </Page>
    {!short && <View pointerEvents="none" onLayout={({ nativeEvent }) => setStepsHeight(nativeEvent.layout.height)} style={[styles.floating, { paddingTop: top }]}>{steps}</View>}
    {!short && actions}
  </View>;
}

const useStyles = themed(({ workspace, colors, typography }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.background },
  floating: { position: 'absolute', top: 0, left: 0, right: 0 },
  steps: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingTop: 24, paddingBottom: 12 },
  content: { paddingBottom: 24, gap: 20, maxWidth: 640 },
  icon: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  title: { ...typography.pageTitle },
  footer: { backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
  actions: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingTop: 16, paddingBottom: 16, gap: 10 },
  inline: { gap: 10 },
}));
