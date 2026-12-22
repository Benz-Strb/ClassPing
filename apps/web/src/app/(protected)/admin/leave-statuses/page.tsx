"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Tabs } from "@/components/tabs";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { STATUS_LABEL, formatSubmittedAt, type LeaveStatus } from "@/lib/leave";
import { ui } from "@/lib/ui";
import { CardSkeleton } from "@/components/skeleton";

interface StatusRow {
  id: string;
  status: LeaveStatus;
  createdAt: string;
  reviewedAt: string | null;
}

const DOT: Record<LeaveStatus, string> = { pending: "bg-cp-late", approved: "bg-cp-present", rejected: "bg-cp-absent" };

export default function LeaveStatusesPage() {
  const router = useRouter();
  const [rows, setRows] = useRemembered<StatusRow[]>("leave-statuses");
  const [filter, setFilter] = useState<LeaveStatus | "all">("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<StatusRow[]>("/leave-requests/statuses").then(setRows)
      .catch(async (value: unknown) => setError(await handleApiError(value, router)));
  }, [router, setRows]);

  const shown = rows?.filter((row) => filter === "all" || row.status === filter) ?? [];
  const count = (status: LeaveStatus) => rows?.filter((row) => row.status === status).length ?? 0;

  return (
    <>
      <header className="cp-band grid gap-2.5">
        <div className="flex min-h-11 items-center"><h1>สถานะใบลา</h1></div>
        {rows && rows.length > 0 && (
          <Tabs label="สถานะ" value={filter} onChange={setFilter} options={[
            { value: "all", label: `ทั้งหมด ${rows.length}` },
            ...(["pending", "approved", "rejected"] as const).map((status) => ({ value: status, label: `${STATUS_LABEL[status]} ${count(status)}` })),
          ]} />
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {rows === null ? !error && <CardSkeleton rows={8} />
        : rows.length === 0 ? <p className={ui.feedback}>ยังไม่มีใบลา</p>
        : (
          <section className={ui.surface} aria-label="รายการใบลา">
            {shown.length === 0 ? <p className="text-cp-muted">ไม่มีใบลาสถานะนี้</p> : (
              <div className={ui.tableWrap}>
                <table>
                  <thead><tr><th scope="col">คำขอ</th><th scope="col">สถานะ</th><th scope="col">ส่งเมื่อ</th><th scope="col">ตรวจเมื่อ</th></tr></thead>
                  <tbody>
                    {shown.map((row) => (
                      <tr key={row.id}>
                        <td data-tip={row.id} className="font-medium">{row.id.slice(0, 8)}</td>
                        <td><span className="flex items-center gap-2 whitespace-nowrap"><span className={`size-2.5 rounded-full ${DOT[row.status]}`} aria-hidden="true" />{STATUS_LABEL[row.status]}</span></td>
                        <td>{formatSubmittedAt(row.createdAt)}</td>
                        <td>{row.reviewedAt ? formatSubmittedAt(row.reviewedAt) : <span className="text-cp-muted">-</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows.length >= 100 && <p className="mt-3 text-sm text-cp-muted">แสดง 100 ใบล่าสุด</p>}
          </section>
        )}
    </>
  );
}
