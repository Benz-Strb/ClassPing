"use client";

import { useState } from "react";
import { confirmAction } from "@/components/notifications";
import { keepPlace } from "@/lib/attendance";
import { formatTime } from "@/lib/time";
import type { AttendanceRow, SessionAttendance } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { Select, TimeInput } from "./controls";
import { Icon } from "./icon";
import { Photo } from "./photo";
import type { AttendanceControl } from "./use-attendance";
import { useT } from "@/lib/i18n";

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
  const t = useT();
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
      className="grid gap-3"
    >
      <Select required aria-label={t("นักศึกษา")} value={toCode} onChange={(e) => setToCode(e.target.value)} className="w-full">
        <option value="" disabled>
          {t("เลือกนักศึกษา")}
        </option>
        {candidates.map((c) => (
          <option key={c.studentCode} value={c.studentCode}>
            {c.studentCode} {c.fullName ?? ""}
          </option>
        ))}
      </Select>
      {backAtFor && (
        <label className={ui.fieldLabel}>
          {t("เวลากลับ")}
          <TimeInput value={backTime} onChange={(e) => setBackTime(e.target.value)} />
        </label>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button disabled={busy || !toCode} className={ui.btnPrimary}>
          {t("บันทึก")}
        </button>
        <button type="button" onClick={onCancel} className={ui.btnSecondary}>
          {t("ยกเลิก")}
        </button>
      </div>
    </form>
  );
}

interface ReviewItem {
  key: string;
  kind: "face" | "trip";
  imageUrl: string | null;
  code: string;
  name: string | null;
  spoof: boolean;
  score: number | null;
  seen: string;
  note: string | null;
}

export function reviewItems({ rows, tripReviews }: Pick<SessionAttendance, "rows" | "tripReviews">): ReviewItem[] {
  return [
    ...rows.filter((row) => row.status === "pending").map((row) => ({
      key: row.studentCode,
      kind: "face" as const,
      imageUrl: row.imageUrl,
      code: row.studentCode,
      name: row.fullName,
      spoof: row.reviewReason === "spoof",
      score: row.confidence,
      seen: row.firstSeenAt ? `เข้า ${formatTime(row.firstSeenAt)}` : "กล้อง",
      note: null,
    })),
    ...tripReviews.map((trip) => ({
      key: trip.id,
      kind: "trip" as const,
      imageUrl: trip.imageUrl,
      code: trip.guessCode,
      name: trip.guessName,
      spoof: false,
      score: trip.score,
      seen: `ออก ${formatTime(trip.outAt)}`,
      note: trip.brief ? "กลับภายใน 10 วินาที" : null,
    })),
  ];
}

