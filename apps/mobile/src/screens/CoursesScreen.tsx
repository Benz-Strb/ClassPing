import { errorMessage } from '../lib/errors';
import { uploadedCourses } from '../lib/uploaded-courses';
import type { TimetableEntry } from '../lib/timetable-grid';
import { AppIcon } from '../ui/AppIcon';
import { themed, useTheme } from '../ui/theme';
import { useEffect, useState } from 'react';
import { detailWidth, rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { Arrived, Reveal, Scene, useDirection, useWaited } from '../ui/motion';
import { Band } from '../ui/Band';
import { Pressable, ScrollView, Text, TextInput } from '../ui/primitives';
import { apiGet } from '../lib/api';
import { expireResponses, recall, watch } from '../lib/memory';
import type { CourseRef } from '../lib/places';
import { formatRate } from '../lib/attendance';
import type { StudentAttendanceSummary, StudentStudies } from '../lib/types';
import { AttendanceSummarySection } from './AttendanceSummarySection';
import { CourseDetail } from './CourseDetail';
import { useT } from '../lib/preferences';

// วิชาน้อยกว่านี้มองเห็นครบอยู่แล้ว ไม่ต้องมีช่องค้นหา
const SEARCH_FROM = 9;

interface SavedRows { rows: TimetableEntry[]; expiresAt: string }
const validRows = (saved: SavedRows | null | undefined) => saved && Date.parse(saved.expiresAt) > Date.now() ? saved.rows : [];

export function CoursesScreen({ active, refreshTick, opened, onOpen, onBack, onReplace, onOpenAccount, onEnrollmentChanged }: {
  active: boolean;
  refreshTick: number;
  opened: CourseRef | null;
  onOpen: (course: CourseRef) => void;
  onBack: () => void;
  onReplace: (course: CourseRef) => void;
  onOpenAccount: () => void;
  onEnrollmentChanged: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [uploadedRows, setUploadedRows] = useState(() => validRows(recall<SavedRows | null>('/me/timetable')));
  const [uploadedLoading, setUploadedLoading] = useState(() => recall('/me/timetable') === undefined);
  const [uploadError, setUploadError] = useState(false);
  const [data, setData] = useState<StudentStudies | null>(() => recall<StudentStudies>('/me/studies') ?? null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  // วงหมุนด้านบนขึ้นเฉพาะตอนดึงลงเอง กลับมาที่แท็บให้โหลดเงียบ ๆ
  const [pulled, setPulled] = useState(false);
  const [report, setReport] = useState(() => recall<StudentAttendanceSummary>('/me/reports/attendance') ?? null);
  const [reportFailed, setReportFailed] = useState(false);
  const [search, setSearch] = useState('');
  const waited = useWaited(!data);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setUploadError(false);
    setUploadedLoading(recall('/me/timetable') === undefined);
    apiGet<SavedRows | null>('/me/timetable')
      .then(value => { if (current) setUploadedRows(validRows(value)); })
      .catch(() => { if (current) setUploadError(true); })
      .finally(() => { if (current) setUploadedLoading(false); });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setLoading(true);
    setError(null);
    apiGet<StudentStudies>('/me/studies').then((result) => {
      if (!current) return;
      setData(result);
    }).catch((cause: unknown) => {
      if (current) setError(errorMessage(cause, 'โหลดรายวิชาไม่สำเร็จ'));
    }).finally(() => { if (current) { setLoading(false); setPulled(false); } });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  useEffect(() => watch('/me/reports/attendance', setReport), []);
  // ใช้คำตอบเดียวกับการ์ดสถิติด้านบน ไม่ได้ถามเซิร์ฟเวอร์เพิ่ม
  useEffect(() => {
    if (!active) return;
    let current = true;
    apiGet<StudentAttendanceSummary>('/me/reports/attendance').then(value => { if (current) setReport(value); }).catch(() => { if (current) setReportFailed(true); });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  const imported = uploadedCourses(uploadedRows, data?.courses ?? []);
  const matchesSearch = (item: { code: string; name: string; section: string | null }) => `${item.code} ${item.name} ${item.section ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const searchable = (data?.courses.length ?? 0) + imported.length >= SEARCH_FROM;
  const found = data?.courses.filter(matchesSearch) ?? [];
  const filteredImported = imported.filter(matchesSearch);
  const from = useDirection(opened ? 1 : 0);

  return <View style={styles.root}><Scene shown={!opened} from={from} layer="under"><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pulled && loading} onRefresh={() => { expireResponses(); setPulled(true); setReload((value) => value + 1); }} tintColor={colors.action} />}>
    <Band><Text accessibilityRole="header" style={styles.title}>{t('รายวิชาของฉัน')}</Text></Band>
    {error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text><Pressable accessibilityRole="button" style={styles.back} onPress={() => setReload((value) => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    {(data || !error) && <>
      <AttendanceSummarySection active={active} refreshTick={refreshTick + reload} quiet={!!error} onOpenAccount={onOpenAccount} />
      {(!data || data.courses.length > 0) && <Text accessibilityRole="header" style={styles.heading}>{t("รายวิชาทั้งหมด")}</Text>}
    </>}
    {!data ? !error && <Skeleton label={t("กำลังโหลดรายวิชา")} style={styles.list}>{times(4, index => <View key={index} style={[styles.course, index > 0 && styles.divided, rowFade(index)]}>
      <View style={styles.courseText}><TextBone like={styles.courseName} width={titleWidth(index)} /><TextBone like={styles.muted} width={detailWidth(index)} /></View>
      <View style={styles.result}><TextBone like={styles.rate} width={50} /><TextBone like={styles.muted} width={36} /></View>
      <AppIcon name="chevron" size={18} color={colors.muted} />
    </View>)}</Skeleton> : <Arrived waited={waited}>
      {searchable && <View style={styles.searchField}><TextInput accessibilityLabel={t("ค้นหารายวิชา")} placeholder={t("ค้นหารหัสหรือชื่อวิชา")} placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} style={styles.search} autoCapitalize="none" /><View pointerEvents="none" style={styles.searchIcon}><AppIcon name="search" color={colors.muted} size={20} /></View>{search !== '' && <Pressable accessibilityLabel={t("ล้างคำค้น")} onPress={() => setSearch('')} style={styles.searchClear}><AppIcon name="close" color={colors.muted} size={18} /></Pressable>}</View>}
      {found.length > 0 && <Reveal order={1} style={styles.list}>{found.map((item, index) => {
        const result = report?.courses.find(({ course: { id } }) => id === item.id);
        return <Pressable still key={item.id} onPress={() => onOpen({ id: item.id })} style={[styles.course, index > 0 && styles.divided]}>
          <View style={styles.courseText}><Text style={styles.courseName}>{item.name}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text></View>
          {!report && !reportFailed && <Skeleton label={t("กำลังโหลดสถิติการเข้าเรียน")} style={styles.result}><TextBone like={styles.rate} width={50} /><TextBone like={styles.muted} width={36} /></Skeleton>}
          {result && <View style={styles.result}><Text style={styles.rate}>{formatRate(result.counts, result.attendanceRate)}</Text><MissedNote result={result} /></View>}
          <AppIcon name="chevron" size={18} color={colors.muted} />
        </Pressable>;
      })}</Reveal>}
      {!found.length && !filteredImported.length && !uploadError && !uploadedLoading && <Text style={styles.empty}>{t(data.courses.length || imported.length ? "ไม่พบรายวิชา" : "ยังไม่มีรายวิชาที่ลงทะเบียน")}</Text>}
    </Arrived>}
    {(data || error) && filteredImported.length > 0 && <>
      <Text accessibilityRole="header" style={styles.heading}>{t("จากตารางที่อัปโหลด")}</Text>
      <Reveal order={2} style={styles.list}>{filteredImported.map((item, index) => <Pressable still key={item.key} accessibilityLabel={t(`ดูรายละเอียด ${item.code} จากตารางที่อัปโหลด`)} onPress={() => onOpen({ uploaded: item.key })} style={[styles.course, index > 0 && styles.divided]}>
        <View style={styles.courseText}><Text style={styles.courseName}>{item.name || t('ยังไม่ระบุชื่อวิชา')}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text></View>
        <AppIcon name="chevron" size={18} color={colors.muted} />
      </Pressable>)}</Reveal>
    </>}
    {uploadError && !error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t("โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ")}</Text><Pressable style={styles.back} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
  </ScrollView></Scene>
    {opened && <Scene key={JSON.stringify(opened)} shown from={from} layer="over"><CourseDetail onBack={onBack} course={opened} active={active} refreshTick={refreshTick} onReplace={onReplace} onEnrollmentChanged={onEnrollmentChanged} /></Scene>}
  </View>;
}

// ใต้อัตราเข้าเรียนมีที่บรรทัดเดียว บอกเรื่องที่สำคัญกว่าก่อน
function MissedNote({ result: { counts, missed } }: { result: StudentAttendanceSummary['courses'][number] }) {
  const t = useT();
  const styles = useStyles();
  if (missed && missed.count > missed.max) return <Text style={[styles.muted, styles.absent]}>{t('หมดสิทธิ์สอบ')}</Text>;
  if (missed && missed.count > 0 && missed.count === missed.max) return <Text style={[styles.muted, styles.used]}>{t('ขาดและลาครบแล้ว')}</Text>;
  return counts.absent > 0 && <Text style={[styles.muted, styles.absent]}>{t(`ขาด ${counts.absent}`)}</Text>;
}

const useStyles = themed(({ colors, typography, cardSurface }) => StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, paddingTop: 18, paddingBottom: 24, gap: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  title: { ...typography.pageTitle },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, marginTop: 8 },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  searchField: { justifyContent: 'center' },
  searchIcon: { position: 'absolute', left: 14 },
  searchClear: { position: 'absolute', right: 2, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  search: { minHeight: 52, paddingLeft: 42, paddingRight: 50, borderWidth: 1, borderColor: colors.outline, borderRadius: 14 },
  courseName: { fontSize: 17, lineHeight: 27, fontWeight: '500', color: colors.ink },
  list: { ...cardSurface },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  course: { minHeight: 80, paddingHorizontal: 16, paddingVertical: 12, gap: 12, flexDirection: 'row', alignItems: 'center' },
  courseText: { flex: 1, minWidth: 0 },
  result: { alignItems: 'flex-end' },
  rate: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  absent: { color: colors.danger },
  used: { color: colors.warning },
  link: { fontSize: 14, lineHeight: 22, color: colors.action, textDecorationLine: 'underline' },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  empty: { ...cardSurface, paddingHorizontal: 14, paddingVertical: 32, fontSize: 16, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  feedback: { gap: 8 },
  error: { fontSize: 16, lineHeight: 24, color: colors.danger },
}));
