"use client";

import { useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { useT } from "@/lib/i18n";
import { sheetText, studentList, tidyPaste } from "@/lib/student-list";
import type { AddStudentsResult } from "@/lib/types";
import { ui } from "@/lib/ui";
import { FileInput } from "./controls";
import { Dialog } from "./dialog";
import { notify } from "./notifications";

const MAX_BYTES = 5 * 1024 * 1024;
const SHOWN = 5;

interface Props {
  courseId: string;
  // รหัสที่อยู่ในวิชาแล้ว
  enrolled: string[];
  onClose: () => void;
  onAdded: () => void;
}

export function AddStudents({ open, ...props }: Props & { open: boolean }) {
  const t = useT();
  const [saving, setSaving] = useState(false);
  const close = () => { if (!saving) props.onClose(); };
  // ฟอร์มถูกถอดออกหลังปิดหน้าต่าง เปิดใหม่จึงว่างเสมอ
  return (
    <Dialog open={open} title={t("เพิ่มนักศึกษา")} onClose={close}>
      <AddForm {...props} onClose={close} saving={saving} setSaving={setSaving} />
    </Dialog>
  );
}

function AddForm({ courseId, enrolled, onClose, onAdded, saving, setSaving }: Props & { saving: boolean; setSaving: (value: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { students, unread } = studentList(text);
  const added = new Set(enrolled);
  const fresh = students.filter((student) => !added.has(student.code));
  const already = students.length - fresh.length;

  function change(value: string) {
    setText(value);
    setError(null);
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const copied = event.clipboardData.getData("text/plain");
    const tidy = tidyPaste(copied);
    if (tidy === copied) return;
    event.preventDefault();
    const { currentTarget: box } = event;
    const start = box.selectionStart;
    const joined = start > 0 && box.value[start - 1] !== "\n";
    box.setRangeText(`${joined ? "\n" : ""}${tidy}`, start, box.selectionEnd, "end");
    change(box.value);
  }

  async function read(file: File) {
    setFileName(file.name);
    setError(null);
    if (!/\.xlsx$/i.test(file.name) || file.size > MAX_BYTES) return setError("เลือกไฟล์ .xlsx ขนาดไม่เกิน 5 MB");
    setReading(true);
    try {
      const { default: readWorkbook } = await import("read-excel-file/browser");
      const found = sheetText(await readWorkbook(file));
      if (found) setText((current) => [current.trimEnd(), found].filter(Boolean).join("\n"));
      else setError("ไม่พบรหัสนักศึกษาในไฟล์นี้");
    } catch {
      setError("เปิดไฟล์ Excel ไม่ได้ กรุณาตรวจไฟล์แล้วเลือกใหม่");
    } finally {
      setReading(false);
      // เลือกไฟล์เดิมที่แก้แล้วซ้ำได้
      if (input.current) input.current.value = "";
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const result = await apiFetch<AddStudentsResult>(`/courses/${courseId}/students`, {
        method: "POST", body: JSON.stringify({ codes: fresh.map((student) => student.code).join("\n") }),
      });
      notify(`เพิ่มแล้ว ${result.added.length} คน`);
      onAdded();
      // เหลือรหัสที่ผิดไว้ในช่อง ให้แก้ต่อได้เลย
      const wrong = [...unread, ...result.invalid];
      setText(wrong.join("\n"));
      setFileName(null);
      if (!wrong.length) onClose();
    } catch (cause) {
      setError(await handleApiError(cause, router));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={add} className="grid gap-4">
      <label className={ui.fieldLabel}>
        {t("รายชื่อนักศึกษา")}
        <textarea rows={8} value={text} disabled={saving} onChange={(event) => change(event.target.value)} onPaste={paste} placeholder={"66000001\n66000002"} />
        <span className="text-sm font-normal text-cp-muted">{t("วางจาก Excel ได้ทั้งตาราง หรือพิมพ์รหัสบรรทัดละคน")}</span>
      </label>
      <FileInput ref={input} aria-label={t("ไฟล์รายชื่อนักศึกษา")} fileName={fileName} hint={t(".xlsx ไม่เกิน 5 MB")} accept=".xlsx" disabled={saving || reading}
        onChange={(event) => { const file = event.target.files?.[0]; if (file) void read(file); }} />
      {(reading || already > 0) && <p role="status" className="text-cp-muted">{t(reading ? "กำลังอ่านไฟล์..." : `อยู่ในวิชาแล้ว ${already} คน`)}</p>}
      {unread.length > 0 && (
        <p className="text-cp-warning [overflow-wrap:anywhere]">
          {t(`รหัสไม่ใช่ 8 หลัก ${unread.length} รายการ: ${unread.slice(0, SHOWN).join(", ")}${unread.length > SHOWN ? "…" : ""}`)}
        </p>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2.5">
        <button type="button" className={ui.btnSecondary} disabled={saving} onClick={onClose}>{t("ยกเลิก")}</button>
        <button className={ui.btnPrimary} disabled={saving || reading || !fresh.length}>{t(saving ? "กำลังเพิ่ม..." : fresh.length ? `เพิ่ม ${fresh.length} คน` : "เพิ่ม")}</button>
      </div>
    </form>
  );
}
