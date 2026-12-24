import { layout, themed, useTheme } from '../ui/theme';
import { useEffect, useState } from 'react';
import { Animated, AppState, BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Pressable, Text } from '../ui/primitives';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FaceStatus, Me } from '../lib/types';
import { TimetableScreen } from './TimetableScreen';
import { CoursesScreen, type OpenedCourse } from './CoursesScreen';
import { LeaveScreen } from './LeaveScreen';
import { AccountScreen } from './AccountScreen';
import { StudentTabBar, TABS, tabBarSpace, type Tab } from '../ui/StudentTabBar';
import { BarsProvider, useHidingBars } from '../ui/Bars';
import { Scene, useDirection } from '../ui/motion';
import { useT } from '../lib/preferences';


export function StudentNavigator({ me, face, onEnroll, onRefresh, onSignOut }: {
  me: Me;
  face: FaceStatus | null;
  // กลับไปขั้นลงทะเบียนใบหน้า (ถามยินยอมก่อนถ้ายังไม่ยินยอม)
  onEnroll: () => void;
  // ดึงข้อมูลบัญชีและสถานะใบหน้าใหม่
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  // เพิ่มทุกครั้งที่แอปกลับมาเปิด ให้แต่ละแท็บโหลดข้อมูลใหม่
  const [focusTick, setFocusTick] = useState(0);
  // วิชาที่กดมาจากตารางเรียน
  const [opened, setOpened] = useState<OpenedCourse | null>(null);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setFocusTick((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  const [tab, setTab] = useState<Tab>('home');
  const from = useDirection(TABS.findIndex(({ key }) => key === tab));
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set(['home']));
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const wide = width >= layout.tablet || width >= 600 && width > height;
  const bars = useHidingBars();
  // โลโก้จางลงระหว่างที่หัวเลื่อนขึ้น จะได้ไม่ถูกตัดขอบแข็งๆ
  const [brandOpacity] = useState(() => bars.away.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 0, 0] }));
  const [headerHeight, setHeaderHeight] = useState(48);
  const tabHeight = tabBarSpace(bottom);
  // เปิดหน้าอัปโหลดตารางมาจากไหน ย้อนกลับไปหน้านั้น
  const [upload, setUpload] = useState<'home' | 'account' | null>(null);
  const navigate = (next: Tab) => {
    if (upload === 'account') setUpload(null);
    bars.show();
    setVisited((previous) => new Set([...previous, next]));
    setTab(next);
  };

  const openCourse = (course: OpenedCourse['course']) => {
    setOpened((previous) => ({ course, times: (previous?.times ?? 0) + 1 }));
    navigate('courses');
  };

  const openUpload = (origin: 'home' | 'account') => { navigate('home'); setUpload(origin); };
  const closeUpload = () => { if (upload === 'account') navigate('account'); else { setUpload(null); bars.show(); } };

  // เปิดหน้าบัญชีหรือกลับเข้าแอป ดึงสถานะใหม่ เช่นแอดมินรีเซ็ตใบหน้า
  useEffect(() => {
    if (tab === 'account') onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, focusTick]);

  const needsFace = !!face && !face.complete;
  const enrollBanner = needsFace && <View style={styles.banner}>
    <Text style={styles.secondary}>{t(me.pdpaConsentAt ? 'ยังลงทะเบียนใบหน้าไม่ครบ กล้องในห้องเรียนจะยังเช็คชื่อให้คุณไม่ได้' : 'ยังไม่ได้ยินยอมให้ใช้ข้อมูลใบหน้า อาจารย์จะเช็คชื่อให้แทน')}</Text>
    <Pressable accessibilityRole="button" style={styles.action} onPress={onEnroll}><Text style={styles.actionText}>{t("ลงทะเบียนใบหน้า")}</Text></Pressable>
  </View>;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'home') return false;
      bars.show();
      setTab('home');
      return true;
    });
    return () => subscription.remove();
  }, [bars, tab]);

  return <View style={[styles.root, wide && styles.wide]}>
    <View style={[styles.main, wide && { paddingBottom: bottom }]}>
      <BarsProvider top={headerHeight} bottom={wide ? 0 : tabHeight} motion={bars}>
      {TABS.map(({ key }) => visited.has(key) && <Scene key={key} shown={tab === key} from={from}>
        {key === 'home' && <TimetableScreen active={tab === 'home'} wide={wide} refreshTick={focusTick} banner={enrollBanner} onOpenCourse={openCourse} onOpenCourses={() => openCourse(null)} onOpenAccount={() => navigate('account')} onImported={() => setFocusTick(value => value + 1)} uploading={upload !== null} fromAccount={upload === 'account'} onUpload={() => openUpload('home')} onCloseUpload={closeUpload} />}
        {key === 'courses' && <CoursesScreen active={tab === 'courses'} refreshTick={focusTick} opened={opened} onOpenAccount={() => navigate('account')} onEnrollmentChanged={() => setFocusTick(value => value + 1)} />}
        {key === 'leave' && <LeaveScreen active={tab === 'leave'} focusTick={focusTick} />}
        {key === 'account' && <AccountScreen me={me} face={face} banner={enrollBanner} onUpload={() => openUpload('account')} onSignOut={onSignOut} />}
      </Scene>)}
      </BarsProvider>
      <Animated.View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)} style={[styles.header, { paddingHorizontal: width < layout.compact ? 16 : 24, transform: [{ translateY: Animated.multiply(bars.away, -headerHeight) }] }]}>
        <Animated.View style={[styles.brandGroup, { opacity: brandOpacity }]} accessible accessibilityLabel="ClassPing"><View style={styles.brandMark}><Svg width={25} height={25} viewBox="0 0 64 64" fill="none" accessible={false}><Path d="M43 16a22 22 0 1 0 5 31m-24-16 8 8 19-22" stroke={colors.ink} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" /></Svg></View><Text style={styles.wordmark}>ClassPing</Text></Animated.View>
      </Animated.View>
    </View>
    <StudentTabBar me={me} tab={tab} wide={wide} bottom={bottom} away={Animated.multiply(bars.away, tabHeight + 24)} onNavigate={navigate} />
    <View pointerEvents="none" style={[styles.statusBar, { top: -top, height: top }]} />
  </View>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.background },
  wide: { flexDirection: 'row-reverse' },
  main: { flex: 1, minWidth: 0 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: workspace.band, paddingTop: 8, paddingBottom: 4 },
  // แถบเวลาของเครื่องเป็นสีเดียวกับหัวหน้า
  statusBar: { position: 'absolute', left: 0, right: 0, backgroundColor: workspace.band },
  brandGroup: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  wordmark: { fontSize: 19, fontWeight: '700', letterSpacing: -0.45, color: workspace.title },
  brandMark: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.actionFill, alignItems: 'center', justifyContent: 'center' },
  secondary: { fontSize: 16, color: workspace.onBand, lineHeight: 24 },
  banner: { gap: 10, padding: 16, borderRadius: 16, backgroundColor: workspace.tint },
  action: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, color: colors.onAction, fontWeight: '500' },
}));
