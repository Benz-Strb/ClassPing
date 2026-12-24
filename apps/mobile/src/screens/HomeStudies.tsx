import { SectionHeading } from '../ui/SectionHeading';
import { useEffect, useState } from 'react';
import { StudySkeleton } from '../ui/StudyFeedback';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { ApiError, apiGet } from '../lib/api';
import { recall } from '../lib/memory';
import type { StudentStudies } from '../lib/types';
import { Reveal } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { themed } from '../ui/theme';
import { useT } from '../lib/preferences';

export function HomeStudies({ refreshTick = 0, onOpenCourses, onOpenAccount }: { refreshTick?: number; onOpenCourses: () => void; onOpenAccount: () => void }) {
  const t = useT();
  const styles = useStyles();
  const {fontScale} = useWindowDimensions();
  const [data, setData] = useState<StudentStudies | null>(() => recall<StudentStudies>('/me/studies') ?? null);
  const [error, setError] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    apiGet<StudentStudies>('/me/studies').then(value => { if (active) setData(value); }).catch(cause => { if (active) setError(cause instanceof ApiError ? cause.status : 0); });
    return () => { active = false; };
  }, [revision, refreshTick]);
  const sessions = data?.sessions.filter(session => session.onDate === data.from) ?? [];
  const time = (value: string) => new Date(value).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
  return <View style={styles.section}>
    <SectionHeading icon="calendar">{t("คาบเรียนวันนี้")}</SectionHeading>
    {error !== null && <View style={styles.feedback}><Text style={styles.muted}>{t(error === 403 ? 'บัญชีนี้ยังไม่มีสิทธิ์ดูตารางเรียน' : 'ยังโหลดตารางเรียนไม่ได้ กรุณาลองอีกครั้ง')}</Text><Pressable onPress={error === 403 ? onOpenAccount : () => setRevision(value => value + 1)} style={styles.retry}><Text style={styles.retryText}>{t(error === 403 ? 'ตรวจสอบบัญชี' : 'ลองใหม่')}</Text></Pressable></View>}
    {error === 403 ? null : !data ? error === null && <StudySkeleton label={t("กำลังโหลดคาบเรียน")} /> : sessions.length ? sessions.map((session, index) => {
      const course = data.courses.find(item => item.id === session.courseId);
      return <Reveal key={session.id} order={index}><Pressable onPress={onOpenCourses} style={[styles.lesson, fontScale > 1.6 && styles.lessonStacked]} accessibilityLabel={t(`ดูรายละเอียด ${course?.code ?? t('รายวิชา')}`)}>
        <View style={[styles.time, fontScale > 1.6 && styles.timeExpanded]}><Text style={styles.startTime}>{time(session.startsAt)}</Text><Text style={styles.muted}>{time(session.endsAt)}</Text></View>
        <View style={styles.details}><Text style={styles.code}>{course?.code}{t(course?.section ? ` · กลุ่ม ${course.section}` : '')}</Text><Text style={styles.courseName}>{course?.name}</Text><Text style={styles.muted}>{session.roomName || t('ยังไม่ระบุห้อง')} · {t(session.kind === 'exam' ? 'คาบสอบ' : 'คาบเรียน')}</Text></View>
      </Pressable></Reveal>;
    }) : <Reveal style={styles.empty}><Text style={styles.muted}>{t("วันนี้ไม่มีคาบเรียนหรือสอบ")}</Text></Reveal>}
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  empty: { backgroundColor: colors.subtle, alignItems: 'center', padding: 18, borderRadius: 12 },
  section: { gap: 14 },
  feedback: { gap: 4 },
  retry: { alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.selected },
  retryText: { fontSize: 14, fontWeight: '500', color: colors.action },
  lesson: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 12, borderTopWidth: 1, borderColor: colors.border },
  time: { minWidth: 68, alignSelf: 'flex-start', gap: 2, paddingVertical: 8, paddingHorizontal: 8, alignItems: 'center', backgroundColor: colors.selected, borderRadius: 12 },
  startTime: { color: colors.action, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  courseName: { fontSize: 16, fontWeight: '500' },
  lessonStacked: { flexDirection: 'column' },
  timeExpanded: { width: '100%', flexDirection: 'row', gap: 16 },
  details: { flex: 1, minWidth: 120, gap: 2 },
  code: { fontSize: 15, fontWeight: '600', color: colors.action },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
}));
