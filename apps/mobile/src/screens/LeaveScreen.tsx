import { SelectField } from '../ui/SelectField';
import { themed, useTheme } from '../ui/theme';
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, View } from 'react-native';
import { Page, Reveal } from "../ui/motion";
import { Pressable, ScrollView, Text, TextInput } from '../ui/primitives';
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ApiError, apiGet } from "../lib/api";
import { discardCached, prepareDocument } from "../lib/face";
import { expireResponses, recall } from "../lib/memory";
import { previewErrorMessage } from "../lib/errors";
import {
  coversSessions,
  formatLeaveSession,
  normalizeDocumentDates,
  LEAVE_STATUS_LABEL,
  OCR_STATUS_LABEL,
  submitLeave,
  previewLeave,
  EMPTY_DOCUMENT_DETAILS,
  DOCUMENT_FIELDS,
  type DocumentDetails,
} from "../lib/leave";
import type { LeaveRequest, LeaveSession } from "../lib/types";
import { useT } from '../lib/preferences';

const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024;

interface Props {
  onBack?: () => void;
  // แท็บนี้เปิดอยู่ และเลขที่เพิ่มทุกครั้งที่แอปกลับมาเปิด ใช้โหลดข้อมูลใหม่
  active?: boolean;
  focusTick?: number;
}

