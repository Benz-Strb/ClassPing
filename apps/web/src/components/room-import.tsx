"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { newRoomNames, readRoomNames } from "@/lib/room-import";
import type { Room } from "@/lib/types";
import { ui } from "@/lib/ui";
import { FileInput } from "./controls";
import { useT } from "@/lib/i18n";

export function RoomImport({ rooms, onAdded }: { rooms: Room[]; onAdded: (added: Room[]) => void }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const pending = newRoomNames(names, rooms);
  const skipped = names.length - pending.length;

  function clear() {
    setNames([]);
    setError(null);
    setStatus("");
    setFileName(null);
    if (input.current) input.current.value = "";
  }

  async function preview(file: File) {
    setNames([]);
    setStatus("");
    setError(null);
    setFileName(file.name);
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

  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-cp-muted">{t("ใช้คอลัมน์ “เลขห้อง” ห้องที่มีอยู่แล้วจะข้ามให้")}</p>
      <FileInput ref={input} aria-label={t("ไฟล์เลขห้อง")} fileName={fileName} hint={t(".xlsx ไม่เกิน 5 MB")} accept=".xlsx" disabled={!!busy}
        onChange={event => { const file = event.target.files?.[0]; if (file) void preview(file); else clear(); }} />
      {busy === "read" && <p role="status">{t("กำลังอ่านไฟล์...")}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {status && <p role="status">{t(status)}</p>}
      {names.length > 0 && (
        <>
          <p role="status">{t(`เพิ่มได้ ${pending.length} ห้อง ข้าม ${skipped} รายการ`)}</p>
          {pending.length > 0 && (
            <ul tabIndex={0} aria-label={t("เลขห้องที่จะเพิ่ม")} className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2 overflow-auto rounded-xl bg-cp-bg p-3">
              {pending.map(name => <li key={name} className="text-center font-medium break-all">{name}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" className={ui.btnSecondary} disabled={!!busy} onClick={clear}>{t("ยกเลิก")}</button>
            <button type="button" className={ui.btnPrimary} disabled={!!busy || !pending.length} onClick={save}>
              {t(busy === "save" ? "กำลังนำเข้า..." : `ยืนยันเพิ่ม ${pending.length} ห้อง`)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
