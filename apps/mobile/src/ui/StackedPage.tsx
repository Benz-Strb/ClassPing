import { useDeferredValue, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { BACK_ROW, BarsProvider, useBars } from './Bars';
import { Band } from './Band';
import { Arrived } from './motion';
import { Pressable, Text } from './primitives';
import { Behind, TopBlur } from './TopBlur';
import { pageGutter, themed, useTheme } from './theme';
import { createUnder } from './under';
import { useInsets } from './screen';

// หน้าที่เปิดซ้อนอยู่ในแท็บ ทับเมนูล่างทั้งจอ หัวมีลูกศรกับชื่อหน้าและอยู่กับที่ตลอด
export function StackedPage({ title, detail, onBack, children }: { title: ReactNode; detail?: ReactNode; onBack: () => void; children: ReactNode }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useInsets();
  const bars = useBars()!;
  const page = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState(bars.top + BACK_ROW);
  // เปิดแล้วหัวกับพื้นหน้าขึ้นก่อน เนื้อหาวาดตามมาระหว่างหน้าเลื่อนเข้า กดแล้วจะได้ไม่ต้องรอ
  const ready = useDeferredValue(true, false);
  const [under] = useState(createUnder);
  useEffect(() => under.stop, [under]);
  return <View style={styles.root}>
    {/* หน้าเลื่อนเข้ามาทั้งหน้าอยู่แล้ว ข้างในไม่ต้องลอยขึ้นมาซ้ำ */}
    <Behind ref={page} style={styles.root}><BarsProvider {...bars} fixed under={under} top={height} bottom={bars.bottom && insets.bottom}>{ready ? <Arrived waited>{children}</Arrived> : <View style={{ paddingTop: height }}><Band /></View>}</BarsProvider></Behind>
    {/* หน้าที่ซ่อนอยู่วัดได้ 0 ไม่นับ */}
    <View onLayout={({ nativeEvent: { layout } }) => { if (layout.height) setHeight(layout.height); }} style={[styles.header, { paddingTop: bars.top, paddingHorizontal: pageGutter(width) }]}>
      <TopBlur solid height={height} behind={page} under={under} />
      <Pressable accessibilityLabel={t('ย้อนกลับ')} style={styles.back} onPress={onBack}><AppIcon name="back" size={26} color={colors.ink} /></Pressable>
      <View style={styles.titles}>
        {typeof title === 'string' ? <Text accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={1.4} style={styles.title}>{title}</Text> : title}
        {typeof detail === 'string' ? <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={styles.detail}>{detail}</Text> : detail}
      </View>
    </View>
  </View>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  root: { flex: 1 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center' },
  // ปลายลูกศรตรงกับขอบซ้ายของเนื้อหา
  back: { width: 44, minHeight: BACK_ROW, marginLeft: -8, alignItems: 'flex-start', justifyContent: 'center' },
  titles: { flex: 1, minWidth: 0, alignItems: 'flex-start', paddingVertical: 4 },
  title: { fontSize: 18, lineHeight: 26, fontWeight: '600', color: colors.ink },
  detail: { fontSize: 12, lineHeight: 18, color: workspace.onBand },
}));
