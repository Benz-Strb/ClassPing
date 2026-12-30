import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError, apiGet } from '../lib/api';
import { recall, watch } from '../lib/memory';
import { useT } from '../lib/preferences';
import type { StudentAttendanceSummary } from '../lib/types';
import { Arrived, Reveal, useWaited } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { AttendanceOverview, AttendanceOverviewSkeleton } from '../ui/StudyFeedback';
import { themed } from '../ui/theme';

const LABEL = 'อัตราการเข้าเรียนรวม';

export function AttendanceSummarySection({ active, refreshTick, quiet, onOpenAccount }: {
  // แท็บนี้เปิดอยู่ ปิดอยู่จะไม่โหลด
  active: boolean;
  // เลขที่เพิ่มเมื่อต้องโหลดใหม่ (กลับเข้าแอป ดึงลงเพื่อรีเฟรช)
  refreshTick: number;
  // หน้านี้บอกไปแล้วว่าโหลดไม่ได้ ไม่ต้องบอกซ้ำ
  quiet: boolean;
  onOpenAccount: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const [data, setData] = useState<StudentAttendanceSummary | null>(() => recall<StudentAttendanceSummary>('/me/reports/attendance') ?? null);
  const waited = useWaited(!data);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => watch('/me/reports/attendance', setData), []);
  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    setForbidden(false);
    apiGet<StudentAttendanceSummary>('/me/reports/attendance')
      .then(summary => { if (current) setData(summary); })
      .catch((cause: unknown) => {
        if (!current) return;
        const denied = cause instanceof ApiError && cause.status === 403;
        setForbidden(denied);
        setError(denied ? 'บัญชีนี้ยังไม่มีสิทธิ์ดูสถิติการเข้าเรียน' : 'ยังโหลดสถิติไม่ได้ กรุณาลองอีกครั้ง');
      });
    return () => { current = false; };
  }, [reload, active, refreshTick]);

  return <>
    {error && (forbidden || !quiet) && <View style={styles.message}>
      <Text accessibilityRole="alert" style={styles.muted}>{t(error)}</Text>
      <Pressable style={styles.retry} onPress={forbidden ? onOpenAccount : () => setReload(value => value + 1)}><Text style={styles.link}>{t(forbidden ? 'ตรวจสอบบัญชี' : 'ลองใหม่')}</Text></Pressable>
    </View>}
    {!data && !error && <AttendanceOverviewSkeleton label={LABEL} />}
    {/* ยังไม่มีวิชาก็ไม่มีอะไรให้สรุป รายการด้านล่างบอกอยู่แล้ว */}
    {data && !forbidden && data.courses.length > 0 && <Arrived waited={waited}><Reveal order={1}><AttendanceOverview label={LABEL} counts={data.summary.counts} rate={data.summary.attendanceRate} /></Reveal></Arrived>}
  </>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  message: { ...cardSurface, padding: 16, gap: 4, alignItems: 'flex-start' },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  retry: { justifyContent: 'center' },
  link: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
}));