// คนที่ระบบไม่แน่ใจ ดูทีละคน เทียบกับรูปที่ลงทะเบียนไว้
export function FaceReview({ data, faces, control, backAtFor, className = "" }: {
  data: SessionAttendance;
  faces: Record<string, string>;
  control: Pick<AttendanceControl, "busy" | "review" | "reviewTrip">;
  backAtFor: (hhmm: string) => string;
  className?: string;
}) {
  const t = useT();
  const [place, setPlace] = useState({ key: "", index: 0 });
  const [choosing, setChoosing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = reviewItems(data);
  if (items.length === 0) return null;
  const { item, index } = keepPlace(items, place);
  if (place.key !== item.key || place.index !== index) setPlace({ key: item.key, index });
  const candidates = item.kind === "face" ? data.rows.filter((row) => row.status === null) : data.rows;
  const { busy } = control;

  async function submit(action: ReviewAction) {
    setError(null);
    if (item.kind === "face") await control.review(item.code, action);
    else {
      const result = await control.reviewTrip(item.key, action);
      if (!result.ok) setError(result.error);
    }
    setChoosing(null);
  }

  async function reject() {
    const [message, options] = item.kind === "trip"
      ? ["รอบนี้จะไม่ถูกนับเป็นเวลานอกห้อง", { title: "ลบรอบนี้?", confirmLabel: "ลบรอบนี้", danger: true }] as const
      : item.spoof
        ? ["ถ้าเจ้าตัวเข้ามา กล้องจะเช็กชื่อให้ใหม่", { title: "ไม่นับรูปนี้?", confirmLabel: "ไม่นับ" }] as const
        : [`รูปนี้จะไม่นับเป็นของ ${item.name ?? item.code}`, { title: "ไม่ใช่นักศึกษาวิชานี้?", confirmLabel: "ยืนยัน" }] as const;
    if (await confirmAction(message, options)) void submit({ action: "reject" });
  }

  return (
    <section className={`${ui.surface} ${className}`} aria-labelledby="face-review-title">
      <div className={ui.sectionHeader}>
        <h2 id="face-review-title" className="flex items-center gap-3">
          {t("ตรวจใบหน้า ")}<span className={ui.count}>{items.length}</span>
        </h2>
        {items.length > 1 && (
          <button type="button" className={`${ui.link} -mr-2.5`} onClick={() => { const next = (index + 1) % items.length; setPlace({ key: items[next].key, index: next }); setChoosing(null); setError(null); }}>
            {t("ข้าม")}
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Face src={item.imageUrl} label={t(item.seen)} alt={t("รูปจากกล้อง")} dark />
        <Face src={faces[item.code] ?? null} label={t("ลงทะเบียน")} alt={t("รูปที่ลงทะเบียน")} />
      </div>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="min-w-0">
          <strong className="block font-semibold [overflow-wrap:anywhere]">{item.name ?? t("ยังไม่มีชื่อ")}</strong>
          <span className="text-cp-muted">{item.code}</span>
        </p>
        {item.score !== null && (
          <p className="whitespace-nowrap">
            <strong className="font-display text-[24px] font-semibold">{Math.round(item.score * 100)}%</strong>{" "}
            <span className="text-sm text-cp-muted">{t("เหมือน")}</span>
          </p>
        )}
      </div>
      {item.spoof && <p className={`${badgeClass("warning")} mt-2`}>{t("อาจเป็นรูปหรือจอ")}</p>}
      {item.note && <p className="mt-1 text-sm text-cp-muted">{t(item.note)}</p>}
      {error && <p role="alert" className="mt-3">{t(error)}</p>}
      <div className="mt-3.5">
        {choosing === item.key ? (
          <ReassignForm key={item.key} candidates={candidates} busy={busy} backAtFor={item.kind === "trip" ? backAtFor : undefined} onSubmit={(action) => void submit(action)} onCancel={() => setChoosing(null)} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" disabled={busy} onClick={() => void submit({ action: "confirm" })} className={ui.btnPrimary}>
                {t("ใช่")}
              </button>
              <button type="button" disabled={busy || candidates.length === 0} onClick={() => setChoosing(item.key)} className={ui.btnSecondary}>
                {t("เปลี่ยนคน")}
              </button>
            </div>
            <button type="button" disabled={busy} onClick={() => void reject()} className={`${ui.link} -ml-2.5 mt-2`}>
              {t(item.kind === "trip" ? "ไม่ใช่ ลบรอบนี้" : item.spoof ? "ไม่นับรูปนี้" : "ไม่ใช่นักศึกษาวิชานี้")}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function Face({ src, label, alt, dark = false }: { src: string | null; label: string; alt: string; dark?: boolean }) {
  return (
    <figure className="min-w-0">
      {src ? (
        <Photo src={src} alt={alt} size="aspect-[5/4] w-full" />
      ) : (
        <div className={`grid aspect-[5/4] w-full place-items-center rounded-xl ${dark ? "bg-cp-photo text-white/70" : "bg-cp-selected text-cp-present/60"}`}>
          <Icon name="user" className="size-12" />
        </div>
      )}
      <figcaption className="mt-1.5 text-sm text-cp-muted">{label}</figcaption>
    </figure>
  );
}
