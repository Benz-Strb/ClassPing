"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { newRoomNames, readRoomNames } from "@/lib/room-import";
import type { Room } from "@/lib/types";
import { ui } from "@/lib/ui";

export function RoomImport({ rooms, onAdded }: { rooms: Room[]; onAdded: (added: Room[]) => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const pending = newRoomNames(names, rooms);
  const skipped = names.length - pending.length;

  function clear() {
    setNames([]);
    setError(null);
    setStatus("");
    if (input.current) input.current.value = "";
  }

  async function preview(file: File) {
    setNames([]);
    setStatus("");
    setError(null);
    if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      setError("เลือกไฟล์ .xlsx ขนาดไม่เกิน 5 MB");
      return;
    }
    setBusy("read");
    try {
      const { default: read } = await import("read-excel-file/browser");
      const sheets = await read(file);
      const sheet = sheets.find(item => item.sheet.trim() === "เลขห้อง") ?? sheets[0];
      try {
        setNames(readRoomNames(sheet?.data ?? []));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "ตรวจสอบข้อมูลเลขห้อง");
      }
    } catch {
      setError("เปิดไฟล์ Excel ไม่ได้ กรุณาตรวจไฟล์แล้วเลือกใหม่");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (busy || !pending.length) return;
    setBusy("save");
    setError(null);
    try {
      const result = await apiFetch<{ added: Room[]; skipped: number }>("/admin/rooms/import", {
        method: "POST", body: JSON.stringify({ names: pending }),
      });
      onAdded(result.added);
      clear();
      setStatus(`เพิ่มแล้ว ${result.added.length} ห้อง · ข้าม ${skipped + result.skipped} รายการ`);
    } catch (cause) {
      setError(await handleApiError(cause, router));
    } finally {
      setBusy(null);
    }
  }

  return <section className={`${ui.surface} min-w-0 space-y-3`} aria-label="นำเข้าห้องเรียน">
    <h3 className="text-lg font-semibold text-cp-ink">นำเข้าห้องเรียนจาก Excel</h3>
    <p className="text-sm text-cp-muted">ใช้คอลัมน์ “เลขห้อง” ในไฟล์ .xlsx ขนาดไม่เกิน 5 MB ระบบจะข้ามห้องที่มีอยู่แล้ว</p>
    <label className={ui.fieldLabel}>ไฟล์เลขห้อง
      <input ref={input} type="file" className="min-w-0 w-full text-sm" accept=".xlsx" disabled={!!busy}
        onChange={event => { const file = event.target.files?.[0]; if (file) void preview(file); else clear(); }} />
    </label>
    {busy === "read" && <p role="status">กำลังอ่านไฟล์…</p>}
    {error && <p role="alert">{error}</p>}
    {status && <p role="status" className={ui.feedback}>{status}</p>}
    {names.length > 0 && <>
      <p role="status" className="text-sm font-medium text-cp-action">เพิ่มได้ {pending.length} ห้อง · ข้าม {skipped} รายการ</p>
      {pending.length > 0 && <ul tabIndex={0} aria-label="เลขห้องที่จะเพิ่ม" className="grid max-h-48 grid-cols-3 gap-2 overflow-auto rounded-xl bg-cp-bg p-3">
        {pending.map(name => <li key={name} className="break-all text-center text-sm font-medium">{name}</li>)}
      </ul>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ui.btnPrimary} disabled={!!busy || !pending.length} onClick={save}>
          {busy === "save" ? "กำลังนำเข้า…" : `ยืนยันเพิ่ม ${pending.length} ห้อง`}
        </button>
        <button type="button" className={ui.btnSecondary} disabled={!!busy} onClick={clear}>ยกเลิก</button>
      </div>
    </>}
  </section>;
}
