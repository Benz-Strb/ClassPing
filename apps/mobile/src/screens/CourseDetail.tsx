import { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { clock, dayOf, shortDate } from '../lib/agenda';
import { apiFetch, apiGet } from '../lib/api';
import { expireResponses, recall } from '../lib/memory';
import type { CourseRef } from '../lib/places';
import { useT } from '../lib/preferences';
import { roomLabel, type TimetableEntry } from '../lib/timetable-grid';
import type { StudentStudies } from '../lib/types';
import { joinedCourse, uploadedCourses } from '../lib/uploaded-courses';
import { Band } from '../ui/Band';
import { Arrived, Reveal, useWaited } from '../ui/motion';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { Skeleton, TextBone } from '../ui/Skeleton';
import { themed, useTheme } from '../ui/theme';
import { AttendanceCourseSection } from './AttendanceCourseSection';

interface SavedRows { rows: TimetableEntry[]; expiresAt: string; ownershipProof: string }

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
  // ของที่จำไว้อาจเก่า ต้องโหลดเสร็จก่อนจึงบอกได้ว่าไม่พบวิชา
  const [checked, setChecked] = useState(false);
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
    ]).then(() => { if (current) setChecked(true); }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : 'โหลดรายวิชาไม่สำเร็จ');
    }).finally(() => { if (current) setPulling(false); });
    return () => { current = false; };
  }, [active, reload, refreshTick]);

  const timetable = saved && Date.parse(saved.expiresAt) > Date.now() ? saved : null;
  const course = data && 'id' in ref ? data.courses.find(({ id }) => id === ref.id) : undefined;
  const uploaded = data && 'uploaded' in ref ? uploadedCourses(timetable?.rows ?? [], data.courses).find(({ key }) => key === ref.uploaded) : undefined;
  const joined = data && 'uploaded' in ref ? joinedCourse(ref.uploaded, data.courses)?.id : undefined;
  const ownershipProof = timetable?.ownershipProof;
  const heading = course ?? uploaded;
  const missing = checked && !connecting && !heading && !joined;
  const today = dayOf(Date.now());
  const sessions = data?.sessions.filter(({ courseId, onDate }) => courseId === course?.id && onDate >= today) ?? [];
  const loading = !heading && !missing && !error;
  const waited = useWaited(loading);

  // เข้าร่วมวิชานี้แล้ว ไม่ว่าจากหน้าไหน เปลี่ยนเป็นหน้าวิชาจริง
  useEffect(() => {
    if (joined && !connecting) onReplace({ id: joined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, connecting]);

  async function connect() {
    if (!uploaded || !ownershipProof || connecting) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const result = await apiFetch<{ results: { status: string; message: string; courseId?: string }[] }>('/me/timetable/enroll', { method: 'POST', body: JSON.stringify({ rows: uploaded.rows, ownershipProof }) });
      const connected = result.results.find(item => (item.status === 'enrolled' || item.status === 'existing') && item.courseId);
      if (!connected) throw new Error(result.results[0]?.message ?? 'ยังเข้าร่วมรายวิชานี้ไม่ได้');
      onEnrollmentChanged();
      // เข้าร่วมสำเร็จแล้ว โหลดรายวิชาใหม่ไม่ได้ไม่ใช่การเข้าร่วมล้มเหลว
      await apiGet<StudentStudies>('/me/studies').then(setData, () => undefined);
      onReplace({ id: connected.courseId! });
    } catch (cause) {
      setConnectError(cause instanceof Error ? cause.message : 'เข้าร่วมรายวิชาไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setConnecting(false);
    }
  }

  const retry = () => { expireResponses(); setReload(value => value + 1); };

  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); retry(); }} tintColor={colors.action} />}>
    <Band>{loading && <Skeleton label={t("กำลังโหลดรายวิชา")} tone="band"><TextBone like={styles.title} width="64%" /><TextBone like={styles.onBand} width="36%" /></Skeleton>}{heading && <View><Text accessibilityRole="header" style={styles.title}>{heading.name || t('ยังไม่ระบุชื่อวิชา')}</Text>
        <Text style={styles.onBand}>{uploaded ? `${uploaded.code} · ${t(`กลุ่ม ${uploaded.section || t('ยังไม่ระบุ')} · จากตารางที่อัปโหลด`)}` : `${heading.code}${t(heading.section ? ` · กลุ่ม ${heading.section}` : '')}`}</Text></View>}</Band>
    {error && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text><Pressable style={styles.retry} onPress={retry}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable></View>}
    {missing && !error && <Text style={styles.empty}>{t("ไม่พบรายวิชา")}</Text>}
    {/* รู้รหัสวิชาอยู่แล้ว โหลดผลเข้าเรียนไปพร้อมกันได้ ไม่ต้องรอชื่อวิชา */}
    {'id' in ref && (course || loading) && <>
      <AttendanceCourseSection courseId={ref.id} refreshTick={refreshTick + reload}>
        <Text accessibilityRole="header" style={styles.heading}>{t("คาบใน 7 วันนี้")}</Text>
        {loading ? <Skeleton label={t("กำลังโหลดคาบเรียน")} style={styles.list}><View style={styles.session}>
          <View style={styles.sessionText}><TextBone like={styles.day} width={92} /><TextBone like={styles.muted} width={132} /></View>
        </View></Skeleton> : <Arrived waited={waited}><Reveal style={styles.list}>{sessions.length ? sessions.map((session, index) => <View key={session.id} style={[styles.session, index > 0 && styles.divided]}>
          <View style={styles.sessionText}>
            <Text style={styles.day}>{t(shortDate(session.onDate))}</Text>
            <Text style={styles.muted}>{clock(Date.parse(session.startsAt))}–{clock(Date.parse(session.endsAt))} · {t(session.roomName ? roomLabel(session.roomName) : 'ยังไม่ระบุห้อง')}{session.title ? ` · ${session.title}` : ''}</Text>
          </View>
          {session.kind === 'exam' && <Text maxFontSizeMultiplier={1.4} style={styles.exam}>{t('สอบ')}</Text>}
        </View>) : <Text style={[styles.muted, styles.none]}>{t('ยังไม่มีคาบใน 7 วันนี้')}</Text>}</Reveal></Arrived>}
      </AttendanceCourseSection>
    </>}
    {'uploaded' in ref && loading && <Skeleton label={t("กำลังโหลดรายวิชา")} style={styles.rows}>
      <Text style={styles.heading}>{t('เวลาเรียน')}</Text>
      <View style={styles.list}><View style={styles.session}><View style={styles.sessionText}><TextBone like={styles.day} width={92} /><TextBone like={styles.muted} width={148} /><TextBone like={styles.muted} width={110} /></View></View></View>
      <View style={styles.panel}><Text style={styles.panelTitle}>{t("ผลเข้าเรียนของฉัน")}</Text><Text style={styles.muted}>{t('เข้าร่วมรายวิชานี้ก่อน จึงจะเห็นผลเข้าเรียน')}</Text><Pressable disabled style={styles.action}><Text style={styles.actionText}>{t('เข้าร่วมรายวิชา')}</Text></Pressable></View>
    </Skeleton>}
    {uploaded && <Arrived waited={waited}><Reveal style={styles.rows}>
      <Text accessibilityRole="header" style={styles.heading}>{t('เวลาเรียน')}</Text>
      <View style={styles.list}>{uploaded.rows.map((row, index) => <View key={index} style={[styles.session, index > 0 && styles.divided]}>
        <View style={styles.sessionText}>
          <Text style={styles.day}>{t(row.weekday === null ? 'ยังไม่ระบุวัน' : `วัน${weekdays[row.weekday]}`)}</Text>
          <Text style={styles.muted}>{row.startTime && row.endTime ? `${row.startTime}–${row.endTime}` : t('ยังไม่ระบุเวลา')} · {t(row.roomName ? roomLabel(row.roomName) : 'ยังไม่ระบุห้อง')}</Text>
          <Text style={styles.muted}>{row.teacherName || t('ยังไม่ระบุอาจารย์')}</Text>
        </View>
      </View>)}</View>
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.panelTitle}>{t("ผลเข้าเรียนของฉัน")}</Text>
        <Text style={styles.muted}>{t('เข้าร่วมรายวิชานี้ก่อน จึงจะเห็นผลเข้าเรียน')}</Text>
        <Pressable disabled={connecting || !ownershipProof} accessibilityState={{ disabled: connecting || !ownershipProof, busy: connecting }} style={styles.action} onPress={() => void connect()}><Text style={styles.actionText}>{t(connecting ? 'กำลังเข้าร่วม…' : 'เข้าร่วมรายวิชา')}</Text></Pressable>
        {connectError && <Text accessibilityRole="alert" style={styles.error}>{t(connectError)}</Text>}
      </View>
    </Reveal></Arrived>}
  </ScrollView>;
}

