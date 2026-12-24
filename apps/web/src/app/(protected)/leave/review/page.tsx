"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LeaveAccess } from "@/components/leave-access";
import { LEAVE_PENDING, LEAVE_REVIEWED } from "@/components/main-navigation";
import { Tabs } from "@/components/tabs";
import { ApiError, apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { DOCUMENT_FIELDS, formatSubmittedAt, OCR_STATUS_LABEL, pendingKey, STATUS_LABEL, type LeaveRequest, type LeaveSession, type LeaveStatus } from "@/lib/leave";
import { courseLabel, roomLabel } from "@/lib/text";
import { bangkokDate, formatBuddhistDate, formatDay, formatTime } from "@/lib/time";
import { badgeClass, ui, type BadgeTone } from "@/lib/ui";
import { Bone, Skeleton, TextBone, times, titleWidth } from "@/components/skeleton";

type Filter = "pending" | "reviewed" | "all";
const TONE: Record<LeaveStatus, BadgeTone> = { pending: "warning", approved: "success", rejected: "danger" };

const nameOf = (request: LeaveRequest) => request.student.fullName || request.student.studentId || "ไม่ระบุชื่อ";
const dayOf = (session: LeaveSession) => formatDay(bangkokDate(new Date(session.startsAt)));
const isSameStudent = (a: LeaveRequest, b: LeaveRequest) =>
  a.student.studentId ? a.student.studentId === b.student.studentId : Boolean(a.student.id) && a.student.id === b.student.id;

export default function LeaveReviewPage() {
  return <LeaveAccess role="teacher"><TeacherLeaveReviewPage /></LeaveAccess>;
}

function TeacherLeaveReviewPage() {
  const router = useRouter();
  const [requests, setRequests] = useRemembered<LeaveRequest[]>("leave-review");
  // ยังไม่เลือกเอง ให้เปิดใบที่รอตรวจก่อน ไม่มีแล้วค่อยแสดงทั้งหมด
  const [picked, setFilter] = useState<Filter | null>(null);
  const filter = picked ?? (!requests || requests.some((request) => request.status === "pending") ? "pending" : "all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const detail = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    apiGet<LeaveRequest[]>("/leave-requests/review")
      .then((rows) => {
        if (!active) return;
        setRequests(rows);
        // มาจากหน้าอื่นด้วย #request-... เปิดใบนั้นให้เลย
        const linked = rows.find((request) => `#request-${request.id}` === window.location.hash);
        if (linked) {
          setSelectedId((current) => current ?? linked.id);
          setFilter((current) => current ?? (linked.status === "pending" ? "pending" : "reviewed"));
        }
      })
      .catch(async (e: unknown) => { const message = await handleApiError(e, router); if (active) setError(message); });
    return () => { active = false; };
  }, [router, version, setRequests]);

  const search = query.trim().toLowerCase();
  const matching = (requests ?? []).filter((request) =>
    `${request.student.fullName ?? ""} ${request.student.studentId ?? ""} ${request.session.courseCode} ${request.session.courseName}`.toLowerCase().includes(search));
  const count = (status: Filter) => matching.filter((request) => status === "all" || (request.status === "pending") === (status === "pending")).length;
  const shown = matching.filter((request) => filter === "all" || (request.status === "pending") === (filter === "pending"));
  const selected = requests?.find((request) => request.id === selectedId) ?? shown[0] ?? null;
  const loaded = requests !== null;

  // มีใบใหม่ ใบที่ถูกตรวจ หรืออ่านเอกสารเสร็จ โหลดรายการใหม่ให้เอง
  // ใบที่เปิดอยู่ต้องไม่ถูกใบใหม่แทนที่ หมายเหตุที่พิมพ์ค้างจะได้ไม่หาย
  const loading = useRef(false);
  const written = useRef(0);
  useEffect(() => {
    if (!requests) return;
    const update = async (event: Event) => {
      if (loading.current || pendingKey((event as CustomEvent<LeaveRequest[]>).detail) === pendingKey(requests)) return;
      loading.current = true;
      const before = written.current;
      try {
        const rows = await apiFetch<LeaveRequest[]>("/leave-requests/review");
        // ระหว่างรอมีการตรวจใบลา ข้อมูลชุดนี้เก่าแล้ว
        if (before !== written.current) return;
        if (selected?.status === "pending") {
          setSelectedId((current) => current ?? selected.id);
          setFilter((current) => current ?? filter);
        }
        setRequests(rows);
      } catch { /* รอรอบถัดไป */ } finally { loading.current = false; }
    };
    window.addEventListener(LEAVE_PENDING, update);
    return () => window.removeEventListener(LEAVE_PENDING, update);
  }, [requests, selected, filter, setRequests]);

  useEffect(() => {
    if (loaded && window.location.hash) list.current?.querySelector(`[id="${CSS.escape(window.location.hash.slice(1))}"]`)?.scrollIntoView({ block: "nearest" });
  }, [loaded]);

  function pick(id: string) {
    setSelectedId(id);
    setFilter(filter);
    setError(null);
    // จอแคบรายละเอียดอยู่ใต้รายการ
    if (window.matchMedia("(max-width: 1023px)").matches) requestAnimationFrame(() => detail.current?.scrollIntoView({ block: "start" }));
  }

  async function refresh() {
    setRequests(await apiFetch<LeaveRequest[]>("/leave-requests/review"));
    window.dispatchEvent(new Event(LEAVE_REVIEWED));
  }

  async function review(id: string, decision: "approved" | "rejected", note: string) {
    setError(null);
    // ใบที่เพิ่งตรวจยังเปิดค้างไว้ให้เห็นผล
    setSelectedId(id);
    setFilter(filter);
    written.current += 1;
    try {
      await apiFetch(`/leave-requests/${id}/review`, { method: "POST", body: JSON.stringify({ decision, reviewNote: note.trim() || undefined }) });
      await refresh();
    } catch (e) {
      // 409 คือใบนี้ถูกตรวจไปแล้ว ดึงใหม่ให้เห็นสถานะล่าสุด
      if (e instanceof ApiError && e.status === 409) await refresh().catch(() => {});
      setError(await handleApiError(e, router));
    }
  }

  return (
    <main>
      <header className="cp-band grid gap-2.5">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <h1>ใบลา</h1>
          {requests?.length !== 0 && <input type="search" className="w-72 max-sm:w-full" placeholder="ค้นชื่อ รหัส หรือวิชา" aria-label="ค้นชื่อ รหัส หรือวิชา" value={query} onChange={(event) => setQuery(event.target.value)} />}
        </div>
        {requests?.length !== 0 && (
          <Tabs label="สถานะใบลา" value={filter} onChange={(value) => { setFilter(value); setSelectedId(null); setError(null); }} options={[
            { value: "pending", label: `รอตรวจ ${requests ? count("pending") : ""}` },
            { value: "reviewed", label: `ตรวจแล้ว ${requests ? count("reviewed") : ""}` },
            { value: "all", label: "ทั้งหมด" },
          ]} />
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {requests === null ? (
        error ? <div><button type="button" className={ui.btnSecondary} onClick={() => { setError(null); setVersion((value) => value + 1); }}>ลองใหม่</button></div>
          : <LeaveSkeleton />
      ) : requests.length === 0 ? (
        <p className={ui.feedback}>ไม่มีคำขอลา</p>
      ) : (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
          <section className="min-w-0 rounded-[18px] bg-cp-surface p-2.5 shadow-cp-card" aria-label="รายการใบลา">
            {shown.length === 0 ? <p className="p-3 text-cp-muted">{search ? "ไม่พบ" : "ตรวจครบแล้ว"}</p> : (
              <ul ref={list} className="max-h-60 overflow-y-auto lg:max-h-[calc(100dvh-15rem)]">
                {shown.map((request) => (
                  <li key={request.id} id={`request-${request.id}`} className="scroll-m-2">
                    <button type="button" aria-pressed={selected?.id === request.id} onClick={() => pick(request.id)} className="block w-full rounded-xl px-3.5 py-3 text-left font-normal hover:bg-cp-bg aria-pressed:bg-cp-selected">
                      <strong className="block font-semibold [overflow-wrap:anywhere]">{nameOf(request)}</strong>
                      <span className="block text-sm text-cp-muted">{request.session.courseCode}, {dayOf(request.session)}</span>
                      {request.status === "pending" && Boolean(request.warnings?.length) && <span className={`${badgeClass("warning")} mt-1.5`}>ตรวจเอกสาร</span>}
                      {request.status !== "pending" && filter !== "pending" && selected?.id !== request.id && <span className={`${badgeClass(TONE[request.status])} mt-1.5`}>{STATUS_LABEL[request.status]}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div ref={detail} className="grid min-w-0 scroll-mt-4 gap-5">
            {selected && <LeaveDetail key={selected.id} request={selected} onReview={review} onError={setError} />}
            {selected && <History request={selected} requests={requests} onOpen={(request) => { setFilter("all"); setQuery(""); pick(request.id); }} />}
          </div>
        </div>
      )}
    </main>
  );
}

function LeaveSkeleton() {
  return (
    <Skeleton className="grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="rounded-[18px] bg-cp-surface p-2.5 shadow-cp-card">
        <ul data-fade="true" className="max-lg:max-h-60 max-lg:overflow-hidden">
          {times(5, (index) => (
            <li key={index} className="px-3.5 py-3">
              <strong className="block"><TextBone className={titleWidth(index)} /></strong>
              <span className="block text-sm"><TextBone className="w-28" /></span>
            </li>
          ))}
        </ul>
      </div>
      <div className={ui.surface}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-xl leading-[1.45]"><TextBone className="w-48" /></p>
            <p><TextBone className="w-24" /></p>
          </div>
          <Bone className="h-6.5 w-16 !rounded-lg" />
        </div>
        <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-[130px_minmax(0,1fr)]">
          {([["วิชา", "w-64"], ["คาบ", "w-72"], ["เหตุผล", "w-56"], ["ส่งเมื่อ", "w-36"]]).map(([label, width]) => (
            <div key={label} className="contents">
              <dt className="text-cp-muted max-sm:-mb-2.5 max-sm:text-sm">{label}</dt>
              <dd><TextBone className={width} /></dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex items-center justify-between gap-2 rounded-2xl bg-cp-bg px-4 py-3"><TextBone className="w-40" /><Bone className="h-10 w-20 !rounded-[11px]" /></div>
        <div className="mt-5 grid gap-3.5 border-t border-cp-border pt-5">
          <div className={ui.fieldLabel}>หมายเหตุถึงนักศึกษา (ถ้ามี)<textarea rows={2} disabled /></div>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" disabled className={ui.btnPrimary}>อนุมัติ</button>
            <button type="button" disabled className={ui.btnDanger}>ไม่อนุมัติ</button>
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

function LeaveDetail({ request, onReview, onError }: { request: LeaveRequest; onReview: (id: string, decision: "approved" | "rejected", note: string) => Promise<void>; onError: (message: string | null) => void }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { session, documentDetails: details } = request;

  async function decide(decision: "approved" | "rejected") {
    setBusy(true);
    await onReview(request.id, decision, note);
    setBusy(false);
  }

  async function openEvidence() {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    onError(null);
    try {
      const { url } = await apiFetch<{ url: string }>(`/leave-requests/${request.id}/evidence`);
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      onError(await handleApiError(e, router));
    } finally {
      setBusy(false);
    }
  }

  const facts: [string, string][] = [
    ["วิชา", `${courseLabel({ code: session.courseCode, section: session.section })} ${session.courseName}`],
    ["คาบ", `${dayOf(session)} ${formatTime(session.startsAt)}–${formatTime(session.endsAt)}${session.kind === "exam" ? `, ${session.title || "สอบ"}` : ""}${session.roomName ? `, ${roomLabel(session.roomName)}` : ""}${session.cancelled ? " (คาบนี้ถูกลบแล้ว)" : ""}`],
    ["เหตุผล", request.reason],
    ...DOCUMENT_FIELDS.flatMap(([key, label]): [string, string][] => details?.[key] ? [[label, key === "facility" ? details[key] : formatBuddhistDate(details[key])]] : []),
    ["ส่งเมื่อ", formatSubmittedAt(request.createdAt)],
  ];

  return (
    <section className={ui.surface} aria-labelledby="leave-detail-title">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="leave-detail-title" className="[overflow-wrap:anywhere]">{nameOf(request)}</h2>
          {request.student.fullName && request.student.studentId && <p className="text-cp-muted">{request.student.studentId}</p>}
        </div>
        <span className={badgeClass(TONE[request.status])}>{STATUS_LABEL[request.status]}</span>
      </div>
      {request.warnings?.map((warning) => <p key={warning} className="mb-3 rounded-xl bg-cp-warning-bg px-4 py-3 text-cp-warning">{warning}</p>)}

      <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-[130px_minmax(0,1fr)]">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-cp-muted max-sm:-mb-2.5 max-sm:text-sm">{label}</dt>
            <dd className="[overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>

      {(request.attachments.length > 0 || request.ocrText || request.ocrStatus !== "completed") && (
        <div className="mt-5 rounded-2xl bg-cp-bg px-4 py-3">
          {request.attachments.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 [overflow-wrap:anywhere]">{request.attachments[0].fileName}</span>
              <button type="button" disabled={busy} className={ui.btnSecondarySm} onClick={() => void openEvidence()}>เปิดไฟล์</button>
            </div>
          )}
          {request.ocrStatus !== "completed" && <p className="mt-1 text-sm text-cp-muted">{OCR_STATUS_LABEL[request.ocrStatus]}</p>}
          {request.ocrText && (
            <details className="mt-1">
              <summary className="py-1.5 text-cp-link">ข้อความที่อ่านได้</summary>
              <p className="max-h-72 overflow-y-auto pt-1 text-sm whitespace-pre-wrap text-cp-muted">{request.ocrText}</p>
            </details>
          )}
        </div>
      )}

      {request.reviewNote && <p className="mt-4"><span className="text-cp-muted">หมายเหตุที่ส่งไป</span> {request.reviewNote}</p>}

      {/* อนุมัติแล้วดูได้อย่างเดียว */}
      {request.status !== "approved" && (
        <div className="mt-5 grid gap-3.5 border-t border-cp-border pt-5">
          <label className={ui.fieldLabel}>
            หมายเหตุถึงนักศึกษา (ถ้ามี)
            <textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className={ui.btnPrimary} disabled={busy} onClick={() => void decide("approved")}>{request.status === "rejected" ? "เปลี่ยนเป็นอนุมัติ" : "อนุมัติ"}</button>
            {request.status === "pending" && <button type="button" className={ui.btnDanger} disabled={busy} onClick={() => void decide("rejected")}>ไม่อนุมัติ</button>}
          </div>
        </div>
      )}
    </section>
  );
}

function History({ request, requests, onOpen }: { request: LeaveRequest; requests: LeaveRequest[]; onOpen: (request: LeaveRequest) => void }) {
  const others = requests.filter((item) => item.id !== request.id && isSameStudent(item, request))
    .sort((a, b) => b.session.startsAt.localeCompare(a.session.startsAt));
  if (others.length === 0) return null;
  return (
    <section className={ui.surface} aria-labelledby="leave-history-title">
      <h2 id="leave-history-title" className="mb-1">ใบลาอื่นของนักศึกษาคนนี้ {others.length} ใบ</h2>
      <ul className="cp-rows max-h-96 overflow-y-auto">
        {others.map((item) => (
          <li key={item.id} className="!py-1.5">
            <button type="button" className="-mx-3 flex w-[calc(100%+1.5rem)] flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3 py-2 text-left font-normal hover:bg-cp-bg" onClick={() => onOpen(item)}>
              <span className="min-w-0 flex-[1_1_200px]">
                <strong className="block font-semibold">{dayOf(item.session)}</strong>
                <span className="block text-sm text-cp-muted [overflow-wrap:anywhere]">{item.session.courseCode}, {item.reason}</span>
              </span>
              <span className={badgeClass(TONE[item.status])}>{STATUS_LABEL[item.status]}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
