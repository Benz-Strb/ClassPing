import { SelectField } from '../ui/SelectField';
import { themed, useTheme } from '../ui/theme';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, View } from 'react-native';
import { AppIcon, type AppIconName } from '../ui/AppIcon';
import { Band } from '../ui/Band';
import { Fold } from '../ui/Fold';
import { StackedPage } from '../ui/StackedPage';
import { Arrived, Reveal, Scene, useDirection, useWaited } from "../ui/motion";
import { Pressable, ScrollView, Text, TextInput } from '../ui/primitives';
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ApiError, apiGet } from "../lib/api";
import { discardCached, prepareDocument } from "../lib/face";
import { expireResponses, recall } from "../lib/memory";
import { errorMessage, previewErrorMessage } from "../lib/errors";
import {
  coversSessions,
  formatLeaveSession,
  normalizeDocumentDates,
  outsideLeave,
  submitLeave,
  previewLeave,
  EMPTY_DOCUMENT_DETAILS,
  fillDetails,
  sessionDay,
  sessionHours,
  type DocumentDetails,
} from "../lib/leave";
import type { LeaveRequest, LeaveSession } from "../lib/types";
import { useT } from '../lib/preferences';
import { roomLabel } from '../lib/timetable-grid';
import { LeaveDocumentFields } from './LeaveDocumentFields';
import { LeaveRequests, LeaveRequestsSkeleton } from './LeaveRequests';

const MAX_EVIDENCE_BYTES = 25 * 1024 * 1024;
const MAX_SESSIONS = 30;
// เกินนี้บอกเป็นจำนวนคาบแทน
const MAX_DAYS = 3;
const SOURCES = [
  ["camera", "camera", "ถ่ายรูป"],
  ["photos", "image", "คลังภาพ"],
  ["files", "file", "ไฟล์"],
] as const satisfies readonly (readonly [string, AppIconName, string])[];

interface Props {
  // แท็บนี้เปิดอยู่ และเลขที่เพิ่มทุกครั้งที่แอปกลับมาเปิด ใช้โหลดข้อมูลใหม่
  active: boolean;
  focusTick: number;
  // เปิดฟอร์มอยู่ กลับออกไปแล้วที่กรอกไว้ยังอยู่
  writing: boolean;
  onWrite: () => void;
  onBack: () => void;
  // ส่งคำขอแล้ว ปิดฟอร์มแม้จะอยู่แท็บอื่น
  onClose: () => void;
}