export function LeaveScreen({ onBack, active = true, focusTick = 0 }: Props) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [sessions, setSessions] = useState<LeaveSession[] | null>(() => recall<LeaveSession[]>("/leave-requests/sessions") ?? null);
  const [requests, setRequests] = useState<LeaveRequest[] | null>(() => recall<LeaveRequest[]>("/leave-requests/mine") ?? null);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const sessionId = sessionIds[0];
  const [reason, setReason] = useState("");
  const [documentDetails, setDocumentDetails] = useState<DocumentDetails>({ ...EMPTY_DOCUMENT_DETAILS });
  const [evidence, setEvidence] = useState<{ uri: string; fileName: string } | null>(
    null,
  );
  const evidenceUri = useRef<string | null>(null);
  // เหตุผลที่กรอกให้จากไฟล์ล่าสุด เปลี่ยนไฟล์แล้วต้องล้าง แต่ไม่ล้างที่นักศึกษาพิมพ์เอง
  const autoReason = useRef("");
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [reading, setReading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [wrongName, setWrongName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ข้อความโหลดไม่สำเร็จแยกจากข้อความตรวจฟอร์ม ล้างเมื่อโหลดสำเร็จ
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadId = useRef(0);
  async function load() {
    const id = ++loadId.current;
    const [nextSessions, nextRequests] = await Promise.all([
      apiGet<LeaveSession[]>("/leave-requests/sessions"),
      apiGet<LeaveRequest[]>("/leave-requests/mine"),
    ]);
    // มีการโหลดรอบใหม่กว่าแล้ว รอบนี้เก่าไป
    if (id !== loadId.current) return nextRequests;
    setSessions(nextSessions);
    setRequests(nextRequests);
    const eligibleIds = new Set(nextSessions.map(session => session.id));
    const activeRequests = new Set(nextRequests.filter(request => request.status !== "rejected")
      .map(request => request.sessionId));
    setSessionIds(current => current.filter(id => eligibleIds.has(id) && !activeRequests.has(id)));
    setLoadError(null);
    return nextRequests;
  }

  useEffect(() => {
    if (!active) return;
    load().catch((e: unknown) =>
      setLoadError(e instanceof Error ? e.message : "โหลดระบบลาไม่สำเร็จ"),
    );
  }, [active, focusTick]);

  useEffect(() => () => discardCached(evidenceUri.current), []);

  const availableSessions = useMemo(() => {
    // คำขอที่ถูกปฏิเสธยื่นคาบเดิมใหม่ได้
    const requested = new Set(
      requests
        ?.filter((request) => request.status !== "rejected")
        .map((request) => request.sessionId) ?? [],
    );
    return sessions?.filter((session) => !requested.has(session.id)) ?? [];
  }, [requests, sessions]);

  const courses = useMemo(() => Array.from(new Map(availableSessions.map(session => [session.courseId, {
    value: session.courseId,
    label: `${session.courseCode} · ${session.courseName}${session.section ? ` · กลุ่ม ${session.section}` : ''}`,
  }])).values()), [availableSessions]);
  const courseSessions = availableSessions.filter(session =>
    session.courseId === courseId && !sessionIds.includes(session.id),
  );
  const selectedSessions = availableSessions.filter(session => sessionIds.includes(session.id));

  async function autoReadEvidence(targetSessionId: string, uri: string) {
    setReading(true);
    setOcrError(null);
    try {
      const draft = await previewLeave(targetSessionId, uri);
      setOcrText(draft.text);
      setWarnings(draft.warnings ?? []);
      setWrongName(draft.nameCheck === "mismatch");
      setReason(current => current.trim() ? current : draft.reason);
      autoReason.current = draft.reason;
      setDocumentDetails(current => Object.fromEntries(
        DOCUMENT_FIELDS.map(([key]) => [key, current[key] || draft.documentDetails[key] || '']),
      ) as unknown as DocumentDetails);
    } catch (e) {
      setOcrError(previewErrorMessage(e));
    } finally {
      setReading(false);
    }
  }

  async function pickEvidence(source: "camera" | "photos" | "files") {
    if (busy || reading) return;
    setBusy(true);
    setOcrError(null);
    let candidateUri: string | null = null;
    try {
      let fileName: string;
      if (source === "files") {
        const result = await DocumentPicker.getDocumentAsync({
          type: ["application/pdf", "image/jpeg", "image/png"],
          copyToCacheDirectory: true,
          multiple: false,
        });
        if (result.canceled) return;
        const asset = result.assets[0];
        candidateUri = asset.uri;
        fileName = asset.name;
        if (!/\.(pdf|jpe?g|png)$/i.test(fileName)) {
          setOcrError("กรุณาเลือกไฟล์ PDF, JPG หรือ PNG");
          return;
        }
      } else {
        if (source === "camera") {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            setOcrError("กรุณาอนุญาตกล้องในการตั้งค่า หรือเลือกหลักฐานจากคลังภาพหรือไฟล์");
            return;
          }
        }
        // คุณภาพเต็ม เพราะรูปที่ถูกบีบอัดทำให้ OCR อ่านวันที่เพี้ยน
        const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
        const result = source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
        if (result.canceled) return;
        const asset = result.assets[0];
        try {
          candidateUri = await prepareDocument(asset);
        } finally {
          discardCached(asset.uri);
        }
        fileName = `${(asset.fileName || "หลักฐานการลา").replace(/\.[^.]+$/, "")}.jpg`;
      }
      if (new File(candidateUri).size > MAX_EVIDENCE_BYTES) {
        setOcrError("ไฟล์หลักฐานต้องมีขนาดไม่เกิน 25 MB");
        return;
      }
      discardCached(evidence?.uri ?? null);
      const uri = candidateUri;
      evidenceUri.current = uri;
      setEvidence({ uri, fileName });
      setWarnings([]);
      setWrongName(false);
      const previousReason = autoReason.current;
      autoReason.current = "";
      setReason(current => current === previousReason ? "" : current);
      setDocumentDetails({ ...EMPTY_DOCUMENT_DETAILS });
      candidateUri = null;
      setOcrText(null);
      setOcrError(null);
      if (sessionId) await autoReadEvidence(sessionId, uri);
    } catch {
      setOcrError("เปิดหลักฐานไม่ได้ กรุณาลองใหม่หรือเลือกวิธีแนบไฟล์อื่น");
    } finally {
      discardCached(candidateUri);
      setBusy(false);
    }
  }

  async function readEvidence() {
    if (busy || reading) return;
    if (!sessionId || !evidence) {
      setOcrError("กรุณาเลือกคาบและหลักฐานก่อนอ่านร่าง");
      return;
    }
    setBusy(true);
    setOcrError(null);
    try {
      await autoReadEvidence(sessionId, evidence.uri);
    } finally {
      setBusy(false);
    }
  }

  function clearForm(uri: string) {
    discardCached(uri);
    evidenceUri.current = null;
    autoReason.current = "";
    setEvidence(null);
    setWarnings([]);
    setWrongName(false);
    setOcrText(null);
    setReason("");
    setDocumentDetails({ ...EMPTY_DOCUMENT_DETAILS });
    setSessionIds([]);
    setCourseId(null);
    setOcrError(null);
    setSent(true);
  }

  async function submit() {
    if (busy || reading || wrongName) return;
    if (!sessionId) {
      setError("กรุณาเลือกคาบที่ต้องการลา");
      return;
    }
    if (!reason.trim()) {
      setError("กรุณาระบุเหตุผลการลา");
      return;
    }
    if (!evidence) {
      setError("กรุณาเลือกหลักฐานการลา");
      return;
    }
    const details = normalizeDocumentDates(documentDetails);
    if (!details.ok) {
      setError(details.message);
      return;
    }
    setBusy(true);
    setSubmitting(true);
    setError(null);
    setSent(false);
    try {
      await submitLeave(sessionIds, reason.trim(), evidence.uri, details.value);
      clearForm(evidence.uri);
      // ส่งสำเร็จแล้ว โหลดรายการใหม่ไม่ได้ไม่ใช่การส่งล้มเหลว
      await load().catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "โหลดระบบลาไม่สำเร็จ"));
    } catch (e) {
      // เน็ตหลุดระหว่างรอคำตอบ หรือมีคำขอเดิมอยู่แล้ว ดูจากรายการจริงว่าส่งถึงหรือยัง
      const lost = e instanceof ApiError && e.code === "NETWORK";
      const latest = lost || (e instanceof ApiError && e.status === 409) ? await load().catch(() => null) : null;
      if (lost && latest && coversSessions(latest, sessionIds)) clearForm(evidence.uri);
      else setError(e instanceof Error ? e.message : "ส่งคำขอลาไม่สำเร็จ");
    } finally {
      setSubmitting(false);
      setBusy(false);
    }
  }

  if (sessions === null || requests === null) {
    return (
      <View style={styles.center}>
        {loadError ? <>
          <Text accessibilityRole="alert" style={styles.error}>{t(loadError)}</Text>
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => {
            setLoadError(null);
            void load().catch((cause: unknown) => setLoadError(cause instanceof Error ? cause.message : "โหลดระบบลาไม่สำเร็จ"));
          }}><Text>{t("ลองใหม่")}</Text></Pressable>
        </> : <ActivityIndicator color={colors.action} />}
        {onBack && <Pressable style={styles.secondary} onPress={onBack}>
          <Text>{t("กลับหน้าบัญชี")}</Text>
        </Pressable>}
      </View>
    );
  }

  return (
    <Page from={0}><ScrollView
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.action}
          onRefresh={() => {
            setRefreshing(true);
            expireResponses();
            load()
              .catch((e: unknown) =>
                setLoadError(e instanceof Error ? e.message : "โหลดระบบลาไม่สำเร็จ"),
              )
              .finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>{t("ยื่นคำขอลา")}</Text>
          <Text style={styles.help}>{t("เลือกคาบได้หลายวันและแนบหลักฐานครั้งเดียว")}</Text>
        </View>
        {onBack && <Pressable style={styles.secondary} onPress={onBack}>
          <Text>{t("กลับ")}</Text>
        </Pressable>}
      </View>
      {loadError && <Text style={styles.error}>{t(loadError)}</Text>}

      <View style={styles.card}>
        {availableSessions.length === 0 ? <Text style={styles.help}>{t("ไม่มีคาบที่ยื่นลาได้")}</Text> : <>
          <SelectField label={t("รายวิชา")} placeholder={t("เลือกรายวิชาที่ต้องการลา")} value={courseId}
            options={courses} disabled={busy}
            onChange={setCourseId} />
          <SelectField key={courseId ?? 'no-course'} label={t("เพิ่มคาบที่ต้องการลา")} placeholder={t(courseId ? 'เลือกวันและคาบเรียน' : 'เลือกรายวิชาก่อน')}
            value={null} options={courseSessions.map(session => ({ value: session.id,
              label: `${session.kind === 'exam' ? t('สอบ · ') : ''}${t(formatLeaveSession(session).split('\n').slice(1).join('\n'))}${session.title ? ` · ${session.title}` : ''}`,
            }))} onChange={(value) => {
              if (!value || sessionIds.length >= 30 || sessionIds.includes(value)) return;
              setSent(false);
              setSessionIds(current => [...current, value]);
              if (!sessionId && evidence && (ocrText === null || !reason.trim()) && !reading) {
                setBusy(true);
                void autoReadEvidence(value, evidence.uri).finally(() => setBusy(false));
              }
            }} disabled={busy || !courseId || !courseSessions.length || sessionIds.length >= 30} />
        </>}

        {selectedSessions.map(session => (
          <Reveal key={session.id}><Pressable
            style={styles.secondary}
            disabled={busy || reading}
            accessibilityRole="button"
            accessibilityLabel={t(`นำคาบออก ${formatLeaveSession(session)}`)}
            onPress={() => setSessionIds(current => current.filter(id => id !== session.id))}
          >
            <Text>{t(`${formatLeaveSession(session)} · นำออก`)}</Text>
          </Pressable></Reveal>
        ))}

        <SelectField
          label={t("แนบหลักฐานการลา")}
          placeholder={t("เลือกวิธีแนบหลักฐาน")}
          value={null}
          options={[
            { value: "camera", label: t("ถ่ายรูป") },
            { value: "photos", label: t("เลือกจากคลังภาพ") },
            { value: "files", label: t("เลือกไฟล์ PDF / รูปภาพ") },
          ]}
          onChange={(source) => {
            if (source === "camera" || source === "photos" || source === "files") {
              void pickEvidence(source);
            }
          }}
          disabled={busy || reading}
        />
        {evidence && <Reveal key={evidence.uri}><Text accessibilityLiveRegion="polite">{t(`ไฟล์ที่เลือก: ${evidence.fileName}`)}</Text></Reveal>}
        <Text style={styles.help}>{t("รองรับ PDF, JPG และ PNG ขนาดไม่เกิน 25 MB · แนบได้ครั้งละ 1 ไฟล์")}</Text>
        {reading ? (
          <View style={styles.readingStatus}>
            <ActivityIndicator color={colors.action} />
            <Text style={styles.readingText}>{t("กำลังอ่านข้อความจากหลักฐานอัตโนมัติ...")}</Text>
          </View>
        ) : (
          <Pressable
            style={styles.secondary}
            onPress={readEvidence}
            disabled={busy || !sessionId || !evidence}
          >
            <Text>{t(ocrText !== null ? "อ่านหลักฐานช่วยกรอกเหตุผลอีกครั้ง" : "อ่านหลักฐานช่วยกรอกเหตุผล")}</Text>
          </Pressable>
        )}
        {ocrError && <Text accessibilityRole="alert" style={styles.error}>{t(ocrError)}</Text>}
        {!reading && warnings.map((warning) => <Text key={warning} accessibilityRole="alert" style={styles.error}>{t(warning)}</Text>)}
        {ocrText !== null && (
          <View accessibilityLiveRegion="polite">
            <Text style={styles.help}>
              {t(ocrText ? "ระบบแยกข้อมูลที่อ่านพบลงฟอร์มร่างแล้ว ตรวจสอบและแก้ไขก่อนส่ง" : "ไม่พบข้อความ กรุณากรอกข้อมูลเอง")}
            </Text>
          </View>
        )}
        <Text style={styles.help}>
          {t("OCR เป็นข้อมูลร่าง ไม่รับรองความแท้ของหลักฐาน การอ่านร่างยังไม่ส่งคำขอลา")}
        </Text>


        <Text style={styles.heading}>{t("ระบุเหตุผล")}</Text>
        <TextInput
          accessibilityLabel={t("เหตุผลการลา")}
          multiline
          maxLength={1000}
          value={reason}
          onChangeText={setReason}
          editable={!busy}
          placeholder={t("เช่น มีไข้สูง แพทย์ให้พักรักษาตัว")}
          style={styles.input}
        />

        <Text style={styles.heading}>{t("ข้อมูลร่างจากหลักฐาน")}</Text>
        <Text style={styles.help}>{t("ตรวจแก้ก่อนส่ง ช่องที่อ่านไม่พบเว้นว่างได้ วันที่เหล่านี้ไม่เปลี่ยนคาบเรียนที่เลือก")}</Text>
        {DOCUMENT_FIELDS.map(([key, label]) => (
          <View key={key}>
            <Text>{t(label)}</Text>
            <TextInput accessibilityLabel={t(label)} value={documentDetails[key]}
              maxLength={key === 'facility' ? 200 : 10} editable={!busy && !reading}
              placeholder={t(key === 'facility' ? 'ชื่อสถานพยาบาล (ถ้ามี)' : 'ปปปป-ดด-วว เช่น 2569-11-08')}
              onChangeText={value => setDocumentDetails(current => ({ ...current, [key]: value }))}
              style={styles.input} />
          </View>
        ))}

        {error && <Reveal key={error}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text></Reveal>}
        {wrongName && !reading && <Text style={styles.help}>{t("ส่งไม่ได้ เพราะชื่อในหลักฐานไม่ตรงกับบัญชี กรุณาแนบไฟล์ใหม่")}</Text>}
        {sent && !error && <Reveal><Text accessibilityLiveRegion="polite" style={styles.sent}>{t("ส่งคำขอลาแล้ว")}</Text></Reveal>}
        <Pressable
          style={[styles.primary, (busy || reading || wrongName) && styles.disabled]}
          onPress={submit}
          disabled={busy || reading || wrongName || availableSessions.length === 0}
        >
          {submitting ? (
            <ActivityIndicator color={colors.ink} />
          ) : (
            <Text style={styles.primaryText}>{t("ส่งคำขอลา")}</Text>
          )}
        </Pressable>
      </View>

      <Text style={styles.heading}>{t("คำขอลาของฉัน")}</Text>
      {requests.length === 0 ? (
        <Text style={styles.help}>{t("ยังไม่มีคำขอลา")}</Text>
      ) : (
        requests.map((request, index) => (
          <Reveal key={request.id} order={index} style={styles.card}>
            <View style={styles.requestHeader}>
              <Text style={styles.requestTitle}>
                {request.session.courseCode}
              </Text>
              <Text style={[styles.status, styles[request.status]]}>
                {t(LEAVE_STATUS_LABEL[request.status])}
              </Text>
            </View>
            <Text>{t(formatLeaveSession(request.session))}</Text>
            <Text>{t(`เหตุผล: ${request.reason}`)}</Text>
            {DOCUMENT_FIELDS.map(([key, label]) => request.documentDetails?.[key] ? (
              <Text key={key}>{t(label)}: {request.documentDetails[key]}</Text>
            ) : null)}
            <Text style={styles.help}>
              OCR: {t(OCR_STATUS_LABEL[request.ocrStatus])}
            </Text>
            {request.reviewNote && (
              <Text>{t(`หมายเหตุจากอาจารย์: ${request.reviewNote}`)}</Text>
            )}
          </Reveal>
        ))
      )}
    </ScrollView></Page>
  );
}

