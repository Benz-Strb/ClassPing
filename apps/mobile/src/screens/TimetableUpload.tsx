import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { Pressable, Text, TextInput } from '../ui/primitives';
import { SelectField } from '../ui/SelectField';
import { Bone, BoneTone, rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { themed, useTheme } from '../ui/theme';
import { courseKey } from '../lib/uploaded-courses';
import { ApiError, apiFetch } from '../lib/api';
import { prepareDocument } from '../lib/face';
import { recall } from '../lib/memory';
import { useT } from '../lib/preferences';

interface Row {
  courseCode: string; courseName: string; section: string; teacherName: string;
  weekday: number | null; startTime: string; endTime: string; roomName: string;
}
interface Match {
  status: 'matched' | 'unmatched' | 'ambiguous'; message: string;
  course: { id: string; code: string; name: string; section: string | null; teacherName: string } | null;
}
interface Result { index: number; status: string; message: string }
interface TimetableIdentity { studentId: string; fullName: string }
interface SavedTimetable { identity: TimetableIdentity; ownershipProof: string; rows: Row[]; savedAt: string; expiresAt: string | null }
const days = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const fields = [['courseCode', 'รหัสวิชา', 'CE360'], ['courseName', 'ชื่อวิชา', 'ชื่อรายวิชา'], ['section', 'กลุ่มเรียน', '001'], ['teacherName', 'อาจารย์ผู้สอน', 'ชื่อและนามสกุล'], ['startTime', 'เวลาเริ่มเรียน', '09:00'], ['endTime', 'เวลาสิ้นสุดเรียน', '12:00'], ['roomName', 'ห้องเรียน / ออนไลน์', '51106 หรือ ออนไลน์']] as const;

const LOADING = 'กำลังโหลดตารางที่บันทึก…';

export function TimetableUpload({ onImported }: { onImported: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [identity, setIdentity] = useState<TimetableIdentity | null>(null);
  const [ownershipProof, setOwnershipProof] = useState<string | null>(null);
  const [hasRead, setHasRead] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(LOADING);
  const [error, setError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [persisted, setPersisted] = useState(false);
  // โหลดของที่บันทึกไว้ไม่ได้ ยังไม่ให้อัปโหลดทับ
  const [loadFailed, setLoadFailed] = useState(false);
  const mounted = useRef(true);
  const savedAt = useRef<string | null>(null);

  const showSaved = useCallback((value: SavedTimetable) => {
    savedAt.current = value.savedAt;
    setIdentity(value.identity); setOwnershipProof(value.ownershipProof); setRows(value.rows); setExpiresAt(value.expiresAt); setPersisted(true); setHasRead(true); setEditing(null);
  }, []);
  const load = useCallback(async () => {
    setBusy(LOADING); setError(null); setLoadFailed(false);
    try {
      const value = await apiFetch<SavedTimetable | null>('/me/timetable');
      if (mounted.current && value) showSaved(value);
    } catch (cause) {
      if (!mounted.current) return;
      setLoadFailed(true); setError(cause instanceof Error ? cause.message : 'โหลดตารางที่บันทึกไม่ได้');
    } finally { if (mounted.current) setBusy(null); }
  }, [showSaved]);
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [load]);

  // เน็ตหลุดหลังส่ง เซิร์ฟเวอร์อาจทำเสร็จไปแล้ว ถามดูก่อนบอกว่าไม่สำเร็จ
  async function afterNetworkError(cause: unknown): Promise<SavedTimetable | null | undefined> {
    if (!(cause instanceof ApiError) || cause.code !== 'NETWORK') return undefined;
    return apiFetch<SavedTimetable | null>('/me/timetable').catch(() => undefined);
  }
  function clearTimetable() {
    savedAt.current = null;
    setIdentity(null);
    setOwnershipProof(null);
    setHasRead(false);
    setEditing(null);
    setRows([]);
    setMatches(null);
    setResults([]);
    setWarnings([]);
    setExpiresAt(null);
    setPersisted(false);
    onImported();
  }
  function edit(value: Row[]) { if (persisted || busy) return; setRows(value); setMatches(null); setResults([]); setError(null); }
  async function saveTimetable() {
    if (busy || persisted) return;
    if (!ownershipProof || !identity) { setError("กรุณาอัปโหลดตารางเพื่อตรวจสอบเลขนักศึกษาก่อน Save"); return; }
    const incomplete = rows.findIndex(row => !row.courseCode.trim() || !row.courseName.trim() ||
      !row.section.trim() || !row.teacherName.trim() || !row.roomName.trim() || row.weekday === null ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.endTime) || row.startTime >= row.endTime);
    if (incomplete >= 0) {
      setEditing(incomplete); setError(`กรุณาตรวจข้อมูลทั้ง 7 รายการของวิชา ${rows[incomplete].courseCode || incomplete + 1} ให้ครบ และตรวจเวลาเริ่ม–สิ้นสุด`); return;
    }
    setBusy('กำลังบันทึกตารางเรียน…'); setError(null);
    try {
      const value = await apiFetch<SavedTimetable>('/me/timetable', { method: 'PUT', body: JSON.stringify({ rows, ownershipProof }) });
      showSaved(value); onImported();
    } catch (cause) {
      const value = await afterNetworkError(cause);
      if (value && value.savedAt !== savedAt.current) { showSaved(value); onImported(); return; }
      setError(cause instanceof Error ? cause.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');
    }
    finally { setBusy(null); }
  }
  async function resetUpload() {
    if (busy) return;
    setBusy('กำลังรีเซ็ตตารางเรียน…');
    setError(null);
    try {
      await apiFetch('/me/timetable', { method: 'DELETE' });
      clearTimetable();
    } catch (cause) {
      if (await afterNetworkError(cause) === null) { clearTimetable(); return; }
      setError(cause instanceof Error ? cause.message : 'รีเซ็ตไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setBusy(null);
    }
  }

  function confirmReset() {
    const message = t('ตารางที่อัปโหลดและการแก้ไขจะถูกลบจากบัญชี รายวิชาที่เข้าร่วมและประวัติการเข้าเรียนจะยังอยู่');
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void resetUpload();
      return;
    }
    Alert.alert(t('รีเซ็ตตารางเรียน?'), message, [
      { text: t('ยกเลิก'), style: 'cancel' },
      { text: t('รีเซ็ต'), style: 'destructive', onPress: () => void resetUpload() },
    ]);
  }

  function upload() {
    if (busy || persisted) return;
    if (Platform.OS === 'web') { void choose('file'); return; }
    Alert.alert(t('อัปโหลดตารางเรียน'), t('เลือกรูปภาพหรือ PDF ไม่เกิน 10 MB'), [
      { text: t('คลังรูปภาพ'), onPress: () => void choose('photos') },
      { text: t('เลือกไฟล์'), onPress: () => void choose('file') },
      { text: t('ยกเลิก'), style: 'cancel' },
    ]);
  }
  async function choose(source: 'file' | 'photos') {
    setBusy('กำลังเลือกไฟล์'); setError(null);
    let file: File | null = null;
    let pickedImage: File | null = null;
    try {
      if (source === 'photos') {
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: false });
        if (picked.canceled) return;
        pickedImage = new File(picked.assets[0].uri);
        file = new File(await prepareDocument(picked.assets[0]));
      } else {
        const picked = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false });
        if (picked.canceled) return;
        file = new File(picked.assets[0].uri);
      }
      if (file.size > 10 * 1024 * 1024) throw new Error('ไฟล์ต้องไม่เกิน 10 MB กรุณาเลือกรูปหรือไฟล์ที่เล็กลง');
      setEditing(null);
      setBusy('กำลังอ่านตารางเรียน…');
      const body = new FormData(); body.append('document', file);
      const draft = await apiFetch<{ identity: TimetableIdentity | null; ownershipProof: string | null; rows: Row[]; matches: Match[]; warnings: string[]; savedTimetable?: SavedTimetable | null; saveError?: string | null }>('/me/timetable/preview', { method: 'POST', body }, 120_000);
      setIdentity(draft.identity); setOwnershipProof(draft.ownershipProof); setRows(draft.rows); setMatches(draft.matches); setWarnings(draft.warnings); setResults([]); setHasRead(true); setPersisted(!!draft.savedTimetable); setExpiresAt(draft.savedTimetable?.expiresAt ?? null); setError(draft.saveError ?? null);
      if (draft.savedTimetable) { savedAt.current = draft.savedTimetable.savedAt; onImported(); }
    } catch (cause) {
      const value = await afterNetworkError(cause);
      if (value && value.savedAt !== savedAt.current) { showSaved(value); onImported(); return; }
      setError(cause instanceof Error ? cause.message : 'อ่านตารางเรียนไม่สำเร็จ');
    }
    finally {
      for (const cached of [file, pickedImage]) {
        try { if (cached?.exists) cached.delete(); } catch { /* cache cleanup is best effort */ }
      }
      setBusy(null);
    }
  }
  async function match() {
    setBusy('กำลังจับคู่รายวิชา…'); setError(null); setResults([]);
    try { setMatches(await apiFetch<Match[]>('/me/timetable/matches', { method: 'POST', body: JSON.stringify({ rows }) })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'จับคู่ไม่สำเร็จ'); }
    finally { setBusy(null); }
  }
  async function confirm() {
    setBusy('กำลังเพิ่มเข้ารายวิชา…'); setError(null);
    try {
      const response = await apiFetch<{ results: Result[] }>('/me/timetable/enroll', { method: 'POST', body: JSON.stringify({ rows, ownershipProof }) });
      setResults(response.results);
      if (response.results.some(result => result.status === 'enrolled' || result.status === 'existing')) onImported();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกไม่สำเร็จ'); }
    finally { setBusy(null); }
  }
  const matchedCount = new Set(matches?.flatMap(item => item.status === 'matched' && item.course ? [item.course.id] : [])).size;
  const saved = results.length > 0 && !results.some(result => result.status === 'failed');
  // รู้อยู่แล้วว่ายังไม่เคยอัปโหลดก็ไม่ต้องขึ้นโครงของรายวิชา
  if (busy === LOADING && !hasRead && recall('/me/timetable') !== null) return <SavedSkeleton />;
  return <View style={[styles.panel, !hasRead && styles.emptyPanel]}>
    {identity && <View style={styles.identityHeader}><Text style={styles.heading}>{identity.fullName}</Text><Text selectable style={styles.label}>{t(`เลขนักศึกษา ${identity.studentId}`)}</Text><Text style={styles.note}>{t(ownershipProof ? 'เลขนักศึกษาตรงกับบัญชีแล้ว' : 'ข้อมูลที่อ่านจากเอกสาร · ยังไม่ได้ตรวจสอบกับบัญชี')}</Text></View>}
    {!hasRead && !busy && !loadFailed && <Text style={styles.note}>{t("ใช้ใบรายงานการลงทะเบียนหรือตารางรายสัปดาห์ที่เห็นชื่อและเลขทะเบียนครบ หากข้อความถูกตัด ให้ใช้ใบรายงานการลงทะเบียน")}</Text>}
    {!persisted && !loadFailed && <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!busy }}
      style={({ pressed }) => [styles.primary, styles.upload, pressed && styles.pressed, !!busy && styles.disabled]}
      disabled={!!busy} onPress={upload}>
      <Svg width={22} height={22} viewBox="0 0 24 24" accessibilityElementsHidden>
        <Path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4" stroke={busy ? colors.muted : colors.onAction} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={styles.primaryText}>{t(hasRead ? 'อัปโหลดตารางเรียนใหม่' : 'อัปโหลดตารางเรียน')}</Text>
    </Pressable>}
    {busy && <View style={styles.busy}><ActivityIndicator color={colors.action} /><View style={styles.busyCopy}><Text accessibilityRole="alert" style={styles.label}>{t(busy)}</Text><Text style={styles.note}>{t("ระบบจะจัดข้อมูลเป็นการ์ดรายวิชาให้อัตโนมัติ")}</Text></View></View>}
    {error && <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>{loadFailed && <Pressable accessibilityRole="button" style={styles.textButton} onPress={() => void load()}><Text style={styles.link}>{t("ลองใหม่")}</Text></Pressable>}</View>}
    {hasRead && <>

      {persisted && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.label}>{t("บันทึกตารางเรียนไว้กับบัญชีแล้ว")}</Text><Text style={styles.note}>{t(expiresAt ? `เก็บถึง ${new Date(expiresAt).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric' })} · ไม่ต้องอัปโหลดซ้ำระหว่างเทอม` : 'เก็บไว้ 5 เดือน · ไม่ต้องอัปโหลดซ้ำระหว่างเทอม')}</Text></View>}
      <View style={styles.summary}>
        <Text accessibilityRole="header" style={styles.heading}>{t("รายวิชาที่อ่านได้")}</Text>
        <Text style={styles.count}>{t(`${new Set(rows.map(row => courseKey(row.courseCode, row.section))).size} วิชา · ${rows.length} ช่วงเรียน`)}</Text>
      </View>
      <Text style={styles.note}>{t("ตรวจรหัสวิชาและเลขกลุ่มเรียนก่อนยืนยัน")}</Text>
      {warnings.map(warning => <Text key={warning} style={styles.note}>{t(warning)}</Text>)}
      {!rows.length && <View style={styles.feedback}><Text style={styles.label}>{t("ยังไม่พบรายวิชาในไฟล์นี้")}</Text><Text style={styles.note}>{t("ลองอัปโหลดรูปที่ชัดขึ้น ให้เห็นรหัสวิชาและรายละเอียดครบทั้งตาราง")}</Text></View>}
      {rows.map((row, index) => {
        const result = results.find(item => item.index === index);
        const matched = matches?.[index]?.status === 'matched';
        return <View key={index} style={styles.row}>
          <View style={styles.cardTop}>
            <Text style={styles.code}>{t(`${row.courseCode || t('ไม่พบรหัสวิชา')} · กลุ่ม ${row.section || t('ยังไม่ระบุ')}`)}</Text>
            <Text style={[styles.badge, !matched && !persisted && styles.warningBadge]}>{t(persisted ? 'บันทึกแล้ว' : matched ? 'จับคู่ได้' : 'ตรวจสอบข้อมูล')}</Text>
          </View>
          <Text accessibilityRole="header" style={styles.courseTitle}>{row.courseName || t('ไม่พบชื่อวิชา')}</Text>
          <View style={styles.schedule}>
            <Text style={styles.scheduleText}>{t(row.weekday === null ? 'ยังไม่ระบุวัน' : `วัน${days[row.weekday]}`)}</Text>
            <Text style={styles.scheduleText}>{t(row.startTime && row.endTime ? `${row.startTime} – ${row.endTime}` : 'ยังไม่ระบุเวลา')}</Text>
          </View>
          <View style={styles.details}>
            <View style={styles.detail}><Text style={styles.note}>{t("ห้องเรียน")}</Text><Text style={styles.detailValue}>{row.roomName || t('ยังไม่ระบุ')}</Text></View>
          </View>
          <View style={styles.field}><Text style={styles.note}>{t("อาจารย์ผู้สอน")}</Text><Text style={styles.detailValue}>{row.teacherName || t('ยังไม่ระบุ')}</Text></View>
          {!persisted && editing === index && <View style={styles.editor}>
            {fields.map(([key, label, placeholder]) => <View key={key} style={styles.field}><Text style={styles.label}>{t(label)}</Text><TextInput accessibilityLabel={t(`${label} วิชาที่ ${index + 1}`)} editable={!busy} style={styles.input} placeholder={placeholder} placeholderTextColor={colors.muted} value={row[key]} onChangeText={value => edit(rows.map((item, i) => i === index ? { ...item, [key]: value } : item))} /></View>)}
            <SelectField label={t("วันเรียน")} placeholder={t("เลือกวัน")} value={row.weekday === null ? null : String(row.weekday)} disabled={!!busy} options={days.map((label, value) => ({ label: t(label), value: String(value) }))} onChange={value => edit(rows.map((item, i) => i === index ? { ...item, weekday: Number(value) } : item))} />
          </View>}
          {result ? <Text accessibilityRole="alert" style={result.status === 'failed' ? styles.error : styles.link}>{t(result.message)}</Text> : matches?.[index] && !matched && <Text style={styles.warningText}>{t(matches[index].message)}</Text>}
          {!persisted && <View style={styles.cardActions}>
            <Pressable accessibilityRole="button" accessibilityLabel={t(`แก้ไขวิชา ${row.courseCode || index + 1}`)} accessibilityState={{ expanded: editing === index, disabled: !!busy }} disabled={!!busy} style={styles.textButton} onPress={() => setEditing(editing === index ? null : index)}><Text style={styles.link}>{t(editing === index ? 'เสร็จสิ้นการแก้ไข' : 'แก้ไขข้อมูล')}</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t(`ลบวิชา ${row.courseCode || index + 1}`)} disabled={!!busy} style={styles.textButton} onPress={() => { edit(rows.filter((_, i) => i !== index)); setEditing(null); }}><Text style={styles.error}>{t("ลบวิชา")}</Text></Pressable>
          </View>}
        </View>;
      })}
      {rows.length > 0 && <View style={styles.footer}>
        <View style={styles.saveActions}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!busy || persisted || !ownershipProof }} disabled={!!busy || persisted || !ownershipProof} style={[styles.primary, styles.saveButton, (!!busy || persisted) && styles.disabled]} onPress={() => void saveTimetable()}><Text style={styles.primaryText}>{t(persisted ? 'บันทึกแล้ว' : 'บันทึกการแก้ไข')}</Text></Pressable>
          {persisted && <Pressable disabled={!!busy} style={styles.editButton} onPress={() => { setPersisted(false); setEditing(null); }}><Text style={styles.link}>{t("แก้ไข")}</Text></Pressable>}
        </View>
        <Text style={styles.note}>{t("บันทึกอัตโนมัติ 5 เดือนหลังอัปโหลด หากแก้ไขข้อมูลให้กดบันทึกการแก้ไข")}</Text>
        {!saved && (matches === null || matches.some(item => item.status !== 'matched')) && <Pressable accessibilityRole="button" disabled={!!busy} style={[styles.primary, !!busy && styles.disabled]} onPress={() => void match()}><Text style={styles.primaryText}>{t(matches === null ? 'ตรวจรหัสวิชาและกลุ่มเรียน' : 'ตรวจรหัสวิชาอีกครั้ง')}</Text></Pressable>}
        {matchedCount > 0 && !!ownershipProof && <Pressable accessibilityRole="button" disabled={!!busy || saved} style={[styles.primary, (!!busy || saved) && styles.disabled]} onPress={() => void confirm()}><Text style={styles.primaryText}>{t(saved ? 'ยืนยันรายวิชาแล้ว' : `ยืนยันเพิ่ม ${matchedCount} วิชาที่จับคู่ได้`)}</Text></Pressable>}
        <Text style={styles.note}>{t("ระบบจับคู่ด้วยรหัสวิชาและเลขกลุ่มเรียนเท่านั้น")}</Text>
      </View>}
      <Pressable style={styles.reset} disabled={!!busy} onPress={confirmReset}>
        <Text style={styles.resetText}>{t("รีเซ็ตตารางเรียนที่อัปโหลด")}</Text>
      </Pressable>
    </>}
  </View>;
}

function SavedSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <Skeleton label={t(LOADING)} style={styles.panel}>
    <BoneTone value="band"><View style={styles.identityHeader}><TextBone like={styles.heading} width="52%" /><TextBone like={styles.label} width="44%" /><TextBone like={styles.note} width="48%" /></View></BoneTone>
    <View style={styles.feedback}><TextBone like={styles.label} width="66%" /><TextBone like={styles.note} width="86%" /></View>
    <View style={styles.summary}><Text style={styles.heading}>{t("รายวิชาที่อ่านได้")}</Text><TextBone like={styles.count} width={110} /></View>
    <Text style={styles.note}>{t("ตรวจรหัสวิชาและเลขกลุ่มเรียนก่อนยืนยัน")}</Text>
    {times(3, index => <View key={index} style={[styles.row, rowFade(index)]}>
      <View style={styles.cardTop}><TextBone like={styles.code} width={130} /><Bone style={styles.badgeBone} /></View>
      <TextBone like={styles.courseTitle} width={titleWidth(index)} />
      <View style={styles.schedule}><TextBone like={styles.scheduleText} width={64} /><TextBone like={styles.scheduleText} width={104} /></View>
      <View style={styles.details}><View style={styles.detail}><Text style={styles.note}>{t("ห้องเรียน")}</Text><TextBone like={styles.detailValue} width={60} /></View></View>
      <View style={styles.field}><Text style={styles.note}>{t("อาจารย์ผู้สอน")}</Text><TextBone like={styles.detailValue} width="46%" /></View>
    </View>)}
  </Skeleton>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  identityHeader: { gap: 4, paddingBottom: 16, borderBottomWidth: 1, borderColor: colors.border },
  panel: { gap: 16, paddingVertical: 16 }, emptyPanel: { flexGrow: 1, justifyContent: 'center' },
  row: { gap: 14, padding: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
  reset: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.dangerBg },
  resetText: { color: colors.danger, fontSize: 15, fontWeight: '500' },
  upload: { flexDirection: 'row', gap: 10, minHeight: 56 }, pressed: { opacity: 0.85 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: 12 },
  saveActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  saveButton: { flex: 1 },
  editButton: { minHeight: 48, paddingHorizontal: 20, justifyContent: 'center', borderWidth: 1, borderColor: colors.action, borderRadius: 12 },
  count: { color: colors.identity, fontSize: 14, fontWeight: '600' },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  code: { color: colors.action, fontSize: 16, fontWeight: '600' },
  badge: { color: colors.identity, backgroundColor: colors.selected, fontSize: 12, lineHeight: 20, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  warningBadge: { color: colors.warning, backgroundColor: colors.warningBg },
  warningText: { color: colors.warning, fontSize: 14, lineHeight: 24 },
  badgeBone: { width: 76, height: 28, borderRadius: 12 },
  courseTitle: { color: colors.ink, fontSize: 20, lineHeight: 30, fontWeight: '600' },
  schedule: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  scheduleText: { color: colors.identity, fontSize: 16, lineHeight: 26, fontWeight: '500' },
  details: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 }, detail: { flexGrow: 1, flexBasis: 120, gap: 4 },
  detailValue: { color: colors.ink, fontSize: 16, lineHeight: 26 },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', borderTopWidth: 1, borderColor: colors.border },
  textButton: { minHeight: 48, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 4 },
  editor: { gap: 14, paddingTop: 16, borderTopWidth: 1, borderColor: colors.border },
  footer: { gap: 12, paddingVertical: 8 }, busyCopy: { flex: 1, gap: 4 },
  errorBox: { padding: 16, backgroundColor: colors.dangerBg, borderRadius: 12 },
  heading: { color: colors.identity, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  label: { color: colors.ink, fontSize: 16, lineHeight: 26 }, note: { color: colors.muted, fontSize: 14, lineHeight: 24 },
  field: { gap: 6 }, input: { minHeight: 48, borderWidth: 1, borderColor: colors.outline, borderRadius: 12, padding: 12, fontSize: 16, color: colors.ink },
  link: { color: colors.action, fontSize: 16, lineHeight: 24 }, primary: { minHeight: 48, padding: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 12 },
  primaryText: { color: colors.onAction, fontSize: 16, fontWeight: '600' }, disabled: { opacity: 0.5 },
  error: { color: colors.danger, fontSize: 16, lineHeight: 24 }, busy: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  feedback: { padding: 14, gap: 8, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
}));