export function LeaveScreen({ active, focusTick, writing, onWrite, onBack, onClose }: Props) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [sessions, setSessions] = useState<LeaveSession[] | null>(() => recall<LeaveSession[]>("/leave-requests/sessions") ?? null);
  const [requests, setRequests] = useState<LeaveRequest[] | null>(() => recall<LeaveRequest[]>("/leave-requests/mine") ?? null);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  // คาบที่เพิ่งเอาออก ยังพับไม่เสร็จ
  const [leaving, setLeaving] = useState<LeaveSession[]>([]);
  const sessionId = sessionIds[0];
  const [reason, setReason] = useState("");
  const [documentDetails, setDocumentDetails] = useState<DocumentDetails>({ ...EMPTY_DOCUMENT_DETAILS });
  const [evidence, setEvidence] = useState<{ uri: string; fileName: string } | null>(
    null,
  );
  // แนบไฟล์แล้วซ่อนวิธีแนบไว้ กดเปลี่ยนไฟล์ค่อยขึ้น
  const [changing, setChanging] = useState(false);
  const evidenceUri = useRef<string | null>(null);
  // เปลี่ยนทุกครั้งที่ล้างฟอร์ม ผลอ่านไฟล์ที่มาช้าจะได้ไม่ลงฟอร์มใหม่
  const round = useRef(0);
  // เหตุผลที่กรอกให้จากไฟล์ล่าสุด เปลี่ยนไฟล์แล้วต้องล้าง แต่ไม่ล้างที่นักศึกษาพิมพ์เอง
  const autoReason = useRef("");
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const from = useDirection(writing ? 1 : 0);
  const drafted = sessionIds.length > 0 || !!evidence || !!reason.trim();
  const [reading, setReading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [reasonFound, setReasonFound] = useState(false);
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

  async function refresh() {
    const loading = load();
    const id = loadId.current;
    try {
      await loading;
    } catch (e) {
      // รอบเก่าล้มทีหลัง ข้อมูลใหม่ขึ้นแล้วไม่ต้องบอก
      if (id === loadId.current) setLoadError(errorMessage(e, "โหลดระบบลาไม่สำเร็จ"));
    }
  }

  useEffect(() => {
    if (!active) return;
    void refresh();
  }, [active, focusTick]);

  useEffect(() => () => discardCached(evidenceUri.current), []);

  const availableSessions = useMemo(() => {
    // คำขอที่ถูกปฏิเสธยื่นคาบเดิมใหม่ได้
    const requested = new Set(
      requests
        ?.filter((request) => request.status !== "rejected")
        .map((request) => request.sessionId) ?? [],
    );
    return (sessions?.filter((session) => !requested.has(session.id)) ?? []).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }, [requests, sessions]);

  const courses = useMemo(() => Array.from(new Map(availableSessions.map(session => [session.courseId, {
    value: session.courseId,
    label: `${session.courseCode} · ${session.courseName}${session.section ? ` · กลุ่ม ${session.section}` : ''}`,
  }])).values()), [availableSessions]);
  const courseSessions = availableSessions.filter(session =>
    session.courseId === courseId && !sessionIds.includes(session.id),
  );
  const selectedSessions = availableSessions.filter(session => sessionIds.includes(session.id));
  const outside = outsideLeave(documentDetails, selectedSessions).map(sessionDay);
  const shownSessions = [...selectedSessions, ...leaving.filter(({ id }) => !sessionIds.includes(id))].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  async function autoReadEvidence(targetSessionId: string, uri: string) {
    const current = round.current;
    setReading(true);
    setOcrError(null);
    try {
      const draft = await previewLeave(targetSessionId, uri);
      if (current !== round.current) return;
      setOcrText(draft.text);
      setReasonFound(!!draft.reason);
      setWarnings(draft.warnings ?? []);
      setWrongName(draft.nameCheck === "mismatch");
      setReason(current => current.trim() ? current : draft.reason);
      autoReason.current = draft.reason;
      setDocumentDetails(current => fillDetails(current, draft.documentDetails));
    } catch (e) {
      if (current === round.current) setOcrError(previewErrorMessage(e));
    } finally {
      if (current === round.current) setReading(false);
    }
  }

  async function pickEvidence(source: "camera" | "photos" | "files") {
    if (busy || reading) return;
    setBusy(true);
    setOcrError(null);
    const current = round.current;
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
        fileName = `${(asset.fileName || t("หลักฐานการลา")).replace(/\.[^.]+$/, "")}.jpg`;
      }
      // ออกจากฟอร์มไประหว่างเตรียมไฟล์ ไม่ต้องแนบแล้ว
      if (current !== round.current) return;
      if (new File(candidateUri).size > MAX_EVIDENCE_BYTES) {
        setOcrError("ไฟล์หลักฐานต้องมีขนาดไม่เกิน 25 MB");
        return;
      }
      discardCached(evidence?.uri ?? null);
      const uri = candidateUri;
      evidenceUri.current = uri;
      setEvidence({ uri, fileName });
      setChanging(false);
      setError(null);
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
      if (current === round.current) setOcrError("เปิดหลักฐานไม่ได้ กรุณาลองใหม่หรือเลือกวิธีแนบไฟล์อื่น");
    } finally {
      discardCached(candidateUri);
      if (current === round.current) setBusy(false);
    }
  }

  async function readEvidence() {
    if (busy || reading) return;
    if (!sessionId || !evidence) return;
    const current = round.current;
    setBusy(true);
    setOcrError(null);
    try {
      await autoReadEvidence(sessionId, evidence.uri);
    } finally {
      if (current === round.current) setBusy(false);
    }
  }

  function resetForm() {
    round.current += 1;
    discardCached(evidenceUri.current);
    evidenceUri.current = null;
    autoReason.current = "";
    setEvidence(null);
    setChanging(false);
    setWarnings([]);
    setWrongName(false);
    setOcrText(null);
    setReason("");
    setDocumentDetails({ ...EMPTY_DOCUMENT_DETAILS });
    setSessionIds([]);
    setLeaving([]);
    setCourseId(null);
    setOcrError(null);
    setError(null);
    setReading(false);
    setBusy(false);
  }

  // ออกจากฟอร์มแล้วล้างทิ้ง ยกเว้นออกตอนกำลังส่ง ส่งไม่ผ่านจะได้ไม่ต้องกรอกใหม่
  useLayoutEffect(() => {
    if (!writing && !submitting) resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writing]);

  function clearForm() {
    resetForm();
    setSent(true);
    onClose();
  }

  async function submit() {
    if (busy || reading || wrongName) return;
    if (!sessionId) {
      setError("กรุณาเลือกคาบที่ต้องการลา");
      return;
    }
    if (!evidence) {
      setError("กรุณาเลือกหลักฐานการลา");
      return;
    }
    if (!reason.trim()) {
      setError("กรุณาระบุเหตุผลการลา");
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
      clearForm();
      // ส่งสำเร็จแล้ว โหลดรายการใหม่ไม่ได้ไม่ใช่การส่งล้มเหลว
      await refresh();
    } catch (e) {
      // เน็ตหลุดระหว่างรอคำตอบ หรือมีคำขอเดิมอยู่แล้ว ดูจากรายการจริงว่าส่งถึงหรือยัง
      const lost = e instanceof ApiError && e.code === "NETWORK";
      const latest = lost || (e instanceof ApiError && e.status === 409) ? await load().catch(() => null) : null;
      if (lost && latest && coversSessions(latest, sessionIds)) clearForm();
      else setError(errorMessage(e, "ส่งคำขอลาไม่สำเร็จ"));
    } finally {
      setSubmitting(false);
      setBusy(false);
    }
  }

  const waited = useWaited(sessions === null || requests === null);
  if (sessions === null || requests === null) {
    return (
      <View style={styles.root}><ScrollView contentContainerStyle={styles.container}>
        <Band><Text accessibilityRole="header" style={styles.title}>{t("การลา")}</Text></Band>
        {loadError ? <>
          <Text accessibilityRole="alert" style={styles.error}>{t(loadError)}</Text>
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => {
            setLoadError(null);
            void refresh();
          }}><Text>{t("ลองใหม่")}</Text></Pressable>
        </> : <>
          <View accessible accessibilityRole="button" accessibilityState={{ disabled: true }} style={[styles.primary, styles.disabled]}><Text style={styles.primaryText}>{t("ยื่นคำขอลา")}</Text></View>
          <LeaveRequestsSkeleton />
        </>}
      </ScrollView></View>
    );
  }

  const describeSession = (session: LeaveSession, withCourse = true) => [
    withCourse && session.courseCode,
    session.kind === "exam" && t("สอบ"),
    t(sessionDay(session)),
    sessionHours(session),
    session.roomName && t(roomLabel(session.roomName)),
    session.title,
  ].filter(Boolean).join(" · ");

  const canRequest = availableSessions.length > 0;
  return (
    <View style={styles.root}><Scene shown={!writing} from={from} layer="under"><ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.action}
          onRefresh={() => {
            setRefreshing(true);
            expireResponses();
            void refresh().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <Band><Text accessibilityRole="header" style={styles.title}>{t("การลา")}</Text></Band>
      {loadError && <Text style={styles.error}>{t(loadError)}</Text>}
      {sent && <Reveal><Text accessibilityLiveRegion="polite" style={styles.sent}>{t("ส่งคำขอลาแล้ว")}</Text></Reveal>}
      <Pressable style={styles.primary} disabled={!canRequest} onPress={() => { setSent(false); onWrite(); }}>
        <Text style={styles.primaryText}>{t(drafted && !writing ? "กรอกคำขอลาต่อ" : "ยื่นคำขอลา")}</Text>
      </Pressable>
      {!canRequest && <Text style={styles.help}>{t("ไม่มีคาบที่ยื่นลาได้")}</Text>}

      <Arrived waited={waited}><LeaveRequests requests={requests} /></Arrived>
    </ScrollView></Scene>
    {writing && <Scene shown from={from} layer="over"><StackedPage title={t("ยื่นคำขอลา")} onBack={onBack}><ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Band><Text style={styles.onBand}>{t("เลือกคาบได้หลายวันและแนบหลักฐานครั้งเดียว")}</Text></Band>
      {loadError && <Text style={styles.error}>{t(loadError)}</Text>}

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>{t("คาบที่ต้องการลา")}</Text>
        <Fold appear open={selectedSessions.length > 0} gap={14} style={styles.chosen}>{shownSessions.map(session => (
          <Fold key={session.id} appear open={sessionIds.includes(session.id)} gap={8} onClosed={() => setLeaving(current => current.filter(({ id }) => id !== session.id))} style={styles.session}>
            <View style={styles.sessionText}>
              <Text style={styles.sessionName}>{session.courseName}</Text>
              <Text style={styles.sessionWhen}>{describeSession(session)}</Text>
            </View>
            <Pressable
              bare
              style={styles.remove}
              disabled={busy || reading}
              accessibilityLabel={t(`นำคาบออก ${formatLeaveSession(session)}`)}
              onPress={() => {
                setLeaving(current => [...current.filter(({ id }) => id !== session.id), session]);
                setSessionIds(current => current.filter(id => id !== session.id));
              }}
            ><AppIcon name="close" size={18} color={colors.muted} /></Pressable>
          </Fold>
        ))}</Fold>
        {availableSessions.length === 0 ? <Text style={styles.help}>{t("ไม่มีคาบที่ยื่นลาได้")}</Text> : <>
          <SelectField label={t("รายวิชา")} placeholder={t("เลือกรายวิชาที่ต้องการลา")} value={courseId}
            options={courses} disabled={busy}
            onChange={setCourseId} />
          {courseId && <Reveal key={courseId}><SelectField label={t(selectedSessions.length ? "เพิ่มคาบอื่น" : "วันและคาบเรียน")}
            placeholder={t(sessionIds.length >= MAX_SESSIONS ? `เลือกได้สูงสุด ${MAX_SESSIONS} คาบ` : courseSessions.length ? "เลือกวันและคาบเรียน" : "เลือกครบทุกคาบของวิชานี้แล้ว")}
            value={null} options={courseSessions.map(session => ({ value: session.id, label: describeSession(session, false) }))}
            onChange={(value) => {
              if (sessionIds.length >= MAX_SESSIONS || sessionIds.includes(value)) return;
              setSent(false);
              setError(null);
              setSessionIds(current => [...current, value]);
              if (!sessionId && evidence && (ocrText === null || !reason.trim()) && !reading) {
                setBusy(true);
                const current = round.current;
                void autoReadEvidence(value, evidence.uri).finally(() => { if (current === round.current) setBusy(false); });
              }
            }} disabled={busy || !courseSessions.length || sessionIds.length >= MAX_SESSIONS} /></Reveal>}
        </>}
      </View>

      <View style={styles.card}>
        <View>
          <Text accessibilityRole="header" style={styles.heading}>{t("หลักฐานการลา")}</Text>
          <Text style={styles.help}>{t("PDF, JPG หรือ PNG ไม่เกิน 25 MB")}</Text>
        </View>
        {evidence && <Reveal key={evidence.uri} style={styles.file}>
          <AppIcon name={/\.pdf$/i.test(evidence.fileName) ? "file" : "image"} size={22} />
          <Text accessibilityLiveRegion="polite" numberOfLines={2} style={styles.fileName}>{evidence.fileName}</Text>
          <Pressable bare style={styles.change} disabled={busy || reading} onPress={() => setChanging(!changing)}>
            <Text style={styles.changeText}>{t(changing ? "ยกเลิก" : "เปลี่ยน")}</Text>
          </Pressable>
        </Reveal>}
        <Fold open={!evidence || changing} gap={14} style={styles.sources}>{SOURCES.map(([source, icon, label]) => (
          <Pressable key={source} style={styles.source} disabled={busy || reading} onPress={() => void pickEvidence(source)}>
            <AppIcon name={icon} size={24} color={busy || reading ? colors.muted : colors.action} />
            <Text style={styles.sourceText}>{t(label)}</Text>
          </Pressable>
        ))}</Fold>
        {reading && <View accessibilityLiveRegion="polite" style={styles.readingStatus}>
          <ActivityIndicator color={colors.action} />
          <Text style={styles.readingText}>{t("กำลังอ่านหลักฐาน…")}</Text>
        </View>}
        {ocrError && <Text accessibilityRole="alert" style={styles.error}>{t(ocrError)}</Text>}
        {!reading && warnings.map((warning) => <Text key={warning} accessibilityRole="alert" style={styles.error}>{t(warning)}</Text>)}
        {evidence && !reading && !wrongName && <>
          {!sessionId ? <Text style={styles.help}>{t("เลือกคาบที่ต้องการลาก่อน แล้วระบบจะช่วยกรอกข้อมูลจากหลักฐานให้")}</Text>
            : ocrText !== null && <Text accessibilityLiveRegion="polite" style={styles.help}>{t(
              !ocrText ? "อ่านข้อความไม่ออก ถ่ายใหม่ให้ชัด หรือกรอกข้อมูลเอง"
                : reasonFound ? "กรอกข้อมูลจากหลักฐานให้แล้ว ตรวจอีกครั้งก่อนส่ง"
                  : "ไม่พบเหตุผลการลาในหลักฐาน กรุณากรอกเอง",
            )}</Text>}
          {sessionId && !ocrText && <Pressable bare style={styles.again} disabled={busy} onPress={readEvidence}><Text style={styles.changeText}>{t("อ่านหลักฐานอีกครั้ง")}</Text></Pressable>}
        </>}
      </View>

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>{t("เหตุผลการลา")}</Text>
        <TextInput
          accessibilityLabel={t("เหตุผลการลา")}
          multiline
          maxLength={1000}
          value={reason}
          onChangeText={(value) => { setReason(value); setError(null); }}
          editable={!busy}
          placeholder={t("เช่น มีไข้สูง แพทย์ให้พักรักษาตัว")}
          style={styles.input}
        />
      </View>

      {/* ยังไม่ได้อ่านหลักฐานก็ยังไม่ต้องกรอก */}
      {evidence && sessionId && !reading && !wrongName && <Reveal key={`${evidence.uri}-details`} style={styles.card}>
        <View>
          <Text accessibilityRole="header" style={styles.heading}>{t("ข้อมูลในหลักฐาน")}</Text>
          <Text style={styles.help}>{t("ไม่มีในหลักฐาน เว้นว่างได้")}</Text>
        </View>
        <LeaveDocumentFields value={documentDetails} disabled={busy} onChange={setDocumentDetails} />
      </Reveal>}

      <View style={styles.finish}>
        {error && <Reveal key={error}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text></Reveal>}
        {outside.length > 0 && !reading && !wrongName && <Reveal><Text accessibilityLiveRegion="polite" style={styles.warning}>{t(outside.length > MAX_DAYS
          ? `มี ${outside.length} คาบไม่ตรงกับวันลาในหลักฐาน ตรวจอีกครั้งก่อนส่ง`
          : `คาบ ${outside.join(", ")} ไม่ตรงกับวันลาในหลักฐาน ตรวจอีกครั้งก่อนส่ง`)}</Text></Reveal>}
        {wrongName && !reading && <Text style={styles.help}>{t("ส่งไม่ได้ เพราะชื่อในหลักฐานไม่ตรงกับบัญชี กรุณาแนบไฟล์ใหม่")}</Text>}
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

    </ScrollView></StackedPage></Scene>}</View>
  );
}

