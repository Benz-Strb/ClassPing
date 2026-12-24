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
import { expireResponses, recall } from '../lib/memory';
import type { CourseRef } from '../lib/places';
import { formatRate } from '../lib/attendance';
import type { StudentAttendanceSummary, StudentStudies } from '../lib/types';
import { AttendanceSummarySection } from './AttendanceSummarySection';
import { CourseDetail } from './CourseDetail';
import { useT } from '../lib/preferences';

// วิชาน้อยกว่านี้มองเห็นครบอยู่แล้ว ไม่ต้องมีช่องค้นหา
const SEARCH_FROM = 9;

export function CoursesScreen({ active, refreshTick, opened, onOpen, onReplace, onOpenAccount, onEnrollmentChanged }: {
  active: boolean;
  refreshTick: number;
  opened: CourseRef | null;
  onOpen: (course: CourseRef) => void;
  onReplace: (course: CourseRef) => void;
  onOpenAccount: () => void;
  onEnrollmentChanged: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [uploadedRows, setUploadedRows] = useState<TimetableEntry[]>([]);
  const [uploadedLoading, setUploadedLoading] = useState(true);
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
    apiGet<{ rows: TimetableEntry[]; expiresAt: string } | null>('/me/timetable')
      .then(value => { if (current) { const valid = value && Date.parse(value.expiresAt) > Date.now(); setUploadedRows(valid ? value.rows : []); } })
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
      if (current) setError(cause instanceof Error ? cause.message : 'โหลดรายวิชาไม่สำเร็จ');
    }).finally(() => { if (current) { setLoading(false); setPulled(false); } });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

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
  const filteredImported = imported.filter(matchesSearch);
  const from = useDirection(opened ? 1 : 0);

  return <View style={styles.root}><Scene shown={!opened} from={from}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pulled && loading} onRefresh={() => { expireResponses(); setPulled(true); setReload((value) => value + 1); }} tintColor={colors.ink} />}>
    <Band><Text accessibilityRole="header" style={styles.title}>{t('รายวิชาของฉัน')}</Text></Band>
    {error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text><Pressable accessibilityRole="button" style={styles.back} onPress={() => setReload((value) => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    {(data || !error) && <>
      <View style={styles.panel}><AttendanceSummarySection active={active} refreshTick={refreshTick + reload} onOpenAccount={onOpenAccount} /></View>
      <Text accessibilityRole="header" style={styles.heading}>{t("รายวิชาทั้งหมด")}</Text>
    </>}
    {!data ? !error && <Skeleton label={t("กำลังโหลดรายวิชา")} style={styles.rows}>{times(4, index => <View key={index} style={[styles.course, rowFade(index)]}>
      <View style={styles.courseText}><TextBone like={styles.courseName} width={titleWidth(index)} /><TextBone like={styles.muted} width={detailWidth(index)} /></View>
      <View style={styles.result}><TextBone like={styles.rate} width={50} /><TextBone like={styles.muted} width={36} /></View>
      <AppIcon name="chevron" size={18} color={colors.muted} />
    </View>)}</Skeleton> : <Arrived waited={waited}>
      {searchable && <View style={styles.searchField}><AppIcon name="search" color={colors.muted} size={20} /><TextInput accessibilityLabel={t("ค้นหารายวิชา")} placeholder={t("ค้นหารหัสหรือชื่อวิชา")} placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} style={styles.search} autoCapitalize="none" /></View>}
      {data.courses.filter(matchesSearch).map((item, index) => {
        const result = report?.courses.find(({ course: { id } }) => id === item.id);
        return <Reveal key={item.id} order={search ? 0 : index + 1}><Pressable accessibilityRole="button" onPress={() => onOpen({ id: item.id })} style={styles.course}>
          <View style={styles.courseText}><Text style={styles.courseName}>{item.name}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text></View>
          {!report && !reportFailed && <Skeleton label={t("กำลังโหลดสถิติการเข้าเรียน")} style={styles.result}><TextBone like={styles.rate} width={50} /><TextBone like={styles.muted} width={36} /></Skeleton>}
          {result && <View style={styles.result}><Text style={styles.rate}>{formatRate(result.counts, result.attendanceRate)}</Text><Text style={[styles.muted, result.counts.absent > 0 && styles.absent]}>{t(`ขาด ${result.counts.absent}`)}</Text></View>}
          <AppIcon name="chevron" size={18} color={colors.muted} />
        </Pressable></Reveal>;
      })}
      {data.courses.length === 0 && imported.length === 0 && !uploadError && !uploadedLoading ? <Text style={styles.empty}>{t("ยังไม่มีรายวิชาที่ลงทะเบียน")}</Text> : !filteredImported.length && !uploadError && !uploadedLoading && !data.courses.some(matchesSearch) && <Text style={styles.empty}>{t("ไม่พบรายวิชา")}</Text>}
    </Arrived>}
    {(data || error) && filteredImported.map((item, index) => <Reveal key={item.key} order={search ? 0 : (data?.courses.length ?? 0) + index + 1}><Pressable accessibilityLabel={t(`ดูรายละเอียด ${item.code} จากตารางที่อัปโหลด`)} onPress={() => onOpen({ uploaded: item.key })} style={styles.course}>
      <View style={styles.courseText}><Text style={styles.courseName}>{item.name || t('ยังไม่ระบุชื่อวิชา')}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text><Text style={styles.uploadedBadge}>{t("จากตารางที่อัปโหลด")}</Text></View>
      <AppIcon name="chevron" size={18} color={colors.muted} />
    </Pressable></Reveal>)}
    {uploadError && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t("โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ")}</Text><Pressable style={styles.back} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
  </ScrollView></Scene>
    {opened && <Scene key={JSON.stringify(opened)} shown from={from}><CourseDetail course={opened} active={active} refreshTick={refreshTick} onReplace={onReplace} onEnrollmentChanged={onEnrollmentChanged} /></Scene>}
  </View>;
}

const useStyles = themed(({ colors, typography, cardSurface }) => StyleSheet.create({
  root: { flex: 1 },
  uploadedBadge: { fontSize: 12, lineHeight: 20, color: colors.action },
  content: { flexGrow: 1, paddingTop: 18, paddingBottom: 24, gap: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  title: { ...typography.pageTitle },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, marginTop: 8 },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.outline, borderRadius: 14 },
  search: { flex: 1, minWidth: 0, minHeight: 52, paddingHorizontal: 0, fontSize: 16, color: colors.ink },
  courseName: { fontSize: 17, lineHeight: 27, fontWeight: '500', color: colors.ink },
  course: { ...cardSurface, padding: 16, gap: 12, flexDirection: 'row', alignItems: 'center' },
  panel: { ...cardSurface, padding: 18, gap: 8 },
  rows: { gap: 16 },
  courseText: { flex: 1, minWidth: 0 },
  result: { alignItems: 'flex-end' },
  rate: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  absent: { color: colors.danger },
  link: { fontSize: 14, lineHeight: 22, color: colors.action, textDecorationLine: 'underline' },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  empty: { ...cardSurface, paddingHorizontal: 14, paddingVertical: 32, fontSize: 16, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  feedback: { gap: 8 },
  error: { fontSize: 16, lineHeight: 24, color: colors.danger },
}));
