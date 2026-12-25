import { layout, pageGutter, themed, useTheme } from '../ui/theme';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Pressable, Text } from '../ui/primitives';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FaceStatus, Me } from '../lib/types';
import { TimetableScreen } from './TimetableScreen';
import { CoursesScreen } from './CoursesScreen';
import { CourseDetail } from './CourseDetail';
import { UploadScreen } from './UploadScreen';
import { LeaveScreen } from './LeaveScreen';
import { AccountScreen } from './AccountScreen';
import { StudentTabBar, TABS, tabBarSpace } from '../ui/StudentTabBar';
import { AppIcon } from '../ui/AppIcon';
import { BarsProvider, useHidingBars } from '../ui/Bars';
import { dimming, Reveal, Scene, SceneDragContext, trailing, useDirection } from '../ui/motion';
import { useBackSwipe, useTabSwipe } from '../ui/swipe';
import { close, courseAt, goBack, goTo, open, replaceCourse, startAt, type CourseRef, type Opened, type Place, type Tab } from '../lib/places';
import { useT } from '../lib/preferences';

// บอกว่าปุ่มย้อนกลับพาไปไหน
const BACK: Record<Tab, string> = { home: 'ย้อนกลับไปตารางเรียน', courses: 'ย้อนกลับไปรายวิชา', leave: 'ย้อนกลับไปการลา', account: 'ย้อนกลับไปบัญชี' };

// เงาขอบซ้ายของหน้าที่เลื่อนตามนิ้ว ปกติอยู่นอกจอ
const EDGE_SHADE = 18;
function PageEdge({ drag }: { drag: Animated.Value }) {
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: -EDGE_SHADE, width: EDGE_SHADE, transform: [{ translateX: drag }] }}>
    <Svg width={EDGE_SHADE} height="100%">
      <Defs><LinearGradient id="pageEdge" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#08101c" stopOpacity={0} /><Stop offset="1" stopColor="#08101c" stopOpacity={0.16} /></LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#pageEdge)" />
    </Svg>
  </Animated.View>;
}

