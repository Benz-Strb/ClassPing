import { SectionHeading } from '../ui/SectionHeading';
import { themed, useTheme } from '../ui/theme';
import { useEffect, useState } from "react";
import { AttendanceMeter } from '../ui/StudyFeedback';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Arrived, Reveal, useWaited } from "../ui/motion";
import { Bone, Skeleton, TextBone } from "../ui/Skeleton";
import { Pressable, Text } from '../ui/primitives';
import { ApiError, apiGet } from "../lib/api";
import { recall } from "../lib/memory";
import { formatRate } from "../lib/attendance";
import type { AttendanceCounts, StudentAttendanceSummary } from "../lib/types";
import { AttendanceCourseSection } from "./AttendanceCourseSection";
import { useT } from '../lib/preferences';

const STATUSES: {
  key: keyof Pick<
    AttendanceCounts,
    "present" | "late" | "absent" | "leave" | "pending"
  >;
  label: string;
}[] = [
  { key: "present", label: "มาเรียน" },
  { key: "late", label: "มาสาย" },
  { key: "absent", label: "ขาด" },
  { key: "leave", label: "ลา" },
  { key: "pending", label: "รอตรวจ" },
];

// ยังไม่มีตัวเลขให้ส่ง null ป้ายยังเป็นของจริง
function StatusCounts({ counts }: { counts: AttendanceCounts | null }) {
  const t = useT();
  const styles = useStyles();
  const { colors, workspace } = useTheme();
  const background = {
    present: colors.successBg, late: colors.warningBg, absent: colors.dangerBg,
    leave: colors.selected, pending: workspace.background,
  };
  const {fontScale} = useWindowDimensions();
  return (
    <View style={styles.statsRow}>
      {STATUSES.map((status) => (
        <View key={status.key} style={[styles.statItem, { backgroundColor: background[status.key] }, fontScale > 1.6 && styles.largeStatItem]}>
          {counts ? <Text style={[styles.statNumber, styles[status.key]]}>
            {counts[status.key]}
          </Text> : <TextBone like={styles.statNumber} width={22} />}
          <Text style={styles.statLabel}>{t(status.label)}</Text>
        </View>
      ))}
    </View>
  );
}

