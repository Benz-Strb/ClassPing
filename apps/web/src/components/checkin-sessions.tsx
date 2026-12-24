"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { handleApiError } from "@/lib/auth-error";
import { bangkokDate, formatDay, formatTime } from "@/lib/time";
import { ui } from "@/lib/ui";
import { notify } from "./notifications";
import { Select } from "./controls";
import { Icon } from "./icon";
import { defaultSession, useCourseSessions } from "./use-course-sessions";
import type { SessionView } from "@/lib/types";
import { CheckinSkeleton, PickerSkeleton } from "./checkin-skeleton";
import { useT } from "@/lib/i18n";

// เข้าแท็บเช็กชื่อแล้วเปิดคาบที่กำลังเรียนหรือคาบล่าสุดให้เลย
export function CheckinSessions() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { sessions, error, loadEarlier, noEarlier, retry } = useCourseSessions(id);
  const [message, setMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const target = sessions ? defaultSession(sessions) : null;

  useEffect(() => {
    if (target) router.replace(`/courses/${id}/checkin/${target.id}`);
  }, [id, router, target]);
  useEffect(() => {
    if (error) void handleApiError(error, router).then(setMessage);
  }, [error, router]);

  if (message) return (
    <div role="alert">
      <p>{t(message)}</p>
      <button type="button" className={`${ui.btnSecondarySm} mt-2`} onClick={() => { setMessage(null); retry(); }}>{t("ลองใหม่")}</button>
    </div>
  );
  if (!sessions || target) return <CheckinSkeleton band />;
  return (
    <section className={ui.surface}>
      <h2>{t("ยังไม่มีคาบ")}</h2>
      <p className="mt-1 text-cp-muted">{t("เพิ่มเวลาเรียนที่แท็บตารางเรียน คาบจะขึ้นล่วงหน้า 7 วัน")}</p>
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Link href={`/courses/${id}/schedule`} className={ui.btnPrimary}>{t("ไปที่ตารางเรียน")}</Link>
        <button type="button" className={ui.btnSecondary} disabled={searching || noEarlier} onClick={async () => {
          setSearching(true);
          await loadEarlier().catch(async (cause: unknown) => setMessage(await handleApiError(cause, router)));
          setSearching(false);
        }}>{t(searching ? "กำลังค้น..." : noEarlier ? "ไม่มีคาบก่อนหน้านี้" : "ดูคาบเก่า")}</button>
      </div>
    </section>
  );
}

// เลือกคาบบนแถบฟ้า โหลดรายการคาบไม่ได้ก็ยังใช้หน้าได้ตามปกติ
export function SessionPicker({ courseId, sessionId }: { courseId: string; sessionId: string }) {
  const t = useT();
  const router = useRouter();
  const { sessions, error, loadEarlier, noEarlier } = useCourseSessions(courseId);
  const [busy, setBusy] = useState(false);
  const [today] = useState(() => bangkokDate(new Date()));
  const index = sessions?.findIndex((session) => session.id === sessionId) ?? -1;
  if (!sessions && !error) return <PickerSkeleton />;
  if (!sessions?.length) return null;

  const open = (session: SessionView) => router.push(`/courses/${courseId}/checkin/${session.id}`);
  async function earlier() {
    if (index > 0) return open(sessions![index - 1]);
    setBusy(true);
    try {
      const found = await loadEarlier();
      if (found) open(found);
      else notify("ไม่มีคาบก่อนหน้านี้");
    } catch (cause) {
      const text = await handleApiError(cause, router);
      if (text) notify(text, "error");
    } finally {
      setBusy(false);
    }
  }
  const label = (session: SessionView) => [
    `${formatDay(session.onDate)} ${formatTime(session.startsAt)}`,
    session.kind === "exam" ? session.title || "สอบ" : "",
    session.cancelled ? "งดสอน" : session.onDate === today ? "วันนี้" : "",
  ].filter(Boolean).join(", ");

  return (
    <div className="flex min-w-0 items-center gap-2">
      <button type="button" aria-label={t("คาบก่อนหน้า")} disabled={busy || (index === 0 && noEarlier)} className={ui.arrow} onClick={() => void earlier()}><Icon name="left" /></button>
      <Select aria-label={t("เลือกคาบ")} className="min-w-0 flex-1 sm:flex-none" value={index === -1 ? "" : sessionId} onChange={(event) => { const next = sessions.find((session) => session.id === event.target.value); if (next) open(next); }}>
        {index === -1 && <option value="" disabled>{t("เลือกคาบ")}</option>}
        {sessions.map((session) => <option key={session.id} value={session.id}>{t(label(session))}</option>).reverse()}
      </Select>
      <button type="button" aria-label={t("คาบถัดไป")} disabled={index === -1 || index === sessions.length - 1} className={ui.arrow} onClick={() => open(sessions[index + 1])}><Icon name="right" /></button>
    </div>
  );
}
