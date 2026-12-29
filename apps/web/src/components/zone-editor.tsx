"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { confirmAction, notify } from "./notifications";
import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import type { Camera } from "@/lib/admin";
import { supabase } from "@/lib/supabase";
import { roomLabel } from "@/lib/text";
import { ui } from "@/lib/ui";
import { NumberInput, Select } from "./controls";
import { Icon } from "./icon";
import {
  MAX_NAME,
  MAX_ZONES,
  MAX_ZOOMS,
  latestOf,
  newestFirst,
  rectFromDrag,
  rectProblem,
  toImagePoint,
  toZonesBody,
  zonesProblem,
  type CameraPreset,
  type CameraZones,
  type CommandStatus,
  type CommandView,
  type DraftZone,
  type DraftZones,
  type DraftZoom,
  type Box,
  type Point,
  type PresetList,
  type Size,
  type ZoneRect,
} from "@/lib/zone-setup";
import { Bone, Skeleton, TextBone } from "./skeleton";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

// บอร์ดถามงานทุก 2 วิระหว่างตั้งค่า หน้าเว็บถามสถานะถี่เท่ากัน
const POLL_MS = 2000;
// โหมดตั้งค่าอยู่ได้ 10 นาที เหลือน้อยกว่านี้ขอต่อ
const RENEW_BEFORE_MS = 60_000;
const STATUS_TEXT: Record<CommandStatus, string> = {
  queued: "รอบอร์ดตอบ...",
  delivered: "บอร์ดกำลังทำ...",
  done: "เสร็จแล้ว",
  error: "ไม่สำเร็จ",
  expired: "หมดเวลา บอร์ดไม่ตอบ",
};
const TYPE_TEXT: Record<CommandView["type"], string> = { presets: "อ่านรายการ preset", goto: "ไปที่", snapshot: "ถ่ายภาพ" };
const RECT_FIELDS: { key: keyof ZoneRect; label: string }[] = [
  { key: "x1", label: "ซ้าย" },
  { key: "y1", label: "บน" },
  { key: "x2", label: "ขวา" },
  { key: "y2", label: "ล่าง" },
];
const button = ui.btnSecondarySm;
const caption = "text-sm text-cp-muted";

type Target = { zone: number; zoom: number | null };
// id กล้องมาจาก URL ตรวจรูปแบบก่อนเอาไปต่อเป็น path ของ API
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const presetText = (preset: CameraPreset) => (preset.name && preset.name !== preset.token ? `${preset.name} (${preset.token})` : preset.token);

function PresetSelect({ id, value, presets, empty, onChange }: { id: string; value: string; presets: CameraPreset[] | null; empty: string; onChange: (value: string) => void }) {
  const t = useT();
  const known = presets?.some((p) => p.token === value);
  return <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="max-w-full">
    <option value="">{empty}</option>
    {value && !known && <option value={value}>{value} {t(presets ? "(ไม่พบในกล้อง)" : "")}</option>}
    {presets?.map((p) => <option key={p.token} value={p.token}>{presetText(p)}</option>)}
  </Select>;
}

// กรอบบนภาพเป็น % ของภาพ (ภาพแสดงเต็มความกว้าง ไม่มีขอบว่าง)
function RectBox({ rect, label, active }: { rect: ZoneRect; label: string; active: boolean }) {
  return <div className={`pointer-events-none absolute border-2 ${active ? "border-cp-late" : "border-[#a9cceb]"}`} style={{ left: `${rect.x1 * 100}%`, top: `${rect.y1 * 100}%`, width: `${(rect.x2 - rect.x1) * 100}%`, height: `${(rect.y2 - rect.y1) * 100}%` }}>
    <span className={`absolute left-0 top-0 px-1.5 text-sm font-semibold text-cp-on-bright ${active ? "bg-cp-late" : "bg-[#a9cceb]"}`}>{label}</span>
  </div>;
}

