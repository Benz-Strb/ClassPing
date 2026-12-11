"use client";

import { confirmAction } from "@/components/notifications";

import { useState } from "react";
import type { AttendanceRow } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { Photo } from "./photo";

export type ReviewAction =
  | { action: "confirm" }
  | { action: "reject" }
  | { action: "reassign"; toCode: string; backAt?: string };

// เลือกนักศึกษาที่ถูกต้อง รอบนอกห้องใส่เวลากลับได้ด้วย (ถ้าไม่ใส่ backAtFor จะไม่มีช่องเวลา)
export function ReassignForm({
  candidates,
  busy,
  backAtFor,
  onSubmit,
  onCancel,
}: {
  candidates: AttendanceRow[];
  busy: boolean;
  backAtFor?: (hhmm: string) => string;
  onSubmit: (action: ReviewAction) => void;
  onCancel: () => void;
}) {
  const [toCode, setToCode] = useState("");
  const [backTime, setBackTime] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!toCode) return;
        onSubmit({
          action: "reassign",
          toCode,
          ...(backAtFor && backTime ? { backAt: backAtFor(backTime) } : {}),
        });
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <select
        required
        value={toCode}
        onChange={(e) => setToCode(e.target.value)}
        className="rounded-lg border bg-white px-3 py-2"
      >
        <option value="" disabled>
          เลือกนักศึกษา
        </option>
        {candidates.map((c) => (
          <option key={c.studentCode} value={c.studentCode}>
            {c.studentCode} {c.fullName ?? ""}
          </option>
        ))}
      </select>
      {backAtFor && (
        <label className="flex items-center gap-1 text-sm text-gray-600">
          เวลากลับ
          <input
            type="time"
            value={backTime}
            onChange={(e) => setBackTime(e.target.value)}
            className="rounded-lg border bg-white px-2 py-2 text-base text-gray-900"
          />
        </label>
      )}
      <button
        disabled={busy || !toCode}
        className="rounded-lg action-filled px-4 py-2 disabled:opacity-50"
      >
        บันทึก
      </button>
      <button type="button" onClick={onCancel} className="rounded-lg border px-4 py-2">
        ยกเลิก
      </button>
    </form>
  );
}

// รายการที่ระบบไม่แน่ใจ อาจารย์ดูรูปแล้วเลือกว่าใช่คนที่ระบบเดาไหม
export function ReviewCard({
  imageUrl,
  code,
  name,
  spoof = false,
  detail,
  rejectLabel,
  rejectMessage,
  candidates,
  busy,
  backAtFor,
  onReview,
}: {
  imageUrl: string | null;
  code: string;
  name: string | null;
  spoof?: boolean;
  detail: string;
  rejectLabel: string;
  rejectMessage: string;
  candidates: AttendanceRow[];
  busy: boolean;
  backAtFor?: (hhmm: string) => string;
  onReview: (action: ReviewAction) => void;
}) {
  const [choosing, setChoosing] = useState(false);

  async function reject() {
    if (!(await confirmAction(rejectMessage))) return;
    onReview({ action: "reject" });
  }

  return (
    <div className="flex flex-wrap gap-4 rounded-2xl border border-cp-border bg-cp-surface p-4 shadow-cp-sm">
      {imageUrl ? <Photo src={imageUrl} size="h-32 w-32 rounded-xl object-cover" /> : <div className="h-32 w-32 rounded-xl bg-cp-bg-elevated" />}
      <div className="min-w-[200px] flex-1 space-y-2.5">
        <p className="font-medium text-cp-ink">
          ระบบคิดว่าเป็น <span className="font-mono font-semibold text-cp-action-hover">{code}</span> {name ?? ""}
        </p>
        {spoof && <p className={badgeClass("warning")}>สงสัยว่าเป็นรูปหรือจอ</p>}
        <p className="text-sm text-cp-muted">{detail}</p>

        {choosing ? (
          <ReassignForm
            candidates={candidates}
            busy={busy}
            backAtFor={backAtFor}
            onSubmit={onReview}
            onCancel={() => setChoosing(false)}
          />
        ) : (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              disabled={busy}
              onClick={() => onReview({ action: "confirm" })}
              className="rounded-lg action-filled px-4 py-2 text-sm disabled:opacity-50"
            >
              ใช่
            </button>
            <button
              disabled={busy || candidates.length === 0}
              onClick={() => setChoosing(true)}
              className={ui.btnSecondary}
            >
              เปลี่ยนคน
            </button>
            <button
              disabled={busy}
              onClick={reject}
              className={ui.btnDanger}
            >
              {rejectLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