const useStyles = themed(({ workspace, typography, colors, cardSurface }) => StyleSheet.create({
  root: { flex: 1 },
  container: { flexGrow: 1, width: "100%", maxWidth: 800, alignSelf: "center", paddingTop: 18, paddingBottom: 24, gap: 16, backgroundColor: workspace.background },
  title: { ...typography.pageTitle },
  heading: { fontSize: 17, lineHeight: 27, fontWeight: "600" },
  onBand: { fontSize: 14, lineHeight: 22, color: workspace.onBand },
  help: { fontSize: 14, lineHeight: 22, color: colors.muted },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerBg,
    padding: 12,
    borderRadius: 12,
  },
  warning: { color: colors.warning, backgroundColor: colors.warningBg, padding: 12, borderRadius: 12 },
  sent: { color: colors.success, backgroundColor: colors.successBg, padding: 12, borderRadius: 12 },
  card: {
    ...cardSurface,
    padding: 16,
    gap: 14,
  },
  finish: { gap: 12 },
  chosen: { gap: 8 },
  session: { flexDirection: "row", alignItems: "center", paddingLeft: 14, borderRadius: 12, backgroundColor: colors.selected },
  sessionText: { flex: 1, minWidth: 0, paddingVertical: 10 },
  sessionName: { fontSize: 15, lineHeight: 24, fontWeight: "500", color: colors.onSelected },
  sessionWhen: { fontSize: 14, lineHeight: 22, color: colors.muted },
  remove: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  sources: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  source: { flexGrow: 1, flexBasis: 80, minHeight: 80, alignItems: "center", justifyContent: "center", gap: 6, padding: 8, borderWidth: 1, borderColor: colors.outline, borderRadius: 12, backgroundColor: colors.surface },
  sourceText: { fontSize: 14, lineHeight: 22, fontWeight: "500", textAlign: "center" },
  file: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, borderRadius: 12, backgroundColor: colors.selected },
  fileName: { flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 15, lineHeight: 24 },
  change: { minHeight: 48, justifyContent: "center", paddingHorizontal: 14 },
  changeText: { fontSize: 14, lineHeight: 22, fontWeight: "500", color: colors.action },
  again: { alignSelf: "flex-start", justifyContent: "center" },
  input: { minHeight: 96, borderWidth: 1, borderColor: colors.outline, padding: 12, textAlignVertical: "top" },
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
  readingStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  readingText: {
    color: colors.action,
    fontWeight: "500",
  },
}));
