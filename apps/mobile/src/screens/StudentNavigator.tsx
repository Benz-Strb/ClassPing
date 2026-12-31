import { layout, themed } from '../ui/theme';
import { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, AppState, BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { Pressable, Text } from '../ui/primitives';
import type { FaceStatus, Me } from '../lib/types';
import { TimetableScreen } from './TimetableScreen';
import { CoursesScreen } from './CoursesScreen';
import { CourseDetail } from './CourseDetail';
import { UploadScreen } from './UploadScreen';
import { LeaveScreen } from './LeaveScreen';
import { AccountScreen } from './AccountScreen';
import { NoticesScreen } from './NoticesScreen';
import { NoticeSettingsScreen } from './NoticeSettingsScreen';
import { StudentTabBar, TABS, tabBarSpace } from '../ui/StudentTabBar';
import { Behind, TopBlur } from '../ui/TopBlur';
import { useInsets, useScreenSize } from '../ui/screen';
import { BarsProvider, useHidingBars } from '../ui/Bars';
import { createUnder } from '../ui/under';
import { Covered, Scene, SceneDragContext, useChange } from '../ui/motion';
import { PageEdge } from '../ui/PageEdge';
import { PushCard } from '../ui/PushCard';
import { useBackSwipe, useTabSwipe } from '../ui/swipe';
import { hasNews, LIVE_MS } from '../lib/live';
import { expireResponses } from '../lib/memory';
import { placeOf, type Tapped } from '../lib/notices';
import { close, courseAt, goBack, goTo, open, replaceCourse, startAt, type CourseRef, type Opened, type Place, type Tab } from '../lib/places';
import { useT } from '../lib/preferences';
import { prepareTabs } from '../lib/prepare';
import { watchPush } from '../lib/push';
import { watchNews } from '../lib/signal';
import { usePush } from '../lib/use-push';

// สัญญาณสดกับข้อความที่เด้งเป็นเรื่องเดียวกัน มาห่างกันไม่กี่วินาที
const SAME_NEWS_MS = 10_000;

const isWide = (width: number, height: number) => width >= layout.tablet || width >= 600 && width > height;

// ระหว่างรอข้อมูลบัญชี ใช้หน้าตารางเรียนกับเมนูของจริงที่ยังไม่มีข้อมูล ข้อมูลมาแล้วทุกอย่างจึงอยู่ที่เดิม
const nothing = () => {};
export function HomeOutline() {
  const t = useT();
  const styles = useStyles();
  const { width, height } = useScreenSize();
  const { top, bottom } = useInsets();
  const wide = isWide(width, height);
  const bars = useHidingBars();
  const [scene] = useState(() => ({ drag: new Animated.Value(0), arrived: { current: false }, pan: new Animated.Value(0), covered: new Animated.Value(0) }));
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={t('กำลังโหลดคาบเรียน')} style={styles.main}>
    <SceneDragContext.Provider value={scene}><View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.root, wide && styles.wide]}>
      <View style={[styles.main, wide && { paddingBottom: bottom }]}><BarsProvider top={top} bottom={wide ? 0 : tabBarSpace(bottom)} motion={bars} toTop={0}>
        <TimetableScreen active={false} wide={wide} refreshTick={0} banner={null} onOpenNotices={nothing} onOpenCourse={nothing} onOpenCourses={nothing} onOpenAccount={nothing} onUpload={nothing} />
      </BarsProvider></View>
      <StudentTabBar me={null} tab="home" wide={wide} top={top} bottom={bottom} bars={bars} covered={false} onNavigate={nothing} />
    </View></SceneDragContext.Provider>
  </View>;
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
  const cameBack = useRef(() => {});
  // เพิ่มทุกครั้งที่แอปกลับมาเปิด ให้แต่ละแท็บโหลดข้อมูลใหม่
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setFocusTick((value) => value + 1);
      cameBack.current();
    });
    return () => subscription.remove();
  }, []);
  const [place, setPlace] = useState(() => startAt(startTab));
  const { tab, opened } = place;
  // สลับหน้าให้เห็นก่อน แล้วแต่ละหน้าค่อยรู้ว่าถูกเปิดหรือปิด กดแล้วจะได้ไม่ต้องรอหน้าใหม่วาดเสร็จ
  const active = useDeferredValue(tab);
  // กล้องเช็กชื่อหรืออาจารย์ตรวจใบลาแล้ว หน้าที่เปิดอยู่ขึ้นผลเอง
  const writing = opened.leave === 'form' && tab === 'leave';
  useEffect(() => {
    if (writing) return;
    let current = true;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      void hasNews(tab).then((news) => { if (current && news) setFocusTick((value) => value + 1); });
    }, LIVE_MS);
    return () => { current = false; clearInterval(timer); };
  }, [tab, writing]);
  // หน้าที่เปิดซ้อนอยู่ลึกกว่าแท็บของมันครึ่งขั้น เปิดเลื่อนจากขวา กลับเลื่อนจากซ้าย
  const index = TABS.findIndex(({ key }) => key === tab);
  // หน้าที่เปิดซ้อนจากตารางเรียนกับบัญชีวาดทีหลังทุกแท็บ อีกสองแท็บวาดซ้อนอยู่ข้างในตัวเอง
  const change = useChange(index + (opened[tab] ? 0.5 : 0), (tab === 'home' || tab === 'account') && opened[tab] ? TABS.length : index);
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([startTab]));
  // เข้าแอปมาแล้วเตรียมทุกแท็บไว้ครั้งเดียว หน้าข้างในค่อยโหลดตอนเปิด
  useEffect(() => {
    let left = false;
    void prepareTabs().then(() => {
      if (!left) startTransition(() => setVisited(new Set(TABS.map(({ key }) => key))));
    });
    return () => { left = true; };
  }, []);
  const pages = useRef<ComponentRef<typeof View>>(null);
  const [under] = useState(createUnder);
  useEffect(() => under.stop, [under]);
  const { width, height } = useScreenSize();
  const { top, bottom } = useInsets();
  const wide = isWide(width, height);
  const bars = useHidingBars();
  const tabHeight = tabBarSpace(bottom);
  // ออกจากหน้าอัปโหลดแล้วล้างทิ้ง ยกเว้นออกตอนยังอ่านหรือบันทึกอยู่ กลับมาจะได้เห็นผล
  const [uploaded, setUploaded] = useState(false);
  const uploading = useRef(false);
  const uploadOpen = Object.values(opened).includes('upload');
  useEffect(() => { if (!uploadOpen && !uploading.current) setUploaded(false); }, [uploadOpen]);
  // แท็บข้างๆ ที่กำลังปัดเข้ามา และแท็บที่ปล่อยนิ้วแล้วกำลังจะถึง
  const [toward, setToward] = useState<Tab | null>(null);
  const [landing, setLanding] = useState<Tab | null>(null);
  const move = (next: Place) => {
    Keyboard.dismiss();
    // หน้าซ้อนเลื่อนมาทับทั้งจอ เมนูล่างไม่ต้องขยับ
    if (next.tab === tab && next.opened[tab] && !opened[tab]) swipe.enter();
    else bars.show();
    setToward(null);
    setLanding(null);
    setVisited((previous) => previous.has(next.tab) ? previous : new Set([...previous, next.tab]));
    setPlace(next);
  };
  const show = (page: Opened) => {
    if (page === 'upload') setUploaded(true);
    move(open(place, page));
  };
  // กดแท็บเดิมซ้ำ มีหน้าซ้อนอยู่ปิดก่อน ไม่มีแล้วเลื่อนขึ้นบนสุด
  const [toTop, setToTop] = useState(0);
  const navigate = (next: Tab) => {
    if (next === tab && !opened[tab]) { bars.show(); setToTop((value) => value + 1); }
    else if (next === tab) swipe.leave();
    else move(goTo(place, next));
  };
  // ปิดวิชาที่เปิดจากรายการแจ้งเตือน ว่างคือไม่ได้เปิดวิชาอยู่
  const inner = useRef<(() => void) | null>(null);
  const noticesOpen = opened.home === 'notices';
  const closeInner = () => tab === 'home' && noticesOpen ? inner.current : null;
  const swipe = useBackSwipe({ enabled: !!opened[tab], held: () => !!closeInner(), width, page: place, onStart: () => { Keyboard.dismiss(); bars.show(); }, onBack: () => move(close(place)) });
  // กดกลับแล้วหน้าเลื่อนออกเหมือนตอนปัด หน้าเดิมรออยู่ข้างหลังแล้ว
  const back = swipe.leave;
  const nextTab = (by: -1 | 1) => TABS[index + by]?.key;
  const tabSwipe = useTabSwipe({
    enabled: !opened[tab] && !wide, width, page: place, arrived: swipe.scene.arrived,
    beside: by => !!nextTab(by),
    onStart: by => {
      const next = nextTab(by);
      Keyboard.dismiss();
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
  const replace = (at: Tab, course: CourseRef) => {
    const before = courseAt(place, at);
    if (before) setPlace((current) => replaceCourse(current, at, before, course));
  };
  const refresh = () => setFocusTick((value) => value + 1);
  const homeCourse = courseAt(place, 'home');
  const buttons = {
    show, back, replace, refresh,
    openCourses: () => move({ ...close(place, 'courses'), tab: 'courses' }),
    openAccount: () => move(goTo(place, 'account')),
    // ส่งใบลาเสร็จทีหลัง ตอนนั้นอาจอยู่หน้าอื่นแล้ว
    closeForm: () => { if (tab === 'leave' && opened.leave) back(); else setPlace(current => close(current, 'leave')); },
    // เรื่องในรายการใหม่กว่าหน้าที่เปิดค้างไว้
    openFromList: (to: 'home' | 'leave') => {
      expireResponses();
      refresh();
      if (to === 'home') back(); else move(goTo(place, to));
    },
    enroll: () => onEnroll(tab),
    signOut: onSignOut,
  };
  const latest = useRef(buttons);
  latest.current = buttons;
  // ทุกหน้าได้ปุ่มตัวเดิมตลอด หน้าที่ไม่เกี่ยวกับการเปลี่ยนแท็บจะได้ไม่ต้องวาดใหม่ ข้างในใช้ของล่าสุดเสมอ
  const [press] = useState(() => ({
    course: (course: CourseRef) => latest.current.show({ course }),
    notices: () => latest.current.show('notices'),
    upload: () => latest.current.show('upload'),
    noticeSettings: () => latest.current.show('noticeSettings'),
    form: () => latest.current.show('form'),
    back: () => latest.current.back(),
    replaceHome: (course: CourseRef) => latest.current.replace('home', course),
    replaceCourses: (course: CourseRef) => latest.current.replace('courses', course),
    refresh: () => latest.current.refresh(),
    openCourses: () => latest.current.openCourses(),
    openAccount: () => latest.current.openAccount(),
    closeForm: () => latest.current.closeForm(),
    openFromList: (to: 'home' | 'leave') => latest.current.openFromList(to),
    enroll: () => latest.current.enroll(),
    signOut: () => latest.current.signOut(),
  }));
  // หน้าอัปโหลดเปิดได้จากหลายแท็บ ปัดแท็บข้างๆ เข้ามาต้องบอกทางกลับของแท็บนั้น
  const uploadSide = toward && opened[toward] === 'upload' ? toward : null;

  // เปิดหน้าบัญชีหรือกลับเข้าแอป ดึงสถานะใหม่ เช่นแอดมินรีเซ็ตใบหน้า
  useEffect(() => {
    if (tab === 'account') onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, focusTick]);
  // แท็บบัญชีดึงให้แล้วข้างบน ส่วนใบลากับไฟล์ที่ทำค้างไว้ไม่ดึง ถ้าสถานะเปลี่ยนจะถูกพาออกจากหน้านั้น
  cameBack.current = () => { if (tab !== 'account' && !writing && opened[tab] !== 'upload') onRefresh(); };

  const needsFace = !!face && !face.complete;
  const consented = !!me.pdpaConsentAt;
  const enrollBanner = useMemo(() => needsFace && <View style={styles.banner}>
    <Text style={styles.secondary}>{t(consented ? 'ลงทะเบียนใบหน้ายังไม่ครบ กล้องเช็กชื่อให้ไม่ได้' : 'ยังไม่ได้ยินยอมให้ใช้ข้อมูลใบหน้า อาจารย์จะเช็กชื่อให้แทน')}</Text>
    <Pressable accessibilityRole="button" style={styles.action} onPress={press.enroll}><Text style={styles.actionText}>{t("ลงทะเบียนใบหน้า")}</Text></Pressable>
  </View>, [consented, needsFace, press, styles, t]);

  const push = usePush(focusTick);
  const homeBanner = useMemo(() => <>{enrollBanner}{(!needsFace || !consented) && <PushCard push={push} />}</>, [consented, enrollBanner, needsFace, push]);
  // กดข้อความที่เด้ง ใบลาหรือไฟล์ที่ทำค้างไว้ในแท็บอื่นยังอยู่
  const openTapped = useRef((_tapped: Tapped) => {});
  openTapped.current = (tapped) => {
    const to = placeOf(tapped);
    expireResponses();
    refresh();
    if (to === 'leave') move({ ...place, tab: 'leave' });
    else move({ tab: 'home', opened: { ...opened, home: to === 'home' ? undefined : { course: to } } });
  };
  const heardAt = useRef(-Infinity);
  useEffect(() => {
    const reload = () => { expireResponses(); setFocusTick((value) => value + 1); };
    const stopNews = watchNews(me.id, () => { heardAt.current = Date.now(); reload(); });
    const stopPush = watchPush({
      onTap: tapped => openTapped.current(tapped),
      // สัญญาณสดมาไม่ถึง ข้อความที่เด้งช่วยแทน
      onArrive: () => { if (Date.now() - heardAt.current >= SAME_NEWS_MS) reload(); },
    });
    return () => { stopNews(); stopPush(); };
  }, [me.id]);

  // ลงทะเบียนครั้งเดียว ทุกหน้าย้อนกลับผ่านที่นี่ จะได้ไม่แย่งกัน
  const pressBack = useRef<() => boolean>(() => false);
  pressBack.current = () => {
    if (opened[tab]) { (closeInner() ?? back)(); return true; }
    const previous = goBack(place);
    if (previous) move(previous);
    return !!previous;
  };
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => pressBack.current());
    return () => subscription.remove();
  }, []);

  return <SceneDragContext.Provider value={scene}><View style={[styles.root, wide && styles.wide]}>
    <View style={[styles.main, wide && { paddingBottom: bottom }]}>
      <Behind ref={pages} style={styles.scenes}><BarsProvider top={top} bottom={wide ? 0 : tabHeight} motion={bars} toTop={toTop} under={under}><View style={styles.scenes} {...tabSwipe.handlers}><View style={styles.scenes} {...swipe.handlers}>
      {TABS.map(({ key }) => visited.has(key) && <Scene key={key} shown={tab === key && (key === 'courses' || key === 'leave' || !opened[key])} change={change} side={key === 'courses' || key === 'leave' || !opened[key] ? sideOf(key) : 0} layer={tab === key && !!opened[key] && 'under'}>
        {key === 'home' && <TimetableScreen active={active === 'home'} wide={wide} refreshTick={focusTick} banner={homeBanner} onOpenNotices={press.notices} onOpenCourse={press.course} onOpenCourses={press.openCourses} onOpenAccount={press.openAccount} onUpload={press.upload} />}
        {key === 'courses' && <CoursesScreen active={active === 'courses'} refreshTick={focusTick} opened={courseAt(place, 'courses')} onOpen={press.course} onBack={press.back} onReplace={press.replaceCourses} onOpenAccount={press.openAccount} onEnrollmentChanged={press.refresh} />}
        {key === 'leave' && <LeaveScreen active={active === 'leave'} focusTick={focusTick} writing={opened.leave === 'form'} onWrite={press.form} onBack={press.back} onClose={press.closeForm} />}
        {key === 'account' && <AccountScreen me={me} face={face} banner={enrollBanner} onUpload={press.upload} onNotices={press.noticeSettings} onSignOut={press.signOut} />}
      </Scene>)}
      {homeCourse && <Scene key={JSON.stringify(homeCourse)} shown={tab === 'home'} change={change} side={sideOf('home')} layer="over"><CourseDetail onBack={press.back} course={homeCourse} active={active === 'home'} refreshTick={focusTick} onReplace={press.replaceHome} onEnrollmentChanged={press.refresh} /></Scene>}
      {noticesOpen && <Scene shown={tab === 'home'} change={change} side={sideOf('home')} layer="over"><NoticesScreen active={active === 'home'} refreshTick={focusTick} width={width} inner={inner} onBack={press.back} onOpen={press.openFromList} onEnrollmentChanged={press.refresh} /></Scene>}
      {opened.account === 'noticeSettings' && <Scene shown={tab === 'account'} change={change} side={sideOf('account')} layer="over"><NoticeSettingsScreen userId={me.id} active={active === 'account'} refreshTick={focusTick} push={push} onBack={press.back} /></Scene>}
      {uploaded && <Scene shown={opened[tab] === 'upload'} change={change} side={uploadSide ? sideOf(uploadSide) : 0} layer="over"><UploadScreen onBack={press.back} onImported={press.refresh} working={uploading} /></Scene>}
      </View></View></BarsProvider></Behind>
      {!!opened[tab] && <PageEdge drag={swipe.scene.drag} />}
      <Covered><TopBlur height={top} behind={pages} under={under} /></Covered>
    </View>
    <StudentTabBar me={me} tab={landing ?? tab} wide={wide} top={top} bottom={bottom} bars={bars} covered={!!opened[tab]} onNavigate={navigate} />
  </View></SceneDragContext.Provider>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.background },
  wide: { flexDirection: 'row-reverse' },
  main: { flex: 1, minWidth: 0 },
  scenes: { flex: 1 },
  secondary: { fontSize: 16, color: workspace.onBand, lineHeight: 24 },
  banner: { gap: 10, padding: 16, borderRadius: 16, backgroundColor: workspace.tint },
  action: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, color: colors.onAction, fontWeight: '500' },
}));
