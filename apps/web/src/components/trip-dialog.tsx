"use client";

import { confirmAction } from "@/components/notifications";

import { useState } from "react";
import { chooseBackAt, formatTime } from "@/lib/time";
import type { SessionView, TripView } from "@/lib/types";
import { ui } from "@/lib/ui";
import { TimeInput } from "./controls";
import { Dialog } from "./dialog";
import { Photo } from "./photo";
import { useT } from "@/lib/i18n";

export interface TripResult {
  ok: boolean;
  error: string | null;
}

// ดูรูปตอนออกและแก้เวลากลับหรือลบรอบ ค่าที่พิมพ์ค้างไม่หายตอนหน้าดึงข้อมูลใหม่
export function TripDialog({
  open,
  studentCode,
  fullName,
  trip,
  session,
  busy,
  onSave,
  onDelete,
  onClose,
}: {
  open: boolean;
  studentCode: string;
  fullName: string | null;
  trip: TripView;
  session: Pick<SessionView, "onDate" | "startsAt" | "endsAt">;
  busy: boolean;
  onSave: (backAt: string) => Promise<TripResult>;
  onDelete: () => Promise<TripResult>;
  onClose: () => void;
}) {
  const t = useT();
  // เวลาเดิมจากระบบ (เก็บครั้งเดียว) ใช้ส่งต่อทั้งวินาทีถ้าอาจารย์ไม่ได้แก้
  const [original] = useState(() => trip.backAt ?? trip.suggestedBackAt);
  const [backTime, setBackTime] = useState(() => (original ? formatTime(original) : ""));
  const [error, setError] = useState<string | null>(null);

  async function finish(result: Promise<TripResult>) {
    setError(null);
    const { ok, error: message } = await result;
    if (ok) onClose();
    else setError(message);
  }

  function save() {
    if (!backTime) return;
    return finish(onSave(chooseBackAt(original, backTime, session)));
  }

  async function remove() {
    if (!(await confirmAction("รอบนี้จะไม่ถูกนับเป็นเวลานอกห้อง", { title: "ลบรอบนี้?", confirmLabel: "ลบรอบนี้", danger: true }))) return;
    return finish(onDelete());
  }

  return (
    <Dialog open={open} title={fullName ?? studentCode} onClose={onClose} className="!w-[min(440px,calc(100vw-32px))]">
      <div className="grid gap-4">
        {trip.imageUrl && <Photo src={trip.imageUrl} alt={t("รูปตอนออก")} size="aspect-[4/3] w-full" />}
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
          <dt className="text-cp-muted">{t("รหัส")}</dt>
          <dd>{studentCode}</dd>
          <dt className="text-cp-muted">{t("ออกตอน")}</dt>
          <dd className="tabular-nums">{formatTime(trip.outAt)}</dd>
        </dl>
        <label className={ui.fieldLabel}>
          {t("เวลากลับ")}
          <TimeInput required value={backTime} onChange={(e) => setBackTime(e.target.value)} />
        </label>
        {trip.brief && <p className="text-sm text-cp-muted">{t("กลับภายใน 10 วินาที ไม่นับเป็นเวลานอกห้อง ถ้าออกไปจริงให้แก้เวลากลับ")}</p>}
        {!trip.backAt && trip.suggestedBackAt && (
          <p className="text-sm text-cp-muted">{t(`กล้องประตูเห็นเข้าห้องตอน ${formatTime(trip.suggestedBackAt)}`)}</p>
        )}
        {error && <p role="alert">{t(error)}</p>}
        <div className="flex flex-wrap justify-between gap-2.5">
          <button type="button" disabled={busy} onClick={remove} className={ui.btnDanger}>
            {t("ลบรอบนี้")}
          </button>
          <button type="button" disabled={busy || !backTime} onClick={save} className={ui.btnPrimary}>
            {t("บันทึก")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
