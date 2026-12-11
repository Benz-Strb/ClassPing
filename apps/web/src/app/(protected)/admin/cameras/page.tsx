"use client";

import { confirmAction } from "@/components/notifications";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { Camera, CameraKind, CameraToken, ConvertedCamera } from "@/lib/admin";
import type { Room } from "@/lib/types";

export default function AdminCamerasPage() {
  const router = useRouter();
  const [data, setData] = useState<{ rooms: Room[]; cameras: Camera[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<CameraToken | null>(null);
  const [status, setStatus] = useState("");
  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch<Room[]>("/admin/rooms"), apiFetch<Camera[]>("/admin/cameras")])
      .then(([rooms, cameras]) => { if (!cancelled) setData({ rooms, cameras }); })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setError(message); });
    return () => { cancelled = true; };
  }, [router]);

  const kindLabel: Record<CameraKind, string> = { front: "หน้าห้อง", door: "ประตู", overview: "ภาพรวม" };

  async function issue(room: Room, kind: CameraKind) {
    const label = kindLabel[kind];
    const existing = data?.cameras.find((camera) => camera.roomId === room.id && camera.kind === kind);
    if (!(await confirmAction(existing?.hasToken
      ? `ออก token ใหม่สำหรับกล้อง${label} ${room.name}? token เดิมจะใช้ไม่ได้ ต้องอัปเดตที่กล้องด้วย`
      : `ออก token กล้อง${label}สำหรับ ${room.name}?`))) return;
    setBusy(true); setError(null); setStatus(""); setSecret(null);
    try {
      const token = await apiFetch<CameraToken>(`/admin/cameras/${room.id}/token`, { method: "POST", body: JSON.stringify({ kind }) });
      setSecret(token);
      setData((current) => current && ({ ...current, cameras: [
        ...current.cameras.filter((camera) => camera.roomId !== room.id || camera.kind !== kind),
        { id: token.cameraId, roomId: room.id, roomName: room.name, kind, lastSeenAt: existing?.lastSeenAt ?? null, hasToken: true },
      ] }));
      setStatus(`ออก token กล้อง${label}สำหรับ ${room.name} แล้ว`);
    } catch (value) { setError(await handleApiError(value, router)); }
    finally { setBusy(false); }
  }
  async function convert(room: Room) {
    if (!(await confirmAction(`เปลี่ยนกล้องหน้าห้องของ ${room.name} เป็นกล้องภาพรวม? กล้องเดิมจะส่งแค่ภาพสดและไม่เช็คชื่ออีก ต้องนำ token หน้าห้องใหม่ไปใส่ที่บอร์ด`))) return;
    setBusy(true); setError(null); setStatus(""); setSecret(null);
    try {
      const result = await apiFetch<ConvertedCamera>(`/admin/cameras/${room.id}/convert-to-overview`, { method: "POST" });
      setSecret(result);
      setData((current) => current && ({ ...current, cameras: [
        ...current.cameras.filter((camera) => camera.roomId !== room.id || camera.kind === "door"),
        { id: result.overviewCameraId, roomId: room.id, roomName: room.name, kind: "overview", lastSeenAt: current.cameras.find((camera) => camera.id === result.overviewCameraId)?.lastSeenAt ?? null, hasToken: true },
        { id: result.cameraId, roomId: room.id, roomName: room.name, kind: "front", lastSeenAt: null, hasToken: true },
      ] }));
      setStatus(`เปลี่ยนกล้องของ ${room.name} เป็นภาพรวมแล้ว นำ token หน้าห้องใหม่ไปใส่ที่บอร์ด`);
    } catch (value) { setError(await handleApiError(value, router)); }
    finally { setBusy(false); }
  }
  async function copyToken() {
    if (!secret) return;
    try { await navigator.clipboard.writeText(secret.token); setStatus("คัดลอก token แล้ว"); }
    catch { setError("คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกและคัดลอก token เอง"); }
  }

  return <section className="space-y-5 cp-enter" aria-labelledby="cameras-title">
    <div className={ui.pageHeader}>
      <div>
        <h2 id="cameras-title">กล้องประจำห้อง</h2>
        <p className="mt-1 text-sm text-cp-muted">ตรวจการติดต่อของกล้องและออก token กล้องหน้าห้อง กล้องประตู และกล้องภาพรวม</p>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status" className={badgeClass("success")}>{status}</p>}
    {secret && <div className="space-y-3 rounded-2xl border border-cp-warning-border bg-cp-warning-bg p-5 shadow-cp-sm" aria-label="token ที่ออกใหม่">
      <p className="font-semibold text-cp-warning">เก็บ token นี้ไว้ที่กล้องก่อนปิด แสดงเฉพาะครั้งนี้</p>
      <p className="text-sm text-cp-ink">รหัสห้อง: <span className="font-mono">{secret.roomId}</span></p>
      <label htmlFor="camera-token" className="block text-sm font-medium text-cp-ink">Token</label>
      <input id="camera-token" readOnly value={secret.token} onFocus={(event) => event.target.select()} className="w-full font-mono text-sm" />
      <div className="flex flex-wrap gap-2.5">
        <button onClick={copyToken} className="action-filled rounded-lg px-4 py-2 text-sm">คัดลอก token</button>
        <button onClick={() => { setSecret(null); setStatus(""); }} className={ui.btnSecondary}>ปิดและซ่อน token</button>
      </div>
    </div>}
    {!data ? !error && <p role="status" className={ui.feedback}>กำลังโหลดกล้อง...</p> : !data.rooms.length ? <p className={ui.feedback}>ยังไม่มีห้องเรียน <Link href="/admin/rooms" className="font-medium text-cp-action-hover underline">เพิ่มห้องเรียน</Link></p> :
      <ul className="divide-y divide-cp-border overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">{data.rooms.map((room) => {
        const cameras = data.cameras.filter((camera) => camera.roomId === room.id);
        const front = cameras.find((camera) => camera.kind === "front");
        const door = cameras.find((camera) => camera.kind === "door");
        const overview = cameras.find((camera) => camera.kind === "overview");
        return <li key={room.id} className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-cp-surface-subtle">
          <div className="space-y-1.5">
            <h3 className="text-base font-semibold text-cp-ink">{room.name}</h3>
            {!cameras.length && <p className="text-sm text-cp-muted">ยังไม่มีกล้อง</p>}
            {cameras.map((camera) => (
              <div key={camera.id} className="flex flex-wrap items-center gap-2 text-sm text-cp-muted">
                <span className="font-medium text-cp-ink">{kindLabel[camera.kind]}</span>
                <span className={badgeClass(camera.hasToken ? "success" : "neutral")}>
                  {camera.hasToken ? "มี token" : "ยังไม่มี token"}
                </span>
                <span>· ติดต่อครั้งล่าสุด: {camera.lastSeenAt ? new Date(camera.lastSeenAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }) : "ยังไม่เคยติดต่อ"}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => issue(room, "front")} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>{busy ? "กำลังออก token..." : front?.hasToken ? "ออก token หน้าห้องใหม่" : "ออก token หน้าห้อง"}</button>
            <button disabled={busy} onClick={() => issue(room, "door")} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>{busy ? "กำลังออก token..." : door?.hasToken ? "ออก token ประตูใหม่" : "ออก token ประตู"}</button>
            <button disabled={busy} onClick={() => issue(room, "overview")} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>{busy ? "กำลังออก token..." : overview?.hasToken ? "ออก token ภาพรวมใหม่" : "ออก token ภาพรวม"}</button>
            {front && !overview && <button disabled={busy} onClick={() => convert(room)} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>เปลี่ยนกล้องหน้าห้องเป็นภาพรวม</button>}
            {front && overview && <Link href={`/admin/cameras/${front.id}/zones`} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>ตั้งโซนกล้องเช็คชื่อ</Link>}
          </div>
        </li>;
      })}</ul>}
  </section>;
}