const useStyles = themed(({ colors, typography, cardSurface, workspace }) => StyleSheet.create({
  content: { flexGrow: 1, paddingTop: 18, paddingBottom: 24, gap: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  title: { ...typography.pageTitle },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink, marginTop: 8 },
  onBand: { fontSize: 14, lineHeight: 22, color: workspace.onBand },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  rows: { gap: 16 },
  panelTitle: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.ink },
  panel: { ...cardSurface, padding: 18, gap: 8 },
  link: { fontSize: 14, lineHeight: 22, color: colors.action, textDecorationLine: 'underline' },
  retry: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  list: { ...cardSurface },
  session: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  day: { fontSize: 16, lineHeight: 26, fontWeight: '500', color: colors.ink },
  sessionText: { flex: 1, minWidth: 0 },
  exam: { fontSize: 13, lineHeight: 21, fontWeight: '500', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 3, color: colors.warning, backgroundColor: colors.warningBg },
  none: { padding: 16 },
  empty: { ...cardSurface, paddingHorizontal: 14, paddingVertical: 32, fontSize: 16, lineHeight: 26, color: colors.muted, textAlign: 'center' },
  feedback: { gap: 8 },
  error: { fontSize: 16, lineHeight: 24, color: colors.danger },
  action: { minHeight: 48, marginTop: 8, backgroundColor: colors.fill, padding: 16, alignItems: 'center', borderRadius: 12 },
  actionText: { fontSize: 16, fontWeight: '600', color: colors.onAction },
}));