export function AttendanceSummarySection({
  mode = "summary",
  active = true,
  refreshTick = 0,
  onSettled,
  onOpenAccount,
}: {
  mode?: "summary" | "courses";
  // แท็บนี้เปิดอยู่ ปิดอยู่จะไม่โหลด
  active?: boolean;
  // เลขที่เพิ่มเมื่อต้องโหลดใหม่ (กลับเข้าแอป ดึงลงเพื่อรีเฟรช)
  refreshTick?: number;
  // โหลดจบแล้ว (สำเร็จหรือไม่)
  onSettled?: () => void;
  onOpenAccount?: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const [data, setData] = useState<StudentAttendanceSummary | null>(() => recall<StudentAttendanceSummary>("/me/reports/attendance") ?? null);
  const waited = useWaited(!data);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedCourse, setSelectedCourse] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    setForbidden(false);

    apiGet<StudentAttendanceSummary>("/me/reports/attendance")
      .then((summary) => current && setData(summary))
      .catch((cause: unknown) => {
        if (current) {
          setForbidden(cause instanceof ApiError && cause.status === 403);
          setError(cause instanceof ApiError && cause.status === 403 ? "บัญชีนี้ยังไม่มีสิทธิ์ดูสถิติการเข้าเรียน" : "ยังโหลดสถิติไม่ได้ กรุณาลองอีกครั้ง");
        }
      })
      .finally(() => current && onSettled?.());

    return () => {
      current = false;
    };
    // onSettled เปลี่ยนทุกรอบเรนเดอร์ ไม่ใส่ใน deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, active, refreshTick]);

  return (
    <View style={styles.section} accessibilityRole="summary">
      <SectionHeading icon={mode === "courses" ? "book" : "chart"}>{t(mode === "courses" ? "รายวิชาของฉัน" : "สถิติการเข้าเรียน")}</SectionHeading>

      {error && (
        <View style={[styles.messageCard, onOpenAccount && styles.homeMessage]}>
          <Text style={styles.muted}>{t(error)}</Text>
          {(!forbidden || onOpenAccount) && <Pressable
            accessibilityRole="button"
            style={styles.retryButton}
            onPress={forbidden ? onOpenAccount : () => setReloadKey((value) => value + 1)}
          >
            <Text style={styles.retryText}>{t(forbidden ? "ตรวจสอบบัญชี" : "ลองใหม่")}</Text>
          </Pressable>}
        </View>
      )}
      {forbidden ? null : !data ? !error && (
        <Skeleton label={t("กำลังโหลดสถิติการเข้าเรียน")} style={styles.overallCard}>
          <View style={styles.overallHeading}><Text style={styles.cardLabel}>{t("อัตราการเข้าเรียนรวม")}</Text><TextBone like={styles.rate} width={76} /></View>
          <Bone style={styles.meterBone} />
          <StatusCounts counts={null} />
          <Text style={styles.muted}>{t("รอตรวจยังไม่ใช่ผลยืนยันการเข้าเรียน")}</Text>
        </Skeleton>
      ) : data.courses.length === 0 ? (
        <View style={[styles.messageCard, onOpenAccount && styles.homeMessage]}>
          <Text style={styles.muted}>{t("ยังไม่มีรายวิชาที่ลงทะเบียน")}</Text>
        </View>
      ) : (
        <Arrived waited={waited}>
          {mode === "summary" && <Reveal order={1} style={styles.overallCard}>
            <View style={styles.overallHeading}><Text style={styles.cardLabel}>{t("อัตราการเข้าเรียนรวม")}</Text><Text style={styles.rate}>{t(formatRate(data.summary.counts, data.summary.attendanceRate))}</Text></View>
            <AttendanceMeter rate={data.summary.attendanceRate} confirmed={data.summary.counts.total - data.summary.counts.pending} />
            <StatusCounts counts={data.summary.counts} />
            <Text style={styles.muted}>
              {t("รอตรวจยังไม่ใช่ผลยืนยันการเข้าเรียน")}
            </Text>
          </Reveal>}

          {mode === "courses" && data.courses.map(({ course, counts }) => (
            <View key={course.id} style={styles.courseCard}>
              <Text style={styles.courseCode}>
                {course.code}
                {t(course.section ? ` · กลุ่ม ${course.section}` : "")}
              </Text>
              <Text style={styles.courseName}>{course.name}</Text>
              <StatusCounts counts={counts} />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: selectedCourse === course.id }}
                onPress={() =>
                  setSelectedCourse(
                    selectedCourse === course.id ? null : course.id,
                  )
                }
              >
                <Text style={styles.retryText}>
                  {t(selectedCourse === course.id
                    ? "ซ่อนรายละเอียด"
                    : "ดูรายละเอียดรายคาบ")}
                </Text>
              </Pressable>
              {selectedCourse === course.id && (
                <AttendanceCourseSection courseId={course.id} />
              )}
            </View>
          ))}
        </Arrived>
      )}
    </View>
  );
}

const useStyles = themed(({ colors, workspace }) => StyleSheet.create({
  section: { gap: 16 },
  messageCard: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    alignItems: "flex-start",
    gap: 4,
  },
  homeMessage: { borderWidth: 0, padding: 0, minHeight: 0 },
  overallCard: {
    gap: 8,
  },
  meterBone: { height: 8, borderRadius: 4 },
  courseCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 16,
    gap: 4,
  },
  cardLabel: { color: colors.muted, fontSize: 13 },
  overallHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rate: { color: colors.action, fontSize: 26, lineHeight: 36, fontWeight: "600", fontVariant: ["tabular-nums"] },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 8 },
  statItem: { flex: 1, minWidth: 44, alignItems: "center", gap: 4, paddingVertical: 12, backgroundColor: workspace.background, borderRadius: 12 },
  largeStatItem: { minWidth: 96 },
  statNumber: { fontSize: 20, lineHeight: 28, fontWeight: "600", fontVariant: ["tabular-nums"] },
  present: { color: colors.success },
  late: { color: colors.warning },
  absent: { color: colors.danger },
  leave: { color: colors.ink },
  pending: { color: colors.muted },
  statLabel: { color: colors.muted, fontSize: 12, lineHeight: 20 },
  courseCode: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  courseName: { color: colors.muted },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  error: { color: colors.danger, textAlign: "center" },
  retryButton: {
    borderWidth: 1,
    borderColor: colors.selected,
    backgroundColor: colors.selected,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  retryText: { minHeight: 48, textAlignVertical: "center", paddingVertical: 12, color: colors.action, fontWeight: "600" },
}));
