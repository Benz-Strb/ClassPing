"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { STATUS_LABEL, formatSubmittedAt } from "@/lib/leave";
import { badgeClass, ui } from "@/lib/ui";

interface LeaveStatus {
  id: string;
  status: keyof typeof STATUS_LABEL;
  createdAt: string;
  reviewedAt: string | null;
}

export default function LeaveStatusesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<LeaveStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<LeaveStatus[]>("/leave-requests/statuses").then(setRows)
      .catch(async (value: unknown) => setError(await handleApiError(value, router)));
  }, [router]);

  return <section className="space-y-5 cp-enter" aria-labelledby="leave-statuses-title">
    <div className={ui.pageHeader}>
      <div>
        <h2 id="leave-statuses-title">สถานะการลา</h2>
        <p className="mt-1 text-sm text-cp-muted">สถานะคำขอล่าสุดไม่เกิน 100 รายการ</p>
      </div>
      {rows && <span className={badgeClass("info")}>{rows.length} รายการ</span>}
    </div>
    {error ? <p role="alert">{error}</p>
      : rows === null ? <p role="status" className={ui.feedback}>กำลังโหลด...</p>
      : rows.length === 0 ? <p className={ui.feedback}>ยังไม่มีคำขอลา</p>
      : <ul className="grid gap-3 md:grid-cols-2">{rows.map((row) => <li key={row.id} className={`${ui.surface} space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="break-all font-mono text-xs text-cp-muted">คำขอ {row.id}</p>
          <span
            className={badgeClass(row.status === "approved" ? "success" : row.status === "rejected" ? "danger" : "warning")}
          >
            {STATUS_LABEL[row.status]}
          </span>
        </div>
        <p className="text-sm text-cp-muted">ส่งเมื่อ {formatSubmittedAt(row.createdAt)}</p>
        {row.reviewedAt && <p className="text-sm text-cp-muted">พิจารณาเมื่อ {formatSubmittedAt(row.reviewedAt)}</p>}
      </li>)}</ul>}
  </section>;
}
