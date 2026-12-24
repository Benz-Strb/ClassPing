import { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { apiFetch, apiGet } from '../lib/api';
import { expireResponses, recall } from '../lib/memory';
import type { CourseRef } from '../lib/places';
import { useT } from '../lib/preferences';
import type { TimetableEntry } from '../lib/timetable-grid';
import type { StudentStudies } from '../lib/types';
import { uploadedCourses } from '../lib/uploaded-courses';
import { Band } from '../ui/Band';
import { Reveal } from '../ui/motion';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { StudySkeleton } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';
import { AttendanceCourseSection } from './AttendanceCourseSection';

interface SavedRows { rows: TimetableEntry[]; expiresAt: string; ownershipProof: string }

const time = (value: string) => new Date(value).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
const dateLabel = (value: string) => new Date(`${value}T12:00:00+07:00`).toLocaleDateString('th-TH', {
  timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short',
});
const weekdays = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

// รายละเอียดวิชาเดียว เปิดซ้อนได้จากทั้งแท็บตารางเรียนและรายวิชา
export function CourseDetail({ course: ref, active, refreshTick, onReplace, onEnrollmentChanged }: {
  course: CourseRef;
  active: boolean;
  refreshTick: number;
  onReplace: (course: CourseRef) => void;
  onEnrollmentChanged: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [data, setData] = useState(() => recall<StudentStudies>('/me/studies') ?? null);
  const [saved, setSaved] = useState(() => recall<SavedRows | null>('/me/timetable'));
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [pulling, setPulling] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    Promise.all([
      apiGet<StudentStudies>('/me/studies').then(value => { if (current) setData(value); }),
      apiGet<SavedRows | null>('/me/timetable').then(value => { if (current) setSaved(value); }),
    ]).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'โหลดรายวิชาไม่สำเร็จ');
    }).finally(() => { if (current) setPulling(false); });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  const timetable = saved && Date.parse(saved.expiresAt) > Date.now() ? saved : null;
  const course = data && 'id' in ref ? data.courses.find(({ id }) => id === ref.id) : undefined;
  const uploaded = data && 'uploaded' in ref ? uploadedCourses(timetable?.rows ?? [], data.courses).find(({ key }) => key === ref.uploaded) : undefined;
  const ownershipProof = timetable?.ownershipProof;
  const missing = !!data && !connecting && ('id' in ref ? !course : saved !== undefined && !uploaded);
  const sessions = data?.sessions.filter(({ courseId }) => courseId === course?.id) ?? [];
  const heading = course ?? uploaded;

  async function connect() {
    if (!uploaded || !ownershipProof || connecting) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const result = await apiFetch<{ results: { status: string; message: string; courseId?: string }[] }>('/me/timetable/enroll', { method: 'POST', body: JSON.stringify({ rows: uploaded.rows, ownershipProof }) });
      const connected = result.results.find(item => (item.status === 'enrolled' || item.status === 'existing') && item.courseId);
      if (!connected) throw new Error(result.results[0]?.message ?? 'ยังเชื่อมรายวิชาไม่ได้');
      onEnrollmentChanged();
      setData(await apiGet<StudentStudies>('/me/studies'));
      onReplace({ id: connected.courseId! });
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : 'เชื่อมรายวิชาไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setConnecting(false);
    }
  }

  const retry = () => { expireResponses(); setReload(value => value + 1); };

  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); retry(); }} tintColor={colors.action} />}>
    <Band>{heading && <View><Text accessibilityRole="header" style={styles.title}>{heading.name || t('ยังไม่ระบุชื่อวิชา')}</Text>
        <Text style={styles.onBand}>{uploaded ? `${uploaded.code} · ${t(`กลุ่ม ${uploaded.section || t('ยังไม่ระบุ')} · จากตารางที่อัปโหลด`)}` : `${heading.code}${t(heading.section ? ` · กลุ่ม ${heading.section}` : '')}`}</Text></View>}</Band>
    {error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text><Pressable style={styles.retry} onPress={retry}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    {!heading && !missing && !error && <StudySkeleton label={t("กำลังโหลดรายวิชา")} />}
    {missing && !error && <Text style={styles.empty}>{t("ไม่พบรายวิชา")}</Text>}
    {course && <>
      <AttendanceCourseSection courseId={course.id} refreshTick={refreshTick + reload} />
      <Text style={styles.heading}>{t("คาบเรียนและสอบ · 7 วัน")}</Text>
      {sessions.length ? sessions.map((session, index) => <Reveal key={session.id} order={index} style={styles.session}>
        <Text style={styles.time}>{time(session.startsAt)}–{time(session.endsAt)}</Text>
        <View style={styles.sessionBody}>
          <Text style={styles.text}>{t(dateLabel(session.onDate))}</Text>
          <Text style={styles.muted}>{t(session.kind === 'exam' ? 'สอบ' : 'เรียน')}{session.title ? ` · ${session.title}` : ''} · {session.roomName || t('ยังไม่ระบุห้อง')}</Text>
        </View>
      </Reveal>) : <Text style={styles.empty}>{t('ยังไม่มีคาบใน 7 วันนี้')}</Text>}
    </>}
    {uploaded && <>
      <View style={styles.panel}><Text accessibilityRole="header" style={styles.heading}>{t("ผลเข้าเรียนของฉัน")}</Text><Text style={styles.muted}>{t("วิชานี้ยังไม่เชื่อมกับรายวิชาที่ลงทะเบียนในระบบ จึงยังแสดงผลมาเรียน มาสาย ขาด และลาไม่ได้")}</Text>
        <Pressable disabled={connecting || !ownershipProof} accessibilityState={{ disabled: connecting || !ownershipProof, busy: connecting }} style={styles.action} onPress={() => void connect()}><Text style={styles.actionText}>{t(connecting ? 'กำลังตรวจสอบรายวิชา…' : 'ยืนยันเข้ารายวิชาเพื่อดูผลเข้าเรียน')}</Text></Pressable>
        {connectError && <Text accessibilityRole="alert" style={styles.error}>{t(connectError)}</Text>}
      </View>
      {uploaded.rows.map((row, index) => <View key={index} style={styles.panel}>
        <Text style={styles.text}>{t(row.weekday === null ? 'ยังไม่ระบุวัน' : `วัน${weekdays[row.weekday]}`)} · {row.startTime || '—'}–{row.endTime || '—'}</Text>
        <Text style={styles.muted}>{row.roomName || t('ยังไม่ระบุห้อง')}</Text>
        <Text style={styles.muted}>{row.teacherName || t('ยังไม่ระบุอาจารย์')}</Text>
      </View>)}
    </>}
  </ScrollView>;
}

