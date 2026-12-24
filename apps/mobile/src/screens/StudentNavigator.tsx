import { layout, pageGutter, themed, useTheme } from '../ui/theme';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Pressable, Text } from '../ui/primitives';
import Svg, { Path } from 'react-native-svg';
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
import { Reveal, Scene, useDirection } from '../ui/motion';
import { close, courseAt, goBack, goTo, open, replaceCourse, startAt, type CourseRef, type Opened, type Place, type Tab } from '../lib/places';
import { useT } from '../lib/preferences';

// บอกว่าปุ่มย้อนกลับพาไปไหน
const BACK: Record<Tab, string> = { home: 'ย้อนกลับไปตารางเรียน', courses: 'ย้อนกลับไปรายวิชา', leave: 'ย้อนกลับไปการลา', account: 'ย้อนกลับไปบัญชี' };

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
  const move = (next: Place) => {
    bars.show();
    setVisited((previous) => previous.has(next.tab) ? previous : new Set([...previous, next.tab]));
    setPlace(next);
  };
  const show = (page: Opened) => {
    if (page === 'upload') setUploaded(true);
    move(open(place, page));
  };
  const back = () => move(close(place));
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
      <BarsProvider top={headerHeight} bottom={wide ? 0 : tabHeight} motion={bars}><View style={styles.scenes}>
      {TABS.map(({ key }) => visited.has(key) && <Scene key={key} shown={tab === key && (key === 'courses' || key === 'leave' || !opened[key])} from={from}>
        {key === 'home' && <TimetableScreen active={tab === 'home'} wide={wide} refreshTick={focusTick} banner={enrollBanner} onOpenCourse={course => show({ course })} onOpenCourses={() => move({ ...close(place, 'courses'), tab: 'courses' })} onOpenAccount={() => move(goTo(place, 'account'))} onUpload={() => show('upload')} />}
        {key === 'courses' && <CoursesScreen active={tab === 'courses'} refreshTick={focusTick} opened={courseAt(place, 'courses')} onOpen={course => show({ course })} onReplace={course => replace('courses', course)} onOpenAccount={() => move(goTo(place, 'account'))} onEnrollmentChanged={refresh} />}
        {key === 'leave' && <LeaveScreen active={tab === 'leave'} focusTick={focusTick} writing={opened.leave === 'form'} onWrite={() => show('form')} onClose={() => { bars.show(); setPlace(current => close(current, 'leave')); }} />}
        {key === 'account' && <AccountScreen me={me} face={face} banner={enrollBanner} onUpload={() => show('upload')} onSignOut={onSignOut} />}
      </Scene>)}
      {homeCourse && <Scene key={JSON.stringify(homeCourse)} shown={tab === 'home'} from={from}><CourseDetail course={homeCourse} active={tab === 'home'} refreshTick={focusTick} onReplace={course => replace('home', course)} onEnrollmentChanged={refresh} /></Scene>}
      {uploaded && <Scene shown={opened[tab] === 'upload'} from={from}><UploadScreen onImported={refresh} /></Scene>}
      </View></BarsProvider>
      <Animated.View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)} style={[styles.header, { paddingHorizontal: pageGutter(width), transform: [{ translateY: Animated.multiply(bars.away, -headerHeight) }] }]}>
        <Animated.View style={{ opacity: brandOpacity }}>
          {/* หน้าที่เปิดซ้อนอยู่ใช้ปุ่มย้อนกลับแทนโลโก้ */}
          <Reveal key={opened[tab] ? `back-${tab}` : 'brand'} rise={0} style={styles.headerRow}>{opened[tab]
            ? <Pressable style={styles.back} onPress={back}><AppIcon name="back" size={22} /><Text style={styles.backText}>{t(BACK[tab])}</Text></Pressable>
            : <View style={styles.brandGroup} accessible accessibilityLabel="ClassPing"><View style={styles.brandMark}><Svg width={25} height={25} viewBox="0 0 64 64" fill="none" accessible={false}><Path d="M43 16a22 22 0 1 0 5 31m-24-16 8 8 19-22" stroke={colors.ink} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" /></Svg></View><Text style={styles.wordmark}>ClassPing</Text></View>}</Reveal>
        </Animated.View>
      </Animated.View>
    </View>
    <StudentTabBar me={me} tab={tab} wide={wide} bottom={bottom} away={Animated.multiply(bars.away, tabHeight + 24)} onNavigate={next => move(goTo(place, next))} />
    <View pointerEvents="none" style={[styles.statusBar, { top: -top, height: top }]} />
  </View>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.background },
  wide: { flexDirection: 'row-reverse' },
  main: { flex: 1, minWidth: 0 },
  scenes: { flex: 1 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: workspace.band },
  headerRow: { minHeight: 52, justifyContent: 'center' },
  back: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 },
  backText: { fontSize: 16, lineHeight: 25, fontWeight: '500', color: colors.action },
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
