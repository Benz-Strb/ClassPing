"use client";

import { notify } from "@/components/notifications";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { API_URL, apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { buildReportQuery, formatRate, type ReportFilters } from "@/lib/reports";
import { supabase } from "@/lib/supabase";
import { bangkokDate, formatBuddhistDate } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";

interface AttendanceCounts {
  present: number;
  late: number;
  absent: number;
  leave: number;
  pending: number;
  total: number;
}

interface StudentSessionStatus {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: "class" | "exam";
  title: string | null;
  status: "present" | "late" | "absent" | "leave" | "pending" | "unrecorded";
}

interface StudentReport {
  studentCode: string;
  fullName: string | null;
  userId: string | null;
  counts: AttendanceCounts;
  totalSessions: number;
  attendanceRate: number;
  outOfRoomSeconds: number;
  sessions: StudentSessionStatus[];
}

interface SessionSummary {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: "class" | "exam";
  title: string | null;
  roomName: string;
  counts: AttendanceCounts;
}

interface ReportData {
  course: {
    id: string;
    code: string;
    name: string;
    section: string | null;
  };
  filter: {
    kind: string;
    sessionId?: string;
    startDate?: string;
    endDate?: string;
    studentCode?: string;
  };
  summary: {
    totalSessions: number;
    totalStudents: number;
    counts: AttendanceCounts;
    attendanceRate: number;
  };
  sessions: SessionSummary[];
  students: StudentReport[];
}


export default function CourseReportsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  // Filter inputs
  const [kind, setKind] = useState<"all" | "class" | "exam">("all");
  const [sessionId, setSessionId] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [studentCode, setStudentCode] = useState<string>("");

  // Applied filters for query
  const [applied, setApplied] = useState<ReportFilters>({
    kind: "all" as "all" | "class" | "exam",
    sessionId: "",
    startDate: "",
    endDate: "",
    studentCode: "",
  });

  const [data, setData] = useState<ReportData | null>(null);
  const [sessionOptions, setSessionOptions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const queryString = buildReportQuery(applied);

    apiFetch<ReportData>(`/courses/${id}/reports/attendance${queryString}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        if (
          applied.kind === "all" &&
          !applied.sessionId &&
          !applied.startDate &&
          !applied.endDate &&
          !applied.studentCode
        ) {
          setSessionOptions(res.sessions);
        }
        setLoading(false);
      })
      .catch(async (e: unknown) => {
        if (cancelled) return;
        setError(await handleApiError(e, router));
        setData(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, applied, router]);

  function handleKindChange(newKind: "all" | "class" | "exam") {
    setKind(newKind);
    setSessionId("");
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setApplied({
      kind,
      sessionId,
      startDate,
      endDate,
      studentCode,
    });
  }

  function handleReset() {
    setKind("all");
    setSessionId("");
    setStartDate("");
    setEndDate("");
    setStudentCode("");
    setError(null);
    setLoading(true);
    setApplied({
      kind: "all",
      sessionId: "",
      startDate: "",
      endDate: "",
      studentCode: "",
    });
  }

  async function handleDownload(type: "csv" | "pdf") {
    setDownloading(type);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const queryString = buildReportQuery(applied);
      const url = `${API_URL}/courses/${id}/reports/attendance/${type}${queryString}`;

      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!res.ok) throw new Error("ดาวน์โหลดไฟล์ไม่สำเร็จ");

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = downloadUrl;
      a.download = `attendance-report-${data?.course.code ?? id}-${bangkokDate(new Date())}.${type}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการดาวน์โหลด", "error");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-6 cp-enter">
      <div className={ui.pageHeader}>
        <div>
          <h2>รายงานสรุปการเข้าเรียน</h2>
          <p className="mt-1 text-sm text-cp-muted">ดูสถิติการเข้าเรียน มา สาย ขาด ลา และส่งออกเป็น CSV หรือ PDF</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleDownload("csv")}
            disabled={downloading !== null || loading || !data}
            className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}
          >
            {downloading === "csv" ? "กำลังส่งออก..." : "ส่งออก CSV"}
          </button>
          <button
            onClick={() => handleDownload("pdf")}
            disabled={downloading !== null || loading || !data}
            className="rounded-lg action-filled !min-h-10 px-4 py-2 text-sm disabled:opacity-50"
          >
            {downloading === "pdf" ? "กำลังส่งออก..." : "ส่งออก PDF"}
          </button>
        </div>
      </div>

      {/* Filter Card */}
      <form
        onSubmit={handleFilterSubmit}
        className="grid grid-cols-1 gap-4 rounded-2xl border border-cp-border bg-cp-surface p-5 shadow-cp-sm sm:grid-cols-2 lg:grid-cols-5"
      >
        <div>
          <label className="block text-xs font-semibold text-cp-muted">ประเภทคาบ</label>
          <select
            value={kind}
            onChange={(e) => handleKindChange(e.target.value as "all" | "class" | "exam")}
            className="mt-1.5 block w-full text-sm"
          >
            <option value="all">ทั้งหมด (คาบเรียน + สอบ)</option>
            <option value="class">เฉพาะคาบเรียน</option>
            <option value="exam">เฉพาะคาบสอบ</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-cp-muted">คาบเรียน</label>
          <select
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
            className="mt-1.5 block w-full text-sm"
          >
            <option value="">ทุกคาบ</option>
            {sessionOptions
              .filter((session) => kind === "all" || session.kind === kind)
              .map((session) => (
                <option key={session.sessionId} value={session.sessionId}>
                  {formatBuddhistDate(session.onDate)} · {session.kind === "exam" ? session.title ?? "สอบ" : "คาบเรียน"}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-cp-muted">ตั้งแต่วันที่</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1.5 block w-full text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-cp-muted">ถึงวันที่</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1.5 block w-full text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-cp-muted">รหัสนักศึกษา</label>
          <div className="mt-1.5 flex gap-2">
            <input
              type="text"
              placeholder="เช่น 66000001"
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              className="block w-full text-sm"
            />
            <button
              type="submit"
              className="action-filled shrink-0 rounded-lg px-4 py-2 text-sm"
            >
              ค้นหา
            </button>
            {(sessionId || startDate || endDate || studentCode || kind !== "all") && (
              <button
                type="button"
                onClick={handleReset}
                className={`${ui.btnSecondary} !px-3 text-sm`}
              >
                ล้าง
              </button>
            )}
          </div>
        </div>
      </form>

      {error && <p role="alert">{error}</p>}

      {loading ? (
        <div role="status" className={`${ui.feedback} py-10 text-center`}>กำลังคำนวณรายงาน...</div>
      ) : !data ? (
        <div className={`${ui.feedback} py-10 text-center`}>ไม่พบข้อมูลรายงาน</div>
      ) : (
        <>
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-2xl border border-cp-selected-strong bg-cp-selected p-4 shadow-cp-sm">
              <span className="text-xs font-semibold text-cp-action-hover">อัตราเข้าเรียน</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-ink tabular-nums">
                {formatRate(data.summary.counts, data.summary.attendanceRate)}
              </p>
              <span className="mt-1 block text-xs text-cp-muted">
                {data.summary.totalStudents} คน · {data.summary.totalSessions} คาบที่เริ่มแล้ว
              </span>
            </div>

            <div className="rounded-2xl border border-cp-success-border bg-cp-success-bg/60 p-4">
              <span className="text-xs font-semibold text-cp-success">มาเรียน (Present)</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-success tabular-nums">
                {data.summary.counts.present}
              </p>
            </div>

            <div className="rounded-2xl border border-cp-warning-border bg-cp-warning-bg/65 p-4">
              <span className="text-xs font-semibold text-cp-warning">สาย (Late)</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-warning tabular-nums">
                {data.summary.counts.late}
              </p>
            </div>

            <div className="rounded-2xl border border-cp-danger-border bg-cp-danger-bg/65 p-4">
              <span className="text-xs font-semibold text-cp-danger">ขาดเรียน (Absent)</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-danger tabular-nums">
                {data.summary.counts.absent}
              </p>
            </div>

            <div className="rounded-2xl border border-cp-border bg-cp-surface p-4 shadow-cp-sm">
              <span className="text-xs font-semibold text-cp-action-hover">ลา (Leave)</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-ink tabular-nums">
                {data.summary.counts.leave}
              </p>
            </div>

            <div className="rounded-2xl border border-cp-border bg-cp-surface p-4 shadow-cp-sm">
              <span className="text-xs font-semibold text-cp-muted">รอตรวจ (Pending)</span>
              <p className="mt-1.5 text-2xl font-bold text-cp-ink tabular-nums">
                {data.summary.counts.pending}
              </p>
            </div>
          </div>

          {/* Student Breakdown Table */}
          <div className={ui.tableWrap}>
            <div className="border-b border-cp-border bg-cp-surface px-5 py-3.5">
              <h3 className="text-sm font-semibold text-cp-ink">
                สถิติรายบุคคล ({data.students.length} คน)
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="px-4 py-3">รหัสนักศึกษา</th>
                    <th className="px-4 py-3">ชื่อ-นามสกุล</th>
                    <th className="px-3 py-3 text-center text-cp-success">มา</th>
                    <th className="px-3 py-3 text-center text-cp-warning">สาย</th>
                    <th className="px-3 py-3 text-center text-cp-danger">ขาด</th>
                    <th className="px-3 py-3 text-center text-cp-action-hover">ลา</th>
                    <th className="px-3 py-3 text-center text-cp-muted">รอตรวจ</th>
                    <th className="px-4 py-3 text-right">อัตราเข้าเรียน</th>
                    <th className="px-4 py-3 text-right">นอกห้อง (นาที)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-cp-muted">
                        ไม่พบข้อมูลนักศึกษาที่ตรงตามเงื่อนไข
                      </td>
                    </tr>
                  ) : (
                    data.students.map((student) => (
                      <tr key={student.studentCode}>
                        <td className="px-4 py-3 font-mono font-medium text-cp-ink">
                          {student.studentCode}
                        </td>
                        <td className="px-4 py-3 text-cp-muted">
                          {student.fullName ?? (
                            <span className="italic text-cp-muted">ยังไม่เข้าสู่ระบบ</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-success">
                          {student.counts.present}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-warning">
                          {student.counts.late}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-danger">
                          {student.counts.absent}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-action-hover">
                          {student.counts.leave}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-muted">
                          {student.counts.pending}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          <span
                            className={
                              student.counts.total - student.counts.pending <= 0
                                ? "text-cp-muted"
                                : student.attendanceRate >= 80
                                ? "text-cp-success"
                                : student.attendanceRate >= 50
                                  ? "text-cp-warning"
                                  : "text-cp-danger"
                            }
                          >
                            {formatRate(student.counts, student.attendanceRate)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-cp-muted">
                          {Math.floor(student.outOfRoomSeconds / 60)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Session Summary Table */}
          {data.sessions.length > 0 && (
            <div className={ui.tableWrap}>
              <div className="border-b border-cp-border bg-cp-surface px-5 py-3.5">
                <h3 className="text-sm font-semibold text-cp-ink">
                  สรุปรายคาบ ({data.sessions.length} คาบ)
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="px-4 py-3">วันที่</th>
                      <th className="px-4 py-3">ประเภท</th>
                      <th className="px-4 py-3">ห้องเรียน</th>
                      <th className="px-3 py-3 text-center text-cp-success">มา</th>
                      <th className="px-3 py-3 text-center text-cp-warning">สาย</th>
                      <th className="px-3 py-3 text-center text-cp-danger">ขาด</th>
                      <th className="px-3 py-3 text-center text-cp-action-hover">ลา</th>
                      <th className="px-3 py-3 text-center text-cp-muted">รอตรวจ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map((sess) => (
                      <tr key={sess.sessionId}>
                        <td className="px-4 py-3 font-medium text-cp-ink">{formatBuddhistDate(sess.onDate)}</td>
                        <td className="px-4 py-3">
                          {sess.kind === "exam" ? (
                            <span className={badgeClass("info")}>
                              สอบ: {sess.title ?? "สอบ"}
                            </span>
                          ) : (
                            <span className={badgeClass("neutral")}>
                              คาบเรียน
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-cp-muted">{sess.roomName}</td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-success">
                          {sess.counts.present}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-warning">
                          {sess.counts.late}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-danger">
                          {sess.counts.absent}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-action-hover">
                          {sess.counts.leave}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-cp-muted">
                          {sess.counts.pending}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
