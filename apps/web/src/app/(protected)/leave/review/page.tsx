"use client";

import { useEffect, useState } from "react";
import { RetryButton } from "@/components/retry-button";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { LeaveAccess } from "@/components/leave-access";
import { badgeClass, ui } from "@/lib/ui";
import {
  DOCUMENT_FIELDS,
  formatSession,
  formatSubmittedAt,
  OCR_STATUS_LABEL,
  STATUS_LABEL,
  type LeaveRequest,
} from "@/lib/leave";

export default function LeaveReviewPage() {
  return <LeaveAccess role="teacher"><TeacherLeaveReviewPage /></LeaveAccess>;
}

function TeacherLeaveReviewPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<LeaveRequest[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    try {
      setRequests(await apiFetch<LeaveRequest[]>("/leave-requests/review"));
    } catch (e) {
      setError(await handleApiError(e, router));
    }
  }

  useEffect(() => {
    apiFetch<LeaveRequest[]>("/leave-requests/review")
      .then(setRequests)
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [router]);

  // มาจากหน้าหลัก (#request-...) รายการโหลดทีหลัง เบราว์เซอร์เลื่อนให้เองไม่ได้
  const loaded = requests !== null;
  useEffect(() => {
    if (loaded && window.location.hash)
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [loaded]);

  async function review(id: string, decision: "approved" | "rejected") {
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/leave-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          reviewNote: notes[id]?.trim() || undefined,
        }),
      });
      await load();
    } catch (e) {
      // 409 คือใบนี้ถูกตรวจไปแล้ว ดึงใหม่ให้เห็นสถานะล่าสุด
      if (e instanceof ApiError && e.status === 409) await load();
      setError(await handleApiError(e, router));
    } finally {
      setBusy(null);
    }
  }

  async function openEvidence(id: string) {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setBusy(id);
    setError(null);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/leave-requests/${id}/evidence`,
      );
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setError(await handleApiError(e, router));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 cp-enter">
      <header className={ui.pageHeader}>
        <div>
          <h1>ตรวจคำขอลา</h1>
          <p className="mt-1 text-sm text-cp-muted">ตรวจข้อมูลคาบ ข้อความ OCR และหลักฐานก่อนตัดสินใจ</p>
        </div>
        {requests && (
          <span className={badgeClass(requests.some((r) => r.status === "pending") ? "warning" : "info")}>
            รอตรวจ {requests.filter((r) => r.status === "pending").length} รายการ
          </span>
        )}
      </header>
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {requests === null ? (
        error ? <RetryButton /> : <p role="status" className={ui.feedback}>กำลังโหลด...</p>
      ) : requests.length === 0 ? (
        <p className={ui.feedback}>ไม่มีคำขอลา</p>
      ) : (
        <ul className="space-y-4">
          {requests.map((request) => (
            <li
              key={request.id}
              id={`request-${request.id}`}
              className={`${ui.surface} space-y-4`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-cp-ink">
                    {formatSession(request.session)}
                  </h2>
                  <p className="mt-1 text-sm font-medium text-cp-muted">
                    {request.student.fullName || "ไม่พบชื่อ"}
                    {request.student.studentId
                      ? ` · ${request.student.studentId}`
                      : ""}
                  </p>
                </div>
                <span
                  className={badgeClass(
                    request.status === "approved"
                      ? "success"
                      : request.status === "rejected"
                        ? "danger"
                        : "warning",
                  )}
                >
                  {STATUS_LABEL[request.status]}
                </span>
              </div>
              <div className="space-y-2 rounded-xl border border-cp-border bg-cp-surface-subtle p-4 text-sm">
                <p>
                  <strong className="text-cp-ink">เหตุผล:</strong>{" "}
                  <span className="text-cp-ink">{request.reason}</span>
                </p>
                {DOCUMENT_FIELDS.map(([key, label]) => request.documentDetails?.[key] ? (
                  <p key={key}><strong className="text-cp-ink">{label}:</strong> {request.documentDetails[key]}</p>
                ) : null)}
                <p>
                  <strong className="text-cp-ink">OCR:</strong>{" "}
                  <span className="text-cp-muted">{OCR_STATUS_LABEL[request.ocrStatus]}</span>
                </p>
                {request.warnings?.map((warning) => (
                  <p key={warning} className="rounded-lg border border-cp-warning-border bg-cp-warning-bg px-3 py-2 font-medium text-cp-warning">{warning}</p>
                ))}
                {request.ocrText && (
                  <p className="whitespace-pre-wrap rounded-lg border border-cp-border bg-cp-surface p-3 text-xs leading-relaxed text-cp-muted">
                    {request.ocrText}
                  </p>
                )}
                <p className="text-xs text-cp-muted">
                  ส่งเมื่อ {formatSubmittedAt(request.createdAt)}
                </p>
              </div>
              {request.attachments.length > 0 && (
                <button
                  type="button"
                  disabled={busy === request.id}
                  onClick={() => void openEvidence(request.id)}
                  className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm disabled:opacity-50`}
                >
                  เปิดหลักฐาน: {request.attachments[0].fileName}
                </button>
              )}
              {request.reviewNote && (
                <p className="rounded-lg bg-cp-selected px-3.5 py-2 text-sm text-cp-action-hover">
                  หมายเหตุที่บันทึก: {request.reviewNote}
                </p>
              )}
                <div className="space-y-3 border-t border-cp-border pt-4">
                  <label
                    htmlFor={`review-note-${request.id}`}
                    className="block"
                  >
                    <span className="mb-1.5 block text-sm font-medium text-cp-ink">
                      หมายเหตุถึงนักศึกษา (ถ้ามี)
                    </span>
                    <textarea
                      id={`review-note-${request.id}`}
                      maxLength={1000}
                      value={notes[request.id] ?? ""}
                      onChange={(event) =>
                        setNotes((current) => ({
                          ...current,
                          [request.id]: event.target.value,
                        }))
                      }
                      className="min-h-20 w-full rounded-lg border px-3 py-2"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2.5">
                    {request.status !== "approved" && <button
                      type="button"
                      disabled={busy === request.id}
                      onClick={() => void review(request.id, "approved")}
                      className="rounded-lg bg-cp-success px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-[#0b5d3f] disabled:opacity-50"
                    >
                      {busy === request.id ? "กำลังบันทึก..." : request.status === "rejected" ? "เปลี่ยนเป็นอนุมัติ" : "อนุมัติ"}
                    </button>}
                    {request.status !== "rejected" && <button
                      type="button"
                      disabled={busy === request.id}
                      onClick={() => void review(request.id, "rejected")}
                      className="rounded-lg bg-cp-danger px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-[#961f1f] disabled:opacity-50"
                    >
                      {request.status === "approved" ? "ยกเลิกการอนุมัติ" : "ปฏิเสธ"}
                    </button>}
                  </div>
                </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