export function StudentNavigator({ me, face, startTab, onEnroll, onRefresh, onSignOut }: {
  me: Me;
  face: FaceStatus | null;
  // กลับไปขั้นลงทะเบียนใบหน้า (ถามยินยอมก่อนถ้ายังไม่ยินยอม)
  onEnroll: (from: Tab) => void;
  // แท็บที่เปิดก่อนออกไปลงทะเบียนใบหน้า กลับมาอยู่ที่เดิม
  startTab: Tab;
  // ดึงข้อมูลบัญชีและสถานะใบหน้าใหม่
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  // เพิ่มทุกครั้งที่แอปกลับมาเปิด ให้แต่ละแท็บโหลดข้อมูลใหม่
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setFocusTick((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  const [place, setPlace] = useState(() => startAt(startTab));
  const { tab, opened } = place;
  // หน้าที่เปิดซ้อนอยู่ลึกกว่าแท็บของมันครึ่งขั้น เปิดเลื่อนจากขวา กลับเลื่อนจากซ้าย
  const from = useDirection(TABS.findIndex(({ key }) => key === tab) + (opened[tab] ? 0.5 : 0));
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([startTab]));
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const wide = width >= layout.tablet || width >= 600 && width > height;
  const bars = useHidingBars();
  // โลโก้จางลงระหว่างที่หัวเลื่อนขึ้น จะได้ไม่ถูกตัดขอบแข็งๆ
  const [brandOpacity] = useState(() => bars.away.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 0, 0] }));
  const [headerHeight, setHeaderHeight] = useState(52);
  const tabHeight = tabBarSpace(bottom);
  // เปิดหน้าอัปโหลดแล้วค้างไว้ข้างหลัง ที่แก้อยู่จะได้ไม่หาย
  const [uploaded, setUploaded] = useState(false);
  // แท็บข้างๆ ที่กำลังปัดเข้ามา และแท็บที่ปล่อยนิ้วแล้วกำลังจะถึง
  const [toward, setToward] = useState<Tab | null>(null);
  const [landing, setLanding] = useState<Tab | null>(null);
  const move = (next: Place) => {
    bars.show();
    setToward(null);
    setLanding(null);
    setVisited((previous) => previous.has(next.tab) ? previous : new Set([...previous, next.tab]));
    setPlace(next);
  };
  const show = (page: Opened) => {
    if (page === 'upload') setUploaded(true);
    move(open(place, page));
  };
  const back = () => move(close(place));
  // กดแท็บเดิมซ้ำ มีหน้าซ้อนอยู่ปิดก่อน ไม่มีแล้วเลื่อนขึ้นบนสุด
  const [toTop, setToTop] = useState(0);
  const navigate = (next: Tab) => {
    if (next === tab && !opened[tab]) { bars.show(); setToTop((value) => value + 1); }
    else move(goTo(place, next));
  };
  const swipe = useBackSwipe({ enabled: !!opened[tab], width, page: place, onStart: bars.show, onBack: back });
  const index = TABS.findIndex(({ key }) => key === tab);
  const nextTab = (by: -1 | 1) => TABS[index + by]?.key;
  const tabSwipe = useTabSwipe({
    enabled: !opened[tab] && !wide, width, page: place, arrived: swipe.scene.arrived,
    beside: by => !!nextTab(by),
    onStart: by => {
      const next = nextTab(by);
      bars.show();
      setToward(next);
      setVisited((previous) => previous.has(next) ? previous : new Set([...previous, next]));
    },
    onSettle: by => setLanding(nextTab(by)),
    onEnd: () => setToward(null),
    onArrive: by => move(goTo(place, nextTab(by))),
  });
  const sideOf = (key: Tab) => key !== toward ? 0 : TABS.findIndex(item => item.key === key) > index ? 1 : -1;
  const [scene] = useState(() => ({ ...swipe.scene, pan: tabSwipe.pan }));
  // หัวเป็นส่วนหนึ่งของหน้า ปัดออกไปพร้อมกัน โลโก้ข้างหลังเลื่อนตามเหมือนหน้าเดิม
  const behind = useMemo(() => ({
    move: Animated.multiply(swipe.covered, trailing(swipe.scene.drag, width)),
    shade: Animated.multiply(swipe.covered, dimming(swipe.scene.drag, width)),
  }), [swipe, width]);
  const replace = (at: Tab, course: CourseRef) => {
    const before = courseAt(place, at);
    if (before) setPlace((current) => replaceCourse(current, at, before, course));
  };
  const refresh = () => setFocusTick((value) => value + 1);
  const homeCourse = courseAt(place, 'home');

  // เปิดหน้าบัญชีหรือกลับเข้าแอป ดึงสถานะใหม่ เช่นแอดมินรีเซ็ตใบหน้า
  useEffect(() => {
    if (tab === 'account') onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, focusTick]);

  const needsFace = !!face && !face.complete;
  const enrollBanner = needsFace && <View style={styles.banner}>
    <Text style={styles.secondary}>{t(me.pdpaConsentAt ? 'ยังลงทะเบียนใบหน้าไม่ครบ กล้องในห้องเรียนจะยังเช็คชื่อให้คุณไม่ได้' : 'ยังไม่ได้ยินยอมให้ใช้ข้อมูลใบหน้า อาจารย์จะเช็คชื่อให้แทน')}</Text>
    <Pressable accessibilityRole="button" style={styles.action} onPress={() => onEnroll(tab)}><Text style={styles.actionText}>{t("ลงทะเบียนใบหน้า")}</Text></Pressable>
  </View>;

  // ลงทะเบียนครั้งเดียว ทุกหน้าย้อนกลับผ่านที่นี่ จะได้ไม่แย่งกัน
  const pressBack = useRef<() => boolean>(() => false);
  pressBack.current = () => {
    const previous = goBack(place);
    if (previous) move(previous);
    return !!previous;
  };
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => pressBack.current());
    return () => subscription.remove();
  }, []);

  return <View style={[styles.root, wide && styles.wide]}>
    <View style={[styles.main, wide && { paddingBottom: bottom }]}>
      <BarsProvider top={headerHeight} bottom={wide ? 0 : tabHeight} motion={bars} toTop={toTop}><SceneDragContext.Provider value={scene}><View style={styles.scenes} {...tabSwipe.handlers}><View style={styles.scenes} {...swipe.handlers}>
      {TABS.map(({ key }) => visited.has(key) && <Scene key={key} shown={tab === key && (key === 'courses' || key === 'leave' || !opened[key])} from={from} side={key === 'courses' || key === 'leave' || !opened[key] ? sideOf(key) : 0} layer={tab === key && !!opened[key] && 'under'}>
        {key === 'home' && <TimetableScreen active={tab === 'home'} wide={wide} refreshTick={focusTick} banner={enrollBanner} onOpenCourse={course => show({ course })} onOpenCourses={() => move({ ...close(place, 'courses'), tab: 'courses' })} onOpenAccount={() => move(goTo(place, 'account'))} onUpload={() => show('upload')} />}
        {key === 'courses' && <CoursesScreen active={tab === 'courses'} refreshTick={focusTick} opened={courseAt(place, 'courses')} onOpen={course => show({ course })} onReplace={course => replace('courses', course)} onOpenAccount={() => move(goTo(place, 'account'))} onEnrollmentChanged={refresh} />}
        {key === 'leave' && <LeaveScreen active={tab === 'leave'} focusTick={focusTick} writing={opened.leave === 'form'} onWrite={() => show('form')} onClose={() => { bars.show(); setPlace(current => close(current, 'leave')); }} />}
        {key === 'account' && <AccountScreen me={me} face={face} banner={enrollBanner} onUpload={() => show('upload')} onSignOut={onSignOut} />}
      </Scene>)}
      {homeCourse && <Scene key={JSON.stringify(homeCourse)} shown={tab === 'home'} from={from} side={sideOf('home')} layer="over"><CourseDetail course={homeCourse} active={tab === 'home'} refreshTick={focusTick} onReplace={course => replace('home', course)} onEnrollmentChanged={refresh} /></Scene>}
      {uploaded && <Scene shown={opened[tab] === 'upload'} from={from} side={toward && opened[toward] === 'upload' ? sideOf(toward) : 0} layer="over"><UploadScreen onImported={refresh} /></Scene>}
      </View></View></SceneDragContext.Provider></BarsProvider>
      <Animated.View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)} style={[styles.header, { transform: [{ translateY: Animated.multiply(bars.away, -headerHeight) }] }]}>
        <Animated.View style={{ opacity: brandOpacity }}>
          <Animated.View accessibilityElementsHidden={!!opened[tab]} importantForAccessibility={opened[tab] ? 'no-hide-descendants' : 'auto'} style={[styles.headerRow, { paddingHorizontal: pageGutter(width), transform: [{ translateX: behind.move }] }]}>
            <View style={styles.brandGroup} accessible accessibilityLabel="ClassPing"><View style={styles.brandMark}><Svg width={25} height={25} viewBox="0 0 64 64" fill="none" accessible={false}><Path d="M43 16a22 22 0 1 0 5 31m-24-16 8 8 19-22" stroke={colors.ink} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" /></Svg></View><Text style={styles.wordmark}>ClassPing</Text></View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.shade, { opacity: behind.shade }]} />
          {/* หน้าที่เปิดซ้อนอยู่ใช้ปุ่มย้อนกลับแทนโลโก้ */}
          {!!opened[tab] && <Animated.View style={[styles.headerRow, styles.pageHeader, { paddingHorizontal: pageGutter(width), transform: [{ translateX: swipe.scene.drag }] }]}>
            <Reveal key={tab} rise={0}><Pressable style={styles.back} onPress={back}><AppIcon name="back" size={22} /><Text style={styles.backText}>{t(BACK[tab])}</Text></Pressable></Reveal>
          </Animated.View>}
        </Animated.View>
      </Animated.View>
      {!!opened[tab] && <PageEdge drag={swipe.scene.drag} />}
    </View>
    <StudentTabBar me={me} tab={landing ?? tab} wide={wide} bottom={bottom} shrink={bars.away} onGrow={bars.show} onNavigate={navigate} />
    <View pointerEvents="none" style={[styles.statusBar, { top: -top, height: top }]}>
      <Animated.View style={[styles.shade, { opacity: behind.shade }]} />
      {!!opened[tab] && <><Animated.View style={[styles.pageHeader, { transform: [{ translateX: swipe.scene.drag }] }]} /><PageEdge drag={swipe.scene.drag} /></>}
    </View>
  </View>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.background },
  wide: { flexDirection: 'row-reverse' },
  main: { flex: 1, minWidth: 0 },
  scenes: { flex: 1 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: workspace.band },
  pageHeader: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: workspace.band },
  shade: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#000' },
  headerRow: { minHeight: 52, justifyContent: 'center' },
  back: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 },
  backText: { fontSize: 16, lineHeight: 25, fontWeight: '500', color: colors.action },
  // แถบเวลาของเครื่องเป็นสีเดียวกับหัวหน้า
  statusBar: { overflow: 'hidden', position: 'absolute', left: 0, right: 0, backgroundColor: workspace.band },
  brandGroup: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  wordmark: { fontSize: 18, fontWeight: '700', letterSpacing: -0.45, color: workspace.title },
  brandMark: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.actionFill, alignItems: 'center', justifyContent: 'center' },
  secondary: { fontSize: 16, color: workspace.onBand, lineHeight: 24 },
  banner: { gap: 10, padding: 16, borderRadius: 16, backgroundColor: workspace.tint },
  action: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, color: colors.onAction, fontWeight: '500' },
}));
