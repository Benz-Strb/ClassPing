import { uploadedCourses } from '../lib/uploaded-courses';
import type { TimetableEntry } from '../lib/timetable-grid';
import { AppIcon } from '../ui/AppIcon';
import { themed, useTheme } from '../ui/theme';
import { useEffect, useState } from 'react';
import { StudySkeleton } from '../ui/StudyFeedback';
import { BackHandler, RefreshControl, StyleSheet, View } from 'react-native';
import { Page, Reveal, useDirection } from '../ui/motion';
import { Band } from '../ui/Band';
import { Pressable, ScrollView, Text, TextInput } from '../ui/primitives';
import { apiFetch, apiGet } from '../lib/api';
import { expireResponses, recall } from '../lib/memory';
import type { AgendaItem } from '../lib/agenda';
import { formatRate } from '../lib/attendance';
import type { StudentAttendanceSummary, StudentStudies } from '../lib/types';
import { AttendanceCourseSection } from './AttendanceCourseSection';
import { AttendanceSummarySection } from './AttendanceSummarySection';
import { useT } from '../lib/preferences';

const time = (value: string) => new Date(value).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
const dateLabel = (value: string) => new Date(`${value}T12:00:00+07:00`).toLocaleDateString('th-TH', {
  timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short',
});
// วิชาน้อยกว่านี้มองเห็นครบอยู่แล้ว ไม่ต้องมีช่องค้นหา
const SEARCH_FROM = 9;

// วิชาที่กดมาจากหน้าอื่น null คือกลับไปรายการวิชา times เพิ่มทุกครั้งที่กด กดวิชาเดิมซ้ำจะได้เปิดอีก
export interface OpenedCourse { course: AgendaItem['course'] | null; times: number }

