import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Alert, Animated, Keyboard, Platform, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { AppIcon } from '../ui/AppIcon';
import { Fold } from '../ui/Fold';
import { useSlide } from '../ui/motion';
import { Pressable, Text, TextInput } from '../ui/primitives';
import { SelectField } from '../ui/SelectField';
import { rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { themed, useTheme } from '../ui/theme';
import { formatBuddhistDate } from '../lib/attendance';
import { roomLabel } from '../lib/timetable-grid';
import { courseKey } from '../lib/uploaded-courses';
import { ApiError, apiFetch, apiGet } from '../lib/api';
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
// ช่องสั้นอยู่คู่กัน
const FIELD_ROWS = [
  [['courseCode', 'รหัสวิชา', 'CE360'], ['section', 'กลุ่มเรียน', '001']],
  [['courseName', 'ชื่อวิชา', 'ชื่อรายวิชา']],
  [['startTime', 'เวลาเริ่มเรียน', '09:00'], ['endTime', 'เวลาสิ้นสุดเรียน', '12:00']],
  [['roomName', 'ห้องเรียน / ออนไลน์', '51106 หรือ ออนไลน์']],
  [['teacherName', 'อาจารย์ผู้สอน', 'ชื่อและนามสกุล']],
] as const;

// ตารางที่โหลดไว้แล้วใช้ต่อได้เลย มีการแก้ข้อมูลเมื่อไรจะโหลดใหม่เอง
const KEEP_MS = 30 * 60_000;
const LOADING = 'กำลังโหลดตารางที่บันทึก…';

// working เป็นจริงระหว่างอ่าน บันทึก หรือลบ หน้านี้จะยังไม่ถูกล้างตอนออก
export function TimetableUpload({ onImported, working }: { onImported: () => void; working: RefObject<boolean> }) {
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
  useEffect(() => {
    working.current = busy !== null && busy !== LOADING;
    return () => { working.current = false; };
  }, [busy, working]);
  const [error, setError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [persisted, setPersisted] = useState(false);
  // โหลดของที่บันทึกไว้ไม่ได้ ยังไม่ให้อัปโหลดทับ
  const [loadFailed, setLoadFailed] = useState(false);
  const mounted = useRef(true);
  const savedAt = useRef<string | null>(null);
  // ของที่บันทึกไว้ล่าสุด กดยกเลิกการแก้ไขแล้วกลับมาที่ชุดนี้
  const [saved, setSaved] = useState<SavedTimetable | null>(null);

  const showSaved = useCallback((value: SavedTimetable) => {
    savedAt.current = value.savedAt; setSaved(value);
    setIdentity(value.identity); setOwnershipProof(value.ownershipProof); setRows(value.rows); setExpiresAt(value.expiresAt); setPersisted(true); setHasRead(true); setEditing(null);
  }, []);
  const load = useCallback(async () => {
    setBusy(LOADING); setError(null); setLoadFailed(false);
    try {
      const value = await apiGet<SavedTimetable | null>('/me/timetable', KEEP_MS);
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
    setSaved(null);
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
  function cancelEdit() {
    if (!saved || busy) return;
    showSaved(saved); setMatches(null); setResults([]); setWarnings([]); setError(null);
  }
  async function saveTimetable() {
    if (busy || persisted) return;
    if (!ownershipProof || !identity) { setError("กรุณาอัปโหลดตารางเพื่อตรวจสอบเลขนักศึกษาก่อนบันทึก"); return; }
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
    setBusy('กำลังลบตารางเรียน…');
    setError(null);
    try {
      await apiFetch('/me/timetable', { method: 'DELETE' });
      clearTimetable();
    } catch (cause) {
      if (await afterNetworkError(cause) === null) { clearTimetable(); return; }
      setError(cause instanceof Error ? cause.message : 'ลบตารางเรียนไม่สำเร็จ กรุณาลองใหม่');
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
    Alert.alert(t('ลบตารางเรียน?'), message, [
      { text: t('ยกเลิก'), style: 'cancel' },
      { text: t('ลบ'), style: 'destructive', onPress: () => void resetUpload() },
    ]);
  }

  function upload() {
    if (busy) return;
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
      if (draft.savedTimetable) { savedAt.current = draft.savedTimetable.savedAt; setSaved(draft.savedTimetable); onImported(); }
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
    setBusy('กำลังค้นหารายวิชา…'); setError(null); setResults([]);
    try { setMatches(await apiFetch<Match[]>('/me/timetable/matches', { method: 'POST', body: JSON.stringify({ rows }) })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'ค้นหารายวิชาไม่สำเร็จ'); }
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
  const joined = results.length > 0 && !results.some(result => result.status === 'failed');
  // รู้อยู่แล้วว่ายังไม่เคยอัปโหลดก็ไม่ต้องขึ้นโครงของรายวิชา
  if (busy === LOADING && !hasRead && recall('/me/timetable') !== null) return <SavedSkeleton />;
  // อยู่ใกล้ปุ่มที่กด หน้าที่มีรายวิชาแล้วปุ่มอยู่ด้านล่าง
  const status = <>
    {busy && <View style={styles.busy}><ActivityIndicator color={colors.action} /><Text accessibilityRole="alert" style={styles.busyText}>{t(busy)}</Text></View>}
    {error && <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>{loadFailed && <Pressable bare style={styles.link} onPress={() => void load()}><Text style={styles.linkText}>{t('ลองใหม่')}</Text></Pressable>}</View>}
  </>;
  const primary = (label: string, onPress: () => void) => <Pressable disabled={!!busy} style={styles.primary} onPress={onPress}><Text style={styles.primaryText}>{t(label)}</Text></Pressable>;

  if (!hasRead) return <View style={styles.panel}>
    {status}
    {!loadFailed && <View style={styles.start}>
      <View><Text style={styles.startText}>{t('ใช้ใบรายงานการลงทะเบียน หรือตารางรายสัปดาห์ที่เห็นชื่อและเลขทะเบียนครบ')}</Text><Text style={styles.note}>{t('รูปภาพหรือ PDF ไม่เกิน 10 MB')}</Text></View>
      <Pressable disabled={!!busy} style={[styles.primary, styles.upload]} onPress={upload}>
        <Svg width={22} height={22} viewBox="0 0 24 24" accessibilityElementsHidden>
          <Path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4" stroke={busy ? colors.muted : colors.onAction} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
        <Text style={styles.primaryText}>{t('อัปโหลดตารางเรียน')}</Text>
      </Pressable>
    </View>}
  </View>;

  return <View style={styles.panel}>
    {identity && <View style={styles.identity}>
      <Text style={styles.heading}>{identity.fullName}</Text>
      <Text selectable style={styles.identityText}>{t(`เลขนักศึกษา ${identity.studentId}`)}</Text>
      {!ownershipProof ? <Text style={styles.missing}>{t('ยังไม่ได้ตรวจกับบัญชีของคุณ')}</Text>
        : persisted && <Text accessibilityLiveRegion="polite" style={styles.identityText}>{t(expiresAt ? `บันทึกแล้ว เก็บถึง ${formatBuddhistDate(new Date(Date.parse(expiresAt) + 7 * 3_600_000).toISOString().slice(0, 10))}` : 'บันทึกแล้ว')}</Text>}
    </View>}
    <View style={styles.summary}>
      <View style={styles.summaryText}>
        <Text accessibilityRole="header" style={styles.heading}>{t('รายวิชาที่อ่านได้')}</Text>
        <Text style={styles.note}>{t(`${new Set(rows.map(row => courseKey(row.courseCode, row.section))).size} วิชา · ${rows.length} ช่วงเรียน`)}</Text>
      </View>
      {persisted && rows.length > 0 && <Pressable bare disabled={!!busy} style={styles.link} onPress={() => { setPersisted(false); setEditing(null); setError(null); }}><Text style={styles.linkText}>{t('แก้ไข')}</Text></Pressable>}
    </View>
    {!persisted && rows.length > 0 && <Text style={styles.note}>{t('กดที่วิชาเพื่อแก้ไข')}</Text>}
    {warnings.map(warning => <Text key={warning} style={styles.missing}>{t(warning)}</Text>)}
    {!rows.length && <View style={styles.start}><Text style={styles.startText}>{t('ยังไม่พบรายวิชาในไฟล์นี้')}</Text><Text style={styles.note}>{t('ลองอัปโหลดรูปที่ชัดขึ้น ให้เห็นรหัสวิชาและรายละเอียดครบทั้งตาราง')}</Text></View>}
    {rows.length > 0 && <View style={styles.list}>{rows.map((row, index) => {
      const result = results.find(item => item.index === index);
      const match = matches?.[index];
      const open = !persisted && editing === index;
      const change = (next: Partial<Row>) => edit(rows.map((item, i) => i === index ? { ...item, ...next } : item));
      const course = <CourseText row={row} />;
      return <View key={index} style={[styles.row, index > 0 && styles.divided]}>
        {persisted ? course : <Pressable still bare disabled={!!busy} accessibilityLabel={t(`แก้ไขวิชา ${row.courseCode || index + 1}`)} accessibilityState={{ expanded: open, disabled: !!busy }} style={styles.rowButton} onPress={() => { Keyboard.dismiss(); setEditing(open ? null : index); }}>{course}<Turn open={open} /></Pressable>}
        <Fold open={open} gap={6} style={styles.editor}>
          {FIELD_ROWS.map((group, at) => <View key={at} style={styles.pair}>{group.map(([key, label, placeholder]) => <View key={key} style={styles.field}><Text style={styles.label}>{t(label)}</Text><TextInput accessibilityLabel={t(`${label} วิชาที่ ${index + 1}`)} editable={!busy} style={styles.input} placeholder={t(placeholder)} value={row[key]} onChangeText={value => change({ [key]: value })} /></View>)}</View>)}
          <SelectField label={t('วันเรียน')} placeholder={t('เลือกวัน')} value={row.weekday === null ? null : String(row.weekday)} disabled={!!busy} options={days.map((label, value) => ({ label: t(label), value: String(value) }))} onChange={value => change({ weekday: Number(value) })} />
          <Pressable bare accessibilityLabel={t(`ลบวิชา ${row.courseCode || index + 1}`)} disabled={!!busy} style={styles.link} onPress={() => { edit(rows.filter((_, i) => i !== index)); setEditing(null); }}><Text style={[styles.linkText, styles.danger]}>{t('ลบวิชา')}</Text></Pressable>
        </Fold>
        {result ? <Text accessibilityRole="alert" style={result.status === 'failed' ? styles.error : result.status === 'enrolled' || result.status === 'existing' ? styles.found : styles.missing}>{t(result.message)}</Text>
          : match && <Text style={match.status === 'matched' ? styles.found : styles.missing}>{t(match.status === 'matched' ? 'พบรายวิชาแล้ว' : match.message)}</Text>}
      </View>;
    })}</View>}

    <View style={styles.footer}>
      {status}
      {!persisted ? <>
        {!saved && (!rows.length || !ownershipProof) ? primary('อัปโหลดใหม่', upload) : rows.length > 0 && !!ownershipProof && primary('บันทึก', () => void saveTimetable())}
        {saved && <Pressable disabled={!!busy} style={styles.secondary} onPress={cancelEdit}><Text style={styles.linkText}>{t('ยกเลิก')}</Text></Pressable>}
      </> : joined ? <Text accessibilityRole="alert" style={styles.done}>{t('เข้าร่วมรายวิชาแล้ว')}</Text>
        : matchedCount > 0 ? primary(`เข้าร่วม ${matchedCount} วิชาที่พบ`, () => void confirm())
          : rows.length > 0 && primary(matches ? 'ค้นหารายวิชาอีกครั้ง' : 'ค้นหารายวิชาเพื่อเข้าร่วม', () => void match())}
      {(persisted || (!saved && rows.length > 0 && !!ownershipProof)) && <View style={styles.links}>
        <Pressable bare disabled={!!busy} style={styles.link} onPress={upload}><Text style={styles.linkText}>{t('อัปโหลดใหม่')}</Text></Pressable>
        <Pressable bare disabled={!!busy} style={styles.link} onPress={confirmReset}><Text style={[styles.linkText, styles.danger]}>{t('ลบตารางเรียน')}</Text></Pressable>
      </View>}
    </View>
  </View>;
}

function CourseText({ row }: { row: Row }) {
  const t = useT();
  const styles = useStyles();
  // ส่วนที่อ่านไม่ได้เป็นสีเตือน
  const part = (value: string, missing: string) => value ? <Text style={styles.note}>{value}</Text> : <Text style={styles.missing}>{t(missing)}</Text>;
  return <View style={styles.course}>
    {row.courseName ? <Text style={styles.name}>{row.courseName}</Text> : <Text style={[styles.name, styles.missing]}>{t('ไม่พบชื่อวิชา')}</Text>}
    <Text style={styles.note}>{part(row.courseCode, 'ไม่พบรหัสวิชา')} · {part(row.section && t(`กลุ่ม ${row.section}`), 'ยังไม่ระบุกลุ่ม')}</Text>
    <Text style={styles.note}>{part(row.weekday === null ? '' : t(`วัน${days[row.weekday]}`), 'ยังไม่ระบุวัน')} · {part(row.startTime && row.endTime && `${row.startTime}–${row.endTime}`, 'ยังไม่ระบุเวลา')} · {part(row.roomName && t(roomLabel(row.roomName)), 'ยังไม่ระบุห้อง')}</Text>
    {part(row.teacherName, 'ยังไม่ระบุอาจารย์ผู้สอน')}
  </View>;
}

function Turn({ open }: { open: boolean }) {
  const { colors } = useTheme();
  const turn = useSlide(open ? 1 : 0);
  return <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) }] }}><AppIcon name="chevron" size={18} color={colors.muted} /></Animated.View>;
}

function SavedSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <Skeleton label={t(LOADING)} style={styles.panel}>
    <View style={styles.identity}><TextBone like={styles.heading} width="52%" /><TextBone like={styles.identityText} width="44%" /><TextBone like={styles.identityText} width="60%" /></View>
    <View style={styles.summary}><View style={styles.summaryText}><Text style={styles.heading}>{t('รายวิชาที่อ่านได้')}</Text><TextBone like={styles.note} width={110} /></View></View>
    <View style={styles.list}>{times(4, index => <View key={index} style={[styles.row, index > 0 && styles.divided, rowFade(index)]}><View style={styles.course}>
      <TextBone like={styles.name} width={titleWidth(index)} /><TextBone like={styles.note} width="38%" /><TextBone like={styles.note} width="72%" /><TextBone like={styles.note} width="46%" />
    </View></View>)}</View>
  </Skeleton>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  panel: { gap: 14 },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  note: { fontSize: 14, lineHeight: 22, color: colors.muted },
  missing: { fontSize: 14, lineHeight: 22, color: colors.warning },
  found: { fontSize: 14, lineHeight: 22, color: colors.success },
  danger: { color: colors.danger },
  start: { ...cardSurface, padding: 16, gap: 16 },
  startText: { fontSize: 16, lineHeight: 26 },
  identity: { ...cardSurface, padding: 16 },
  identityText: { fontSize: 14, lineHeight: 22, color: colors.muted },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 },
  summaryText: { flexShrink: 1, minWidth: 0 },
  list: { ...cardSurface, paddingHorizontal: 16 },
  row: { paddingVertical: 14, gap: 6 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  rowButton: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  course: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 26, fontWeight: '500' },
  editor: { gap: 14, paddingTop: 10 },
  pair: { flexDirection: 'row', gap: 12 },
  field: { flex: 1, minWidth: 0, gap: 8 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.outline },
  footer: { gap: 12, marginTop: 4 },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  busyText: { flex: 1, fontSize: 15, lineHeight: 24 },
  errorBox: { padding: 14, backgroundColor: colors.dangerBg, borderRadius: 12 },
  error: { fontSize: 15, lineHeight: 24, color: colors.danger },
  done: { padding: 12, borderRadius: 12, textAlign: 'center', color: colors.success, backgroundColor: colors.successBg },
  primary: { minHeight: 52, padding: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 12 },
  primaryText: { color: colors.onAction, fontSize: 16, fontWeight: '500' },
  upload: { flexDirection: 'row', gap: 10 },
  secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  link: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  linkText: { fontSize: 15, lineHeight: 24, fontWeight: '500', color: colors.action },
}));