// หน้าตั้งโซนของกล้องเช็กชื่อ (บอร์ด) cameraId คือ id ของกล้อง front
export function ZoneEditor() {
  const t = useT();
  const { cameraId } = useParams<{ cameraId: string }>();
  const validId = typeof cameraId === "string" && UUID.test(cameraId);
  const base = validId ? `/admin/cameras/${encodeURIComponent(cameraId)}` : null;
  const router = useRouter();
  const [camera, setCamera] = useState<Camera | null>(null);
  const [draft, setDraft] = useState<DraftZones | null>(null);
  const [saved, setSaved] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [presets, setPresets] = useState<PresetList | null>(null);
  const [commands, setCommands] = useState<CommandView[]>([]);
  const [boardError, setBoardError] = useState<string | null>(null);
  // ถามสถานะไม่ได้ชั่วคราว หายเองเมื่อถามรอบถัดไปได้
  const [pollError, setPollError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [moveNote, setMoveNote] = useState(false);
  const [target, setTarget] = useState<Target>({ zone: 0, zoom: null });
  // ภาพนิ่งต่อ preset (object URL อยู่ในเบราว์เซอร์อย่างเดียว)
  const [images, setImages] = useState<Record<string, string>>({});
  const imageUrls = useRef<Record<string, string>>({});
  const tried = useRef(new Set<string>());
  // คำสั่งถ่ายภาพที่รอผล: commandId -> preset
  const shots = useRef(new Map<string, string>());
  const [drag, setDrag] = useState<{ start: Point; end: Point; box: Box; size: Size } | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const refreshRef = useRef<() => void>(() => {});
  // ออกจากหน้าแล้วไม่สร้าง object URL / ไม่ setState ต่อ
  const mounted = useRef(false);

  useEffect(() => {
    if (!base) return;
    let cancelled = false;
    Promise.all([apiFetch<Camera[]>("/admin/cameras"), apiFetch<CameraZones>(`${base}/zones`)])
      .then(([cameras, zones]) => {
        if (cancelled) return;
        setCamera(cameras.find((c) => c.id === cameraId) ?? null);
        setDraft(zones);
        setSaved(JSON.stringify(toZonesBody(zones)));
      })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setLoadError(message); });
    return () => { cancelled = true; };
  }, [base, cameraId, router]);

  // ภาพนิ่งต้องแนบ token เลยดึงเองแล้วทำเป็น object URL
  const loadImage = useCallback(async (preset: string): Promise<boolean> => {
    if (!base) return false;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    try {
      const res = await fetch(`${API_URL}${base}/snapshot?preset=${encodeURIComponent(preset)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" });
      if (!res.ok || !mounted.current) return false;
      const blob = await res.blob();
      if (!mounted.current) return false;
      const url = URL.createObjectURL(blob);
      const old = imageUrls.current[preset];
      imageUrls.current = { ...imageUrls.current, [preset]: url };
      setImages(imageUrls.current);
      if (old) URL.revokeObjectURL(old);
      return true;
    } catch { return false; }
  }, [base]);

  // เปิดโหมดตั้งค่า (บอร์ดถามถี่ขึ้นและอ่านรายการ preset) แล้วถามสถานะทุก 2 วิ เฉพาะตอนหน้านี้เปิดอยู่บนจอ
  useEffect(() => {
    let stop = false;
    let running = false;
    // กด "อ่าน preset ใหม่" ระหว่างที่กำลังถาม ให้ถามซ้ำทันทีที่รอบนี้จบ
    let again = false;
    // 403/404/409 แล้วไม่ถามอีก แม้กลับมาที่แท็บนี้
    let halted = false;
    let until = 0;
    let timer: ReturnType<typeof setInterval> | null = null;
    if (!base) return;
    const pause = () => { if (timer) clearInterval(timer); timer = null; };
    const fail = async (value: unknown) => {
      if (stop) return;
      const message = await handleApiError(value, router);
      setPollError(message);
      // ไม่ใช่กล้องเช็กชื่อ / ไม่พบกล้อง / ไม่มีสิทธิ์ ถามต่อก็ไม่หาย
      if (value instanceof ApiError && [403, 404, 409].includes(value.status)) { halted = true; setStopped(true); pause(); }
    };
    const setup = async () => {
      const result = await apiFetch<{ setupUntil: string }>(`${base}/setup`, { method: "POST" });
      until = Date.parse(result.setupUntil);
    };
    const poll = async (force = false) => {
      if (stop || halted) return;
      if (running) { if (force) again = true; return; }
      running = true;
      try {
        if (force || until - Date.now() < RENEW_BEFORE_MS) await setup();
        const [list, recent] = await Promise.all([apiFetch<PresetList>(`${base}/presets`), apiFetch<CommandView[]>(`${base}/commands`)]);
        if (stop) return;
        setPollError(null);
        setPresets(list);
        setCommands(newestFirst(recent));
        // คำสั่งถ่ายภาพเสร็จแล้วค่อยดึงภาพ
        for (const [id, preset] of shots.current) {
          const status = recent.find((c) => c.id === id)?.status;
          if (status === "queued" || status === "delivered") continue;
          shots.current.delete(id);
          if (status === "done" && !(await loadImage(preset)) && !stop) setDrawError("บอร์ดถ่ายภาพแล้วแต่โหลดภาพไม่ได้ ลองกดถ่ายภาพอีกครั้ง");
        }
      } catch (value) { await fail(value); }
      finally {
        running = false;
        if (again && !stop && !halted) { again = false; void poll(true); }
      }
    };
    const resume = () => {
      if (stop || halted || timer || document.visibilityState !== "visible") return;
      void poll();
      timer = setInterval(() => void poll(), POLL_MS);
    };
    const onVisibility = () => (document.visibilityState === "visible" ? resume() : pause());
    refreshRef.current = () => void poll(true);
    resume();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stop = true; pause(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [base, router, loadImage]);

  // คืนหน่วยความจำของภาพตอนออกจากหน้า
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const url of Object.values(imageUrls.current)) URL.revokeObjectURL(url);
      imageUrls.current = {};
    };
  }, []);

  const zone = draft?.zones[target.zone];
  const wide = zone?.widePreset ?? "";
  // ภาพของ preset นี้อาจยังอยู่ที่ API (ถ่ายไว้ไม่เกิน 5 นาที) ลองดึงครั้งเดียว
  useEffect(() => {
    if (!wide || images[wide] || tried.current.has(wide)) return;
    tried.current.add(wide);
    void loadImage(wide);
  }, [wide, images, loadImage]);

  async function send(type: "goto" | "snapshot", preset: string, force = false): Promise<void> {
    if (!preset || !base) return;
    setBoardError(null);
    try {
      const command = await apiFetch<CommandView>(`${base}/${type}`, { method: "POST", body: JSON.stringify(force ? { preset, force: true } : { preset }) });
      setCommands((current) => [command, ...current.filter((c) => c.id !== command.id)]);
      if (type === "snapshot") shots.current.set(command.id, preset);
      setMoveNote(true);
    } catch (value) {
      if (value instanceof ApiError && value.code === "PATROL_ACTIVE" && !force) {
        const ok = await confirmAction("ตอนนี้กล้องกำลังหมุนเช็กชื่อของคาบที่เรียนอยู่ ถ้าสั่งตอนนี้ การเช็กชื่อจะหยุดชั่วคราวระหว่างที่กล้องไปที่ preset นี้", { title: "กำลังเช็กชื่ออยู่", confirmLabel: "สั่งเลย", danger: true });
        if (ok) return send(type, preset, true);
        setBoardError("ยกเลิกแล้ว กล้องเช็กชื่อต่อตามปกติ");
        return;
      }
      setBoardError(await handleApiError(value, router));
    }
  }

  const update = (fn: (zones: DraftZone[]) => DraftZone[]) => { setSaveError(null); setDraft((current) => current && { ...current, zones: fn(current.zones) }); };
  const updateZone = (i: number, patch: Partial<DraftZone>) => update((zones) => zones.map((z, k) => (k === i ? { ...z, ...patch } : z)));
  const updateZoom = (i: number, j: number, patch: Partial<DraftZoom>) => update((zones) => zones.map((z, k) => (k === i ? { ...z, zooms: z.zooms.map((p, m) => (m === j ? { ...p, ...patch } : p)) } : z)));
  function moveZone(i: number, step: -1 | 1) {
    const to = i + step;
    update((zones) => { const next = [...zones]; [next[i], next[to]] = [next[to], next[i]]; return next; });
    setTarget((t) => (t.zone === i ? { ...t, zone: to } : t.zone === to ? { ...t, zone: i } : t));
  }
  function removeZone(i: number) {
    update((zones) => zones.filter((_, k) => k !== i));
    setTarget((t) => (t.zone === i ? { zone: Math.max(0, i - 1), zoom: null } : t.zone > i ? { ...t, zone: t.zone - 1 } : t));
  }
  function removeZoom(i: number, j: number) {
    update((zones) => zones.map((z, k) => (k === i ? { ...z, zooms: z.zooms.filter((_, m) => m !== j) } : z)));
    setTarget((t) => (t.zone !== i || t.zoom === null ? t : t.zoom === j ? { zone: i, zoom: null } : t.zoom > j ? { zone: i, zoom: t.zoom - 1 } : t));
  }
  function addZoom(i: number) {
    const j = draft?.zones[i]?.zooms.length ?? 0;
    update((zones) => zones.map((z, k) => (k === i ? { ...z, zooms: [...z.zooms, { name: "", preset: "", rect: null }] } : z)));
    setTarget({ zone: i, zoom: j });
  }
  function setRectField(i: number, j: number, zoom: DraftZoom, key: keyof ZoneRect, value: number) {
    updateZoom(i, j, { rect: { ...(zoom.rect ?? { x1: 0, y1: 0, x2: 1, y2: 1 }), [key]: value } });
  }

  async function save() {
    if (!draft || !base) return;
    const problem = zonesProblem(draft);
    if (problem) { setSaveError(problem); return; }
    setSaving(true); setSaveError(null);
    try {
      const next = await apiFetch<CameraZones>(`${base}/zones`, { method: "PUT", body: JSON.stringify(toZonesBody(draft)) });
      setDraft(next);
      setSaved(JSON.stringify(toZonesBody(next)));
      notify("บันทึกโซนแล้ว");
    } catch (value) { setSaveError(await handleApiError(value, router)); }
    finally { setSaving(false); }
  }

  // ลากบนภาพมุมกว้างเพื่อวาดกรอบของซูมที่เลือก จำตำแหน่งและขนาดจริงของภาพไว้ตอนเริ่มลาก
  const pointOf = (e: PointerEvent<HTMLDivElement>): Point => ({ x: e.clientX, y: e.clientY });
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const img = imgRef.current;
    if (e.button !== 0 || !img) return;
    if (target.zoom === null) { setDrawError("เลือกซูมที่จะวาดก่อน (ปุ่ม “วาดกรอบ”)"); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = img.getBoundingClientRect();
    setDrawError(null);
    setDrag({ start: pointOf(e), end: pointOf(e), box: { left: b.left, top: b.top, width: b.width, height: b.height }, size: { width: img.naturalWidth, height: img.naturalHeight } });
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) { if (drag) setDrag({ ...drag, end: pointOf(e) }); }
  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!drag || target.zoom === null) { setDrag(null); return; }
    const rect = rectFromDrag(drag.start, pointOf(e), drag.box, drag.size);
    setDrag(null);
    if (!rect) { setDrawError("กรอบเล็กเกินไป ลากให้ใหญ่ขึ้น"); return; }
    updateZoom(target.zone, target.zoom, { rect });
  }
  const dragStart = drag && toImagePoint(drag.start, drag.box, drag.size);
  const dragEnd = drag && toImagePoint(drag.end, drag.box, drag.size);
  const preview: ZoneRect | null = dragStart && dragEnd ? { x1: Math.min(dragStart.x, dragEnd.x), y1: Math.min(dragStart.y, dragEnd.y), x2: Math.max(dragStart.x, dragEnd.x), y2: Math.max(dragStart.y, dragEnd.y) } : null;

  const list = presets?.presets ?? null;
  // commands เรียงล่าสุดก่อนแล้ว (newestFirst ตอนรับจาก API)
  const presetJob = latestOf(commands, "presets");
  const moves = commands.filter((c) => c.type !== "presets").slice(0, 6);
  const presetName = (token: string | null) => (token ? (list?.find((p) => p.token === token)?.name || token) : "");
  const dirty = draft !== null && JSON.stringify(toZonesBody(draft)) !== saved;
  const waitingShot = commands.some((c) => c.type === "snapshot" && c.preset === wide && (c.status === "queued" || c.status === "delivered"));
  const zoomName = zone && target.zoom !== null ? zone.zooms[target.zoom]?.name || t(`ซูม ${target.zoom + 1}`) : null;

  let presetState: { text: string; tone: "wait" | "bad" | "ok" };
  if (presetJob?.status === "expired") presetState = { text: t("บอร์ดไม่ตอบ (คำสั่งหมดเวลา) ตรวจว่าบอร์ดเปิดอยู่และต่อเน็ตได้"), tone: "bad" };
  else if (presetJob?.status === "error") presetState = { text: t(`บอร์ดอ่านรายการ preset ไม่ได้: ${presetJob.error ?? t("ไม่ทราบสาเหตุ")}`), tone: "bad" };
  else if (list === null) presetState = { text: t("รอบอร์ดตอบ..."), tone: "wait" };
  else if (!list.length) presetState = { text: t("กล้องยังไม่มี preset ตั้งในหน้าเว็บของกล้องก่อน"), tone: "bad" };
  else presetState = { text: t(`preset จากกล้อง ${list.length} รายการ${presets?.reportedAt ? t(` อัปเดต ${new Date(presets.reportedAt).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok" })}`) : ""}${presetJob && presetJob.status !== "done" ? t(" กำลังอ่านใหม่...") : ""}`), tone: "ok" };

  if (!validId) return <>
    <header className="cp-band">
      <Link href="/admin/cameras" className={ui.backLink}><Icon name="left" className="size-4" />{t("กล้องประจำห้อง")}</Link>
      <h1>{t("ตั้งโซนกล้อง")}</h1>
    </header>
    <p role="alert">{t("ไม่พบกล้อง")}</p>
  </>;

  return <>
    <header className="cp-band">
      <Link href="/admin/cameras" className={ui.backLink}><Icon name="left" className="size-4" />{t("กล้องประจำห้อง")}</Link>
      <h1>{t(`ตั้งโซน${camera ? ` ${roomLabel(camera.roomName)}` : ""}`)}</h1>
      <p className="text-cp-on-band">{t("กล้องหมุนตามลำดับโซน แต่ละโซนมีมุมกว้าง 1 จุดและซูมได้หลายจุด")}</p>
    </header>
    {loadError && <LoadError message={loadError} />}
    {!draft ? !loadError && <ZonesSkeleton /> : <>
      <div className="flex flex-wrap items-center gap-3 rounded-[18px] bg-cp-surface px-5 py-3 shadow-cp-card" aria-live="polite">
        <span className={presetState.tone === "bad" ? "text-cp-danger" : presetState.tone === "wait" ? "text-cp-warning" : "text-cp-ink"}>{t(presetState.text)}</span>
        <button type="button" onClick={() => refreshRef.current()} disabled={stopped} className={button}>{t("อ่าน preset ใหม่")}</button>
        {(boardError ?? pollError) && <span role="alert" className="text-cp-danger">{t((boardError ?? pollError)!)}</span>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 rounded-[18px] bg-cp-surface p-5 shadow-cp-card">
            <label htmlFor="rest-preset" className="text-sm font-medium">{t("preset พัก")}</label>
            <PresetSelect id="rest-preset" value={draft.restPreset ?? ""} presets={list} empty={t("ไม่ตั้ง")} onChange={(value) => { setSaveError(null); setDraft({ ...draft, restPreset: value || null }); }} />
            <button type="button" disabled={!draft.restPreset} onClick={() => void send("goto", draft.restPreset ?? "")} className={button}>{t("ไปที่นี่")}</button>
            <p className="w-full text-sm text-cp-muted">{t("กล้องอยู่ที่นี่นอกช่วงเช็กชื่อและหลังจบคาบ")}</p>
          </div>

          <h2>{t("โซน (ลำดับการหมุน)")}</h2>
          {!draft.zones.length && <p className={caption}>{t("ยังไม่มีโซน กล้องจะเช็กชื่อจากมุมเดียวเหมือนเดิม")}</p>}
          <ol className="space-y-3">{draft.zones.map((z, i) => {
            const selected = target.zone === i;
            return <li key={i} className={`space-y-3 rounded-[18px] bg-cp-surface p-5 shadow-cp-card ${selected ? "ring-2 ring-[#a9cceb]" : ""}`}>
              <div className="flex flex-wrap items-end gap-2">
                <span className="pb-1.5 font-semibold">{i + 1}.</span>
                <div className="flex flex-col"><label htmlFor={`zone-${i}-name`} className={caption}>{t("ชื่อโซน")}</label>
                  <input id={`zone-${i}-name`} value={z.name} maxLength={MAX_NAME} onChange={(e) => updateZone(i, { name: e.target.value })} className="w-40" /></div>
                <div className="flex flex-col"><label htmlFor={`zone-${i}-wide`} className={caption}>{t("มุมกว้าง")}</label>
                  <PresetSelect id={`zone-${i}-wide`} value={z.widePreset} presets={list} empty={t("เลือก preset")} onChange={(value) => updateZone(i, { widePreset: value })} /></div>
                <button type="button" disabled={!z.widePreset} onClick={() => void send("goto", z.widePreset)} className={button}>{t("ไปที่นี่")}</button>
                <button type="button" disabled={!z.widePreset} onClick={() => { setTarget({ zone: i, zoom: null }); void send("snapshot", z.widePreset); }} className={button}>{t("ถ่ายภาพ")}</button>
                <button type="button" aria-pressed={selected} onClick={() => setTarget({ zone: i, zoom: null })} className={button}>{t(selected ? "กำลังดูภาพ" : "ดูภาพ")}</button>
              </div>
              <div className="flex flex-wrap gap-2 text-sm">
                <button type="button" disabled={i === 0} onClick={() => moveZone(i, -1)} className={button} aria-label={t(`เลื่อนโซน ${i + 1} ขึ้น`)}>{t("เลื่อนขึ้น")}</button>
                <button type="button" disabled={i === draft.zones.length - 1} onClick={() => moveZone(i, 1)} className={button} aria-label={t(`เลื่อนโซน ${i + 1} ลง`)}>{t("เลื่อนลง")}</button>
                <button type="button" onClick={() => removeZone(i)} className={ui.link} data-tone="quiet">{t("ลบโซน")}</button>
              </div>

              {z.zooms.length > 0 && <ul className="space-y-2 border-t pt-2">{z.zooms.map((p, j) => {
                const drawing = selected && target.zoom === j;
                const problem = p.rect ? rectProblem(p.rect) : null;
                return <li key={j} className={`space-y-2 rounded-xl p-3 ${drawing ? "bg-cp-warning-bg" : "bg-cp-bg"}`}>
                  <div className="flex flex-wrap items-end gap-2">
                    <span className="pb-1.5 text-sm text-cp-muted">{t(`ซูม ${j + 1}`)}</span>
                    <div className="flex flex-col"><label htmlFor={`zoom-${i}-${j}-name`} className={caption}>{t("ชื่อ")}</label>
                      <input id={`zoom-${i}-${j}-name`} value={p.name} maxLength={MAX_NAME} onChange={(e) => updateZoom(i, j, { name: e.target.value })} className="w-36" /></div>
                    <div className="flex flex-col"><label htmlFor={`zoom-${i}-${j}-preset`} className={caption}>{t("preset ซูม")}</label>
                      <PresetSelect id={`zoom-${i}-${j}-preset`} value={p.preset} presets={list} empty={t("เลือก preset")} onChange={(value) => updateZoom(i, j, { preset: value })} /></div>
                    <button type="button" disabled={!p.preset} onClick={() => void send("goto", p.preset)} className={button}>{t("ไปที่นี่")}</button>
                    <button type="button" aria-pressed={drawing} onClick={() => setTarget({ zone: i, zoom: drawing ? null : j })} className={button}>{t(drawing ? "กำลังวาด" : "วาดกรอบ")}</button>
                    <button type="button" onClick={() => removeZoom(i, j)} className={ui.link} data-tone="quiet" aria-label={t(`ลบซูม ${j + 1} ของโซน ${i + 1}`)}>{t("ลบ")}</button>
                  </div>
                  <fieldset className="flex flex-wrap items-center gap-2 text-sm">
                    <legend className="sr-only">{t(`กรอบของซูม ${j + 1} (0-1)`)}</legend>
                    <span className={caption}>{t(p.rect ? "กรอบ (0-1)" : "ยังไม่มีกรอบ ลากบนภาพหรือพิมพ์ค่า")}</span>
                    {RECT_FIELDS.map((f) => <label key={f.key} className="flex items-center gap-1 text-sm text-cp-muted">{t(f.label)}
                      <NumberInput min={0} max={1} step={0.01} value={p.rect && Number.isFinite(p.rect[f.key]) ? p.rect[f.key] : ""} aria-invalid={problem !== null} onChange={(e) => setRectField(i, j, p, f.key, e.target.valueAsNumber)} className="!w-32" /></label>)}
                    {problem && <span className="text-xs text-cp-danger">{t(problem)}</span>}
                  </fieldset>
                </li>;
              })}</ul>}
              <button type="button" disabled={z.zooms.length >= MAX_ZOOMS} onClick={() => addZoom(i)} className={button}>{t("เพิ่มซูม")}</button>
            </li>;
          })}</ol>
          <button type="button" disabled={draft.zones.length >= MAX_ZONES} onClick={() => { update((zones) => [...zones, { name: "", widePreset: "", zooms: [] }]); setTarget({ zone: draft.zones.length, zoom: null }); }} className={button}>{t("เพิ่มโซน")}</button>
          {draft.zones.length >= MAX_ZONES && <p className={caption}>{t(`ตั้งได้ไม่เกิน ${MAX_ZONES} โซน`)}</p>}

          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} className={ui.btnPrimary}>{t(saving ? "กำลังบันทึก..." : "บันทึก")}</button>
            {dirty && !saving && <span className="text-sm text-cp-warning">{t("ยังไม่ได้บันทึก")}</span>}
            {saveError && <p role="alert" className="w-full text-sm text-cp-danger">{t(saveError)}</p>}
          </div>
        </div>

        <div className="space-y-3 self-start lg:sticky lg:top-4">
          <div className={ui.surface}>
            <h2>{t(`ภาพมุมกว้าง${zone ? ` ${zone.name || t(`โซน ${target.zone + 1}`)}` : ""}`)}</h2>
            <p className="mb-2 text-sm text-cp-muted">{t(zoomName ? `ลากบนภาพเพื่อวาดกรอบของ “${zoomName}”` : "กด “วาดกรอบ” ที่ซูม แล้วลากบนภาพ")}</p>
            {!zone ? <p className={caption}>{t("เพิ่มโซนก่อน")}</p>
              : !wide ? <p className={caption}>{t("เลือก preset มุมกว้างของโซนนี้ก่อน")}</p>
              : images[wide] ? <div className="relative w-full touch-none select-none" style={{ cursor: target.zoom === null ? "default" : "crosshair" }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setDrag(null)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- ภาพจาก object URL ชั่วคราว */}
                  <img ref={imgRef} src={images[wide]} alt={t(`ภาพนิ่งจากกล้องที่ preset ${presetName(wide)}`)} draggable={false} className="block h-auto w-full rounded" />
                  {zone.zooms.map((p, j) => p.rect && !rectProblem(p.rect) && <RectBox key={j} rect={p.rect} label={p.name || t(`ซูม ${j + 1}`)} active={target.zoom === j} />)}
                  {preview && <div className="pointer-events-none absolute border-2 border-dashed border-cp-late" style={{ left: `${preview.x1 * 100}%`, top: `${preview.y1 * 100}%`, width: `${(preview.x2 - preview.x1) * 100}%`, height: `${(preview.y2 - preview.y1) * 100}%` }} />}
                </div>
              : <p className={caption}>{t(waitingShot ? "รอภาพจากบอร์ด..." : "ยังไม่มีภาพ กด “ถ่ายภาพ” ที่มุมกว้างของโซนนี้")}</p>}
            {waitingShot && images[wide] && <p className="mt-1 text-sm text-cp-muted">{t("กำลังถ่ายภาพใหม่...")}</p>}
            {drawError && <p role="alert" className="mt-1 text-sm text-cp-danger">{t(drawError)}</p>}
            <p className="mt-2 text-sm text-cp-muted">{t("ภาพนิ่งมีหน้าคน เก็บที่เซิร์ฟเวอร์ไม่เกิน 5 นาทีและไม่บันทึกลงดิสก์")}</p>
          </div>

          <div className={ui.surface} aria-live="polite">
            <h2>{t("คำสั่งล่าสุด")}</h2>
            {!moves.length ? <p className={caption}>{t("ยังไม่ได้สั่งกล้อง")}</p>
              : <ul className="divide-y divide-cp-border">{moves.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>{t(TYPE_TEXT[c.type])} {presetName(c.preset)}</span>
                  <span className={c.status === "error" || c.status === "expired" ? "text-cp-danger" : c.status === "done" ? "text-cp-success" : "text-cp-warning"}>{t(STATUS_TEXT[c.status])}{c.status === "error" && c.error ? `: ${t(c.error)}` : ""}</span>
                </li>)}</ul>}
            {moveNote && <p className="mt-2 text-sm text-cp-muted">{t("ถ้ามีคาบอยู่ กล้องจะหมุนกลับไปตามรอบเองในจังหวะถัดไป (ช่วงพักกลับไปที่ preset พัก)")}</p>}
          </div>
        </div>
      </div>
    </>}
  </>;
}

function ZonesSkeleton() {
  const t = useT();
  const field = <Bone className="h-11 w-40 !rounded-xl" />;
  return (
    <Skeleton className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3 rounded-[18px] bg-cp-surface px-5 py-3 shadow-cp-card"><TextBone className="w-40" /><button type="button" disabled className={button}>{t("อ่าน preset ใหม่")}</button></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 rounded-[18px] bg-cp-surface p-5 shadow-cp-card">
            <span className="text-sm font-medium">{t("preset พัก")}</span>{field}<button type="button" disabled className={button}>{t("ไปที่นี่")}</button>
            <p className="w-full text-sm text-cp-muted">{t("กล้องอยู่ที่นี่นอกช่วงเช็กชื่อและหลังจบคาบ")}</p>
          </div>
          <h2>{t("โซน (ลำดับการหมุน)")}</h2>
          <div className="space-y-3 rounded-[18px] bg-cp-surface p-5 shadow-cp-card">
            <div className="flex flex-wrap items-end gap-2">
              <span className="pb-1.5 font-semibold">1.</span>
              <div className="flex flex-col"><span className={caption}>{t("ชื่อโซน")}</span>{field}</div>
              <div className="flex flex-col"><span className={caption}>{t("มุมกว้าง")}</span>{field}</div>
            </div>
            <div className="flex flex-wrap gap-2">{[t("ไปที่นี่"), t("ถ่ายภาพ"), t("ดูภาพ")].map((label) => <button key={label} type="button" disabled className={button}>{label}</button>)}</div>
          </div>
        </div>
        <div className={`${ui.surface} self-start`}>
          <h2>{t("ภาพมุมกว้าง")}</h2>
          <p className="mt-2 mb-2 text-sm"><TextBone className="w-64" /></p>
          <Bone className="aspect-video !rounded" />
        </div>
      </div>
    </Skeleton>
  );
}