export function CoursesScreen({ active, refreshTick = 0, opened, onOpenAccount, onEnrollmentChanged }: { active: boolean; refreshTick?: number; opened?: OpenedCourse | null; onOpenAccount: () => void; onEnrollmentChanged?: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [ownershipProof, setOwnershipProof] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [uploadedRows, setUploadedRows] = useState<TimetableEntry[]>([]);
  const [uploadedLoading, setUploadedLoading] = useState(true);
  const [uploadError, setUploadError] = useState(false);
  const [expandedUpload, setExpandedUpload] = useState<string | null>(null);
  const [data, setData] = useState<StudentStudies | null>(() => recall<StudentStudies>('/me/studies') ?? null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  // วงหมุนด้านบนขึ้นเฉพาะตอนดึงลงเอง กลับมาที่แท็บให้โหลดเงียบ ๆ
  const [pulled, setPulled] = useState(false);
  const [report, setReport] = useState(() => recall<StudentAttendanceSummary>('/me/reports/attendance') ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!active) return;
    let current = true;
    setUploadError(false);
    setUploadedLoading(recall('/me/timetable') === undefined);
    apiGet<{ rows: TimetableEntry[]; expiresAt: string; ownershipProof: string } | null>('/me/timetable')
      .then(value => { if (current) { const valid = value && Date.parse(value.expiresAt) > Date.now(); setUploadedRows(valid ? value.rows : []); setOwnershipProof(valid ? value.ownershipProof : null); } })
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
      setSelected((previous) => result.courses.some((course) => course.id === previous) ? previous : null);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'โหลดรายวิชาไม่สำเร็จ');
    }).finally(() => { if (current) { setLoading(false); setPulled(false); } });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  useEffect(() => {
    if (!active || (!selected && !expandedUpload)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { setSelected(null); setExpandedUpload(null); return true; });
    return () => subscription.remove();
  }, [active, selected, expandedUpload]);

  // ใช้คำตอบเดียวกับการ์ดสถิติด้านบน ไม่ได้ถามเซิร์ฟเวอร์เพิ่ม
  useEffect(() => {
    if (!active) return;
    let current = true;
    apiGet<StudentAttendanceSummary>('/me/reports/attendance').then(value => { if (current) setReport(value); }).catch(() => {});
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  useEffect(() => {
    if (!opened) return;
    setConnectError(null);
    setSelected(opened.course && 'id' in opened.course ? opened.course.id : null);
    setExpandedUpload(opened.course && 'uploaded' in opened.course ? opened.course.uploaded : null);
  }, [opened]);

  const imported = uploadedCourses(uploadedRows, data?.courses ?? []);
  const matchesSearch = (item: { code: string; name: string; section: string | null }) => `${item.code} ${item.name} ${item.section ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const searchable = (data?.courses.length ?? 0) + imported.length >= SEARCH_FROM;
  const filteredImported = imported.filter(matchesSearch);
  const weekdays = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const course = data?.courses.find((item) => item.id === selected);
  const sessions = data?.sessions.filter((session) => session.courseId === course?.id) ?? [];
  const openCourse = (id: string) => { setSelected(id); };

  function sessionList() {
    return sessions.length ? sessions.map((session, index) => <Reveal key={session.id} order={index} style={styles.session}>
      <Text style={styles.time}>{time(session.startsAt)}–{time(session.endsAt)}</Text>
      <View style={styles.sessionBody}>
        <Text style={styles.text}>{t(dateLabel(session.onDate))}</Text>
        <Text style={styles.muted}>{t(session.kind === 'exam' ? 'สอบ' : 'เรียน')}{session.title ? ` · ${session.title}` : ''} · {session.roomName || t('ยังไม่ระบุห้อง')}</Text>
      </View>
    </Reveal>) : <Text style={styles.empty}>{t('ยังไม่มีคาบใน 7 วันนี้')}</Text>;
  }

  const uploadedDetail = imported.find(item => item.key === expandedUpload);
  const from = useDirection(uploadedDetail || course ? 1 : 0);
  async function connectUploadedCourse() {
    if (!uploadedDetail || !ownershipProof || connecting) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const result = await apiFetch<{ results: { status: string; message: string; courseId?: string }[] }>('/me/timetable/enroll', { method: 'POST', body: JSON.stringify({ rows: uploadedDetail.rows, ownershipProof }) });
      const connected = result.results.find(item => (item.status === 'enrolled' || item.status === 'existing') && item.courseId);
      if (!connected) throw new Error(result.results[0]?.message ?? 'ยังเชื่อมรายวิชาไม่ได้');
      onEnrollmentChanged?.();
      const studies = await apiFetch<StudentStudies>('/me/studies');
      setData(studies);
      setSelected(connected.courseId!);
      setExpandedUpload(null);
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : 'เชื่อมรายวิชาไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setConnecting(false);
    }
  }

  if (uploadedDetail) return <Page key={uploadedDetail.key} from={from}><ScrollView contentContainerStyle={styles.content}>
    <Band><Pressable style={styles.backButton} onPress={() => setExpandedUpload(null)}><AppIcon name="back" size={20} /><Text style={styles.backText}>{t("ย้อนกลับไปรายวิชา")}</Text></Pressable>
    <View><Text accessibilityRole="header" style={styles.title}>{uploadedDetail.name || t('ยังไม่ระบุชื่อวิชา')}</Text>
      <Text style={styles.onBand}>{uploadedDetail.code} · {t(`กลุ่ม ${uploadedDetail.section || t('ยังไม่ระบุ')} · จากตารางที่อัปโหลด`)}</Text></View></Band>
    <View style={styles.panel}><Text accessibilityRole="header" style={styles.heading}>{t("ผลเข้าเรียนของฉัน")}</Text><Text style={styles.muted}>{t("วิชานี้ยังไม่เชื่อมกับรายวิชาที่ลงทะเบียนในระบบ จึงยังแสดงผลมาเรียน มาสาย ขาด และลาไม่ได้")}</Text>
      <Pressable disabled={connecting || !ownershipProof} accessibilityState={{ disabled: connecting || !ownershipProof, busy: connecting }} style={styles.action} onPress={() => void connectUploadedCourse()}><Text style={styles.actionText}>{t(connecting ? 'กำลังตรวจสอบรายวิชา…' : 'ยืนยันเข้ารายวิชาเพื่อดูผลเข้าเรียน')}</Text></Pressable>
      {connectError && <Text accessibilityRole="alert" style={styles.error}>{t(connectError)}</Text>}
    </View>
    {uploadedDetail.rows.map((row, index) => <View key={index} style={styles.panel}>
      <Text style={styles.text}>{t(row.weekday === null ? 'ยังไม่ระบุวัน' : `วัน${weekdays[row.weekday]}`)} · {row.startTime || '—'}–{row.endTime || '—'}</Text>
      <Text style={styles.muted}>{row.roomName || t('ยังไม่ระบุห้อง')}</Text>
      <Text style={styles.muted}>{row.teacherName || t('ยังไม่ระบุอาจารย์')}</Text>
    </View>)}
  </ScrollView></Page>;

  return <Page key={course?.id ?? 'course-list'} from={from}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={pulled && loading} onRefresh={() => { expireResponses(); setPulled(true); setReload((value) => value + 1); }} tintColor={colors.ink} />}>
    <Band>{course ? <>
      <Pressable accessibilityRole="button" style={styles.backButton} onPress={() => { setSelected(null); }}><AppIcon name="back" size={20} /><Text style={styles.backText}>{t("ย้อนกลับไปรายวิชา")}</Text></Pressable>
      <View><Text accessibilityRole="header" style={styles.title}>{course.name}</Text>
        <Text style={styles.onBand}>{course.code}{t(course.section ? ` · กลุ่ม ${course.section}` : '')}</Text></View>
    </> : <Text accessibilityRole="header" style={styles.title}>{t('รายวิชาของฉัน')}</Text>}</Band>
    {error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text><Pressable accessibilityRole="button" style={styles.back} onPress={() => setReload((value) => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    {!data ? loading && <StudySkeleton label={t("กำลังโหลดรายวิชา")} /> : course ? <>
      <AttendanceCourseSection key={course.id} courseId={course.id} refreshTick={refreshTick + reload} />
      <Text style={styles.heading}>{t("คาบเรียนและสอบ · 7 วัน")}</Text>
      {sessionList()}
    </> : <>
      <View style={styles.panel}><AttendanceSummarySection active={active} refreshTick={refreshTick + reload} onOpenAccount={onOpenAccount} /></View>
      <Text accessibilityRole="header" style={styles.heading}>{t("รายวิชาทั้งหมด")}</Text>
      {searchable && <View style={styles.searchField}><AppIcon name="search" color={colors.muted} size={20} /><TextInput accessibilityLabel={t("ค้นหารายวิชา")} placeholder={t("ค้นหารหัสหรือชื่อวิชา")} placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} style={styles.search} autoCapitalize="none" /></View>}
      {data.courses.filter(matchesSearch).map((item, index) => {
        const result = report?.courses.find(({ course: { id } }) => id === item.id);
        return <Reveal key={item.id} still={from === -1} order={search ? 0 : index + 1}><Pressable accessibilityRole="button" onPress={() => openCourse(item.id)} style={styles.course}>
          <View style={styles.courseText}><Text style={styles.courseName}>{item.name}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text></View>
          {result && <View style={styles.result}><Text style={styles.rate}>{formatRate(result.counts, result.attendanceRate)}</Text><Text style={[styles.muted, result.counts.absent > 0 && styles.absent]}>{t(`ขาด ${result.counts.absent}`)}</Text></View>}
          <AppIcon name="chevron" size={18} color={colors.muted} />
        </Pressable></Reveal>;
      })}
      {data.courses.length === 0 && imported.length === 0 && !uploadError && !uploadedLoading ? <Text style={styles.empty}>{t("ยังไม่มีรายวิชาที่ลงทะเบียน")}</Text> : !filteredImported.length && !uploadError && !uploadedLoading && !data.courses.some(matchesSearch) && <Text style={styles.empty}>{t("ไม่พบรายวิชา")}</Text>}
    </>}
    {!course && <>
      {filteredImported.map((item, index) => <Reveal key={item.key} still={from === -1} order={search ? 0 : (data?.courses.length ?? 0) + index + 1}><Pressable accessibilityLabel={t(`ดูรายละเอียด ${item.code} จากตารางที่อัปโหลด`)} onPress={() => { setConnectError(null); setExpandedUpload(item.key); }} style={styles.course}>
        <View style={styles.courseText}><Text style={styles.courseName}>{item.name || t('ยังไม่ระบุชื่อวิชา')}</Text><Text style={styles.muted}>{item.code}{t(item.section ? ` · กลุ่ม ${item.section}` : '')}</Text><Text style={styles.uploadedBadge}>{t("จากตารางที่อัปโหลด")}</Text></View>
        <AppIcon name="chevron" size={18} color={colors.muted} />
      </Pressable></Reveal>)}
      {uploadError && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t("โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ")}</Text><Pressable style={styles.back} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    </>}
  </ScrollView></Page>;
}

const useStyles = themed(({ colors, typography, cardSurface, workspace }) => StyleSheet.create({
  uploadedBadge: { fontSize: 12, lineHeight: 20, color: colors.action },
  content: { flexGrow: 1, paddingTop: 18, paddingBottom: 24, gap: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  title: { ...typography.pageTitle },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, marginTop: 8 },
  text: { fontSize: 16, lineHeight: 26, color: colors.ink },
  onBand: { fontSize: 14, lineHeight: 22, color: workspace.onBand },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.outline, borderRadius: 14 },
  search: { flex: 1, minWidth: 0, minHeight: 52, paddingHorizontal: 0, fontSize: 16, color: colors.ink },
  courseName: { fontSize: 17, lineHeight: 27, fontWeight: '500', color: colors.ink },
  course: { ...cardSurface, padding: 16, gap: 12, flexDirection: 'row', alignItems: 'center' },
  panel: { ...cardSurface, padding: 18, gap: 8 },
  courseText: { flex: 1, minWidth: 0 },
  result: { alignItems: 'flex-end' },
  rate: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  absent: { color: colors.danger },
  link: { fontSize: 14, lineHeight: 22, color: colors.action, textDecorationLine: 'underline' },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingRight: 12 },
  backText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  session: { ...cardSurface, padding: 16, gap: 10, flexDirection: 'row', flexWrap: 'wrap' },
  time: { minWidth: 112, fontSize: 15, lineHeight: 28, color: colors.ink, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sessionBody: { gap: 4, flex: 1, minWidth: 160 },
  empty: { ...cardSurface, paddingHorizontal: 14, paddingVertical: 32, fontSize: 16, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  feedback: { gap: 8 },
  error: { fontSize: 16, lineHeight: 24, color: colors.danger },
  action: { minHeight: 48, backgroundColor: colors.fill, padding: 16, alignItems: 'center', borderRadius: 12 },
  actionText: { fontSize: 16, fontWeight: '600', color: colors.onAction },
}));