const useStyles = themed(({ workspace, typography, colors, cardSurface }) => StyleSheet.create({
  container: { flexGrow: 1, width: "100%", maxWidth: 800, alignSelf: "center", padding: 24, gap: 16, backgroundColor: workspace.background },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: { flexShrink: 1 },
  title: { ...typography.pageTitle },
  heading: { fontSize: 17, fontWeight: "500", marginTop: 12, color: colors.identity },
  help: { color: colors.muted, lineHeight: 20 },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerBg,
    padding: 12,
    borderRadius: 12,
  },
  sent: { color: colors.success, backgroundColor: colors.successBg, padding: 12, borderRadius: 12 },
  card: {
    ...cardSurface,
    padding: 16,
    gap: 14,
  },
  input: {
    color: colors.ink, backgroundColor: colors.surface,
    minHeight: 90,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: 12,
    padding: 12,
    textAlignVertical: "top",
  },
  primary: {
    minHeight: 48, justifyContent: "center",
    backgroundColor: colors.fill,
    borderRadius: 12,
    padding: 14,
    alignItems: "center",
  },
  primaryText: { color: colors.onAction, fontSize: 16, fontWeight: "500" },
  secondary: {
    minHeight: 48, justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
  },
  disabled: { opacity: 0.5 },
  requestHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  requestTitle: { fontSize: 16, fontWeight: "600" },
  approved: { color: colors.success, backgroundColor: colors.successBg },
  pending: { color: colors.warning, backgroundColor: colors.warningBg },
  rejected: { color: colors.danger, backgroundColor: colors.dangerBg },
  status: {
    fontSize: 14,
    fontWeight: "500",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  readingStatus: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
  },
  readingText: {
    color: colors.action,
    fontWeight: "500",
  },
}));