const useStyles = themed(({ colors, typography, cardSurface, workspace }) => StyleSheet.create({
  content: { flexGrow: 1, paddingTop: 18, paddingBottom: 24, gap: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  title: { ...typography.pageTitle },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, marginTop: 8 },
  text: { fontSize: 16, lineHeight: 26, color: colors.ink },
  onBand: { fontSize: 14, lineHeight: 22, color: workspace.onBand },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  panel: { ...cardSurface, padding: 18, gap: 8 },
  link: { fontSize: 14, lineHeight: 22, color: colors.action, textDecorationLine: 'underline' },
  retry: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  session: { ...cardSurface, padding: 16, gap: 10, flexDirection: 'row', flexWrap: 'wrap' },
  time: { minWidth: 112, fontSize: 15, lineHeight: 28, color: colors.ink, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sessionBody: { gap: 4, flex: 1, minWidth: 160 },
  empty: { ...cardSurface, paddingHorizontal: 14, paddingVertical: 32, fontSize: 16, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  feedback: { gap: 8 },
  error: { fontSize: 16, lineHeight: 24, color: colors.danger },
  action: { minHeight: 48, backgroundColor: colors.fill, padding: 16, alignItems: 'center', borderRadius: 12 },
  actionText: { fontSize: 16, fontWeight: '600', color: colors.onAction },
}));
