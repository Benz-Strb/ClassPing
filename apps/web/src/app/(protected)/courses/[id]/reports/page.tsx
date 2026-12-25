"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { DateRangeInput, Select } from "@/components/controls";
import { notify } from "@/components/notifications";
import { Tabs } from "@/components/tabs";
import { API_URL, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { REPORT_FRESH_MS } from "@/lib/memory";
import { buildReportQuery, formatRate, rateOf, type AttendanceCounts, type ReportData, type ReportFilters, type SessionSummary, type StudentReport, type StudentSessionStatus } from "@/lib/reports";
import { supabase } from "@/lib/supabase";
import { bangkokDate, formatDay, formatTime } from "@/lib/time";
import { ui } from "@/lib/ui";
import { TableSkeleton, TextBone, titleWidth } from "@/components/skeleton";
import { useT } from "@/lib/i18n";

const EMPTY: ReportFilters = { kind: "all", sessionId: "", startDate: "", endDate: "", studentCode: "" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const on = (active: unknown) => (active ? "is-on" : "");
type View = "students" | "sessions" | "grid";

const COUNTS: { key: keyof AttendanceCounts; label: string; className?: string }[] = [
  { key: "present", label: "มา" },
  { key: "late", label: "สาย", className: "text-cp-warning" },
  { key: "absent", label: "ขาด", className: "text-cp-danger" },
  { key: "leave", label: "ลา" },
  { key: "pending", label: "รอตรวจ" },
];

const CELLS: Record<StudentSessionStatus["status"], { label: string; className: string }> = {
  present: { label: "มา", className: "bg-cp-present" },
  late: { label: "สาย", className: "bg-cp-late" },
  absent: { label: "ขาด", className: "bg-cp-absent" },
  leave: { label: "ลา", className: "bg-cp-leave" },
  pending: { label: "รอตรวจ", className: "bg-cp-pending" },
  unrecorded: { label: "ไม่มีผล", className: "border border-cp-border bg-cp-surface" },
};

export default function CourseReportsPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();

  // ลิงก์จากหน้าอื่นใส่ตัวกรองมาให้ได้
  const [filters, setFilters] = useState<ReportFilters>(() => {
    const kind = params.get("kind");
    const date = (name: string) => { const value = params.get(name) ?? ""; return DATE.test(value) ? value : ""; };
    return { kind: kind === "class" || kind === "exam" ? kind : "all", sessionId: "", startDate: date("startDate"), endDate: date("endDate"), studentCode: params.get("studentCode") ?? "" };
  });
  const [data, setData] = useRemembered<ReportData>(`report:${id}:${buildReportQuery(filters)}`, { keep: true });
  const [options, setOptions] = useState<{ sessions: SessionSummary[]; students: StudentReport[] }>({ sessions: [], students: [] });
  const optionsLoaded = useRef(false);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("students");
  const [byName, setByName] = useState(false);
  const filtered = buildReportQuery(filters) !== "";

  useEffect(() => {
    let cancelled = false;
    const path = `/courses/${id}/reports/attendance`;
    const query = buildReportQuery(filters);
    const keepOptions = (report: ReportData) => { optionsLoaded.current = true; setOptions({ sessions: report.sessions, students: [...report.students].sort((a, b) => (a.fullName ?? "").localeCompare(b.fullName ?? "", "th") || a.studentCode.localeCompare(b.studentCode)) }); };
    apiGet<ReportData>(path + query, REPORT_FRESH_MS)
      .then((report) => {
        if (cancelled) return;
        setData(report);
        setError(null);
        setLoading(false);
        if (!query) keepOptions(report);
      })
      .catch(async (e: unknown) => {
        if (cancelled) return;
        setError(await handleApiError(e, router));
        // ตัวกรองเดิมยังดูของล่าสุดได้ ตัวกรองใหม่ไม่เอาของเก่ามาแทน
        setData((current) => current);
        setLoading(false);
      });
    if (query && !optionsLoaded.current) apiGet<ReportData>(path, REPORT_FRESH_MS).then((report) => { if (!cancelled) keepOptions(report); }).catch(() => {});
    return () => { cancelled = true; };
  }, [id, filters, router, setData]);

  function apply(next: ReportFilters) {
    if (buildReportQuery(next) === buildReportQuery(filters)) return;
    setLoading(true);
    setFilters(next);
  }

  async function download(type: "csv" | "pdf") {
    setDownloading(type);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(`${API_URL}/courses/${id}/reports/attendance/${type}${buildReportQuery(filters)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("ดาวน์โหลดไฟล์ไม่สำเร็จ");
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `attendance-report-${data?.course.code ?? id}-${bangkokDate(new Date())}.${type}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : "ดาวน์โหลดไฟล์ไม่สำเร็จ", "error");
    } finally {
      setDownloading(null);
    }
  }

  // อัตราต่ำสุดขึ้นก่อน คนที่ยังไม่มีผลอยู่ท้าย
  const students = [...(data?.students ?? [])].sort((a, b) =>
    (byName ? 0 : (rateOf(a.counts) ?? 101) - (rateOf(b.counts) ?? 101))
    || (a.fullName ?? "").localeCompare(b.fullName ?? "", "th") || a.studentCode.localeCompare(b.studentCode));
  const sessions = [...(data?.sessions ?? [])].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const canExport = downloading === null && !loading && data !== null;

  return (
    <>
      <section className={ui.surface} aria-labelledby="report-title" aria-busy={loading}>
        <div className={ui.sectionHeader}>
          <h2 id="report-title">{t("รายงานการเข้าเรียน")}</h2>
          <div className="flex flex-wrap gap-2.5">
            {(["csv", "pdf"] as const).map((type) => (
              <button key={type} type="button" className={ui.btnSecondary} disabled={!canExport} onClick={() => void download(type)}>
                {t(downloading === type ? "กำลังส่งออก..." : `ส่งออก ${type.toUpperCase()}`)}
              </button>
            ))}
          </div>
        </div>
        {error && <p role="alert">{t(error)}</p>}
        {(data || !error) && (
          <dl className={`flex flex-wrap gap-y-4 transition-opacity ${loading && data ? "opacity-50" : ""}`}>
            <Total label={t("อัตราเข้าเรียน")} value={data && formatRate(data.summary.counts, data.summary.attendanceRate)} large />
            {COUNTS.map((item) => <Total key={item.key} label={t(item.label)} value={data && data.summary.counts[item.key]} />)}
            <Total label={t("คาบ")} value={data && data.summary.totalSessions} />
          </dl>
        )}
      </section>

      <section className={ui.surface} aria-label={t("รายละเอียดการเข้าเรียน")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <Tabs plain label={t("มุมมองรายงาน")} value={view} onChange={setView} options={[{ value: "students", label: t("รายคน") }, { value: "sessions", label: t("รายคาบ") }, { value: "grid", label: t("ตารางสี") }]} />
          {view !== "sessions" && (
            <Select aria-label={t("เรียงตาม")} className="max-sm:w-full" value={byName ? "name" : "rate"} onChange={(e) => setByName(e.target.value === "name")}>
              <option value="rate">{t("เรียงตามอัตราต่ำสุด")}</option>
              <option value="name">{t("เรียงตามชื่อ")}</option>
            </Select>
          )}
        </div>
        <div role="group" aria-label={t("ตัวกรอง")} className="cp-filters mb-3">
          <Select aria-label={t("นักศึกษา")} className={`max-sm:col-span-2 sm:flex-[1_1_9rem] ${on(filters.studentCode)}`} value={filters.studentCode} onChange={(e) => apply({ ...filters, studentCode: e.target.value })}>
            <option value="">{t("ทุกคน")}</option>
            {filters.studentCode && !options.students.some((student) => student.studentCode === filters.studentCode) && <option value={filters.studentCode}>{filters.studentCode}</option>}
            {options.students.map((student) => <option key={student.studentCode} value={student.studentCode}>{student.fullName ? `${student.fullName} ${student.studentCode}` : student.studentCode}</option>)}
          </Select>
          <Select aria-label={t("ประเภท")} className={`sm:flex-[1_1_9rem] ${on(filters.kind !== "all")}`} value={filters.kind} onChange={(e) => apply({ ...filters, kind: e.target.value as ReportFilters["kind"], sessionId: "" })}>
            <option value="all">{t("ทุกประเภท")}</option>
            <option value="class">{t("คาบเรียน")}</option>
            <option value="exam">{t("คาบสอบ")}</option>
          </Select>
          <Select aria-label={t("คาบ")} className={`sm:flex-[1_1_9rem] ${on(filters.sessionId)}`} value={filters.sessionId} onChange={(e) => apply({ ...filters, sessionId: e.target.value })}>
            <option value="">{t("ทุกคาบ")}</option>
            {options.sessions.filter((session) => filters.kind === "all" || session.kind === filters.kind).map((session) => (
              <option key={session.sessionId} value={session.sessionId}>{t(sessionName(session))}</option>
            ))}
          </Select>
          <DateRangeInput label={t("ช่วงวันที่")} empty={t("ทุกวัน")} className={`max-sm:col-span-2 sm:flex-[1_1_13rem] ${on(filters.startDate || filters.endDate)}`} from={filters.startDate} to={filters.endDate} onChange={(startDate, endDate) => apply({ ...filters, startDate, endDate })} />
          {filtered && <button type="button" className={`${ui.link} max-sm:col-span-2`} onClick={() => apply(EMPTY)}>{t("ล้างตัวกรอง")}</button>}
        </div>

        {!data && !error && (
          <TableSkeleton
            head={[{ label: t("นักศึกษา") }, ...[...COUNTS.map((item) => t(item.label)), t("นอกห้อง (นาที)"), t("อัตรา")].map((label) => ({ label, className: "!text-right" }))]}
            cells={(index) => (
              <>
                <td><TextBone className={`mr-2.5 ${titleWidth(index)}`} /><TextBone className="w-18" /></td>
                {[...COUNTS.map((item) => item.key), "out"].map((key) => <td key={key} className={number}><TextBone className="w-4" /></td>)}
                <td className={number}><TextBone className="w-9" /></td>
              </>
            )}
          />
        )}
        {data && (
          <div className={`transition-opacity ${loading ? "opacity-50" : ""}`}>
            {(view === "sessions" ? sessions : students).length === 0 ? (
              <p className="py-3 text-cp-muted">{t(filtered ? "ไม่พบข้อมูลตามตัวกรองนี้" : "ยังไม่มีข้อมูล")}</p>
            ) : view === "students" ? <StudentTable students={students} /> : view === "sessions" ? <SessionTable sessions={sessions} /> : <StatusGrid students={students} sessions={sessions} />}
          </div>
        )}
      </section>
    </>
  );
}

const sessionName = (session: { onDate: string; startsAt: string; kind: string; title: string | null }) =>
  `${formatDay(session.onDate)} ${formatTime(session.startsAt)}${session.kind === "exam" ? `, ${session.title || "สอบ"}` : ""}`;

function Total({ label, value, large = false }: { label: string; value: string | number | null; large?: boolean }) {
  return (
    <div className="flex min-w-[96px] flex-col-reverse justify-end border-l border-cp-border px-5 first:border-0 first:pl-0">
      <dt className="text-sm text-cp-muted">{label}</dt>
      <dd className={`font-display leading-tight font-semibold tabular-nums ${large ? "text-[32px]" : "text-[24px] pt-2"}`}>{value === null ? <TextBone className={large ? "w-20" : "w-7"} /> : typeof value === "number" ? value.toLocaleString("th-TH") : value}</dd>
    </div>
  );
}

const number = "text-right tabular-nums";

function CountCells({ counts }: { counts: AttendanceCounts }) {
  return COUNTS.map((item) => <td key={item.key} className={`${number} ${counts[item.key] ? item.className ?? "" : "text-cp-muted"}`}>{counts[item.key]}</td>);
}

function StudentTable({ students }: { students: StudentReport[] }) {
  const t = useT();
  return (
    <div className={ui.tableWrap}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("นักศึกษา")}</th>
            {COUNTS.map((item) => <th key={item.key} scope="col" className="!text-right">{t(item.label)}</th>)}
            <th scope="col" className="!text-right">{t("นอกห้อง (นาที)")}</th>
            <th scope="col" className="!text-right">{t("อัตรา")}</th>
          </tr>
        </thead>
        <tbody>
          {students.map((student) => (
            <tr key={student.studentCode}>
              <td><strong className="mr-2.5 font-semibold">{student.fullName ?? t("ยังไม่มีชื่อ")}</strong><span className="text-cp-muted">{student.studentCode}</span></td>
              <CountCells counts={student.counts} />
              <td className={number}>{Math.round(student.outOfRoomSeconds / 60)}</td>
              <td className={`${number} font-semibold`}>{formatRate(student.counts, student.attendanceRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionTable({ sessions }: { sessions: SessionSummary[] }) {
  const t = useT();
  return (
    <div className={ui.tableWrap}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("คาบ")}</th>
            <th scope="col">{t("ห้อง")}</th>
            {COUNTS.map((item) => <th key={item.key} scope="col" className="!text-right">{t(item.label)}</th>)}
            <th scope="col" className="!text-right">{t("อัตรา")}</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => {
            const rate = rateOf(session.counts);
            return (
              <tr key={session.sessionId}>
                <td><strong className="font-semibold">{t(sessionName(session))}</strong></td>
                <td>{session.roomName}</td>
                <CountCells counts={session.counts} />
                <td className={`${number} font-semibold`}>{rate === null ? "-" : `${Math.round(rate)}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// หนึ่งแถวคือหนึ่งคน หนึ่งช่องคือหนึ่งคาบ เก่าอยู่ซ้าย
function StatusGrid({ students, sessions }: { students: StudentReport[]; sessions: SessionSummary[] }) {
  const t = useT();
  const ordered = [...sessions].reverse();
  return (
    <>
      <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-cp-muted">
        {Object.entries(CELLS).map(([key, cell]) => <li key={key} className="flex items-center gap-2"><span className={`size-3 rounded ${cell.className}`} />{t(cell.label)}</li>)}
      </ul>
      <div className={ui.tableWrap}>
        <table className="!w-auto">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-1 bg-cp-surface">{t("นักศึกษา")}</th>
              {ordered.map((session) => <th key={session.sessionId} scope="col" className="!px-0.5 !text-center tabular-nums">{Number(session.onDate.slice(8))}/{Number(session.onDate.slice(5, 7))}</th>)}
            </tr>
          </thead>
          <tbody>
            {students.map((student) => {
              const statuses = new Map(student.sessions.map((session) => [session.sessionId, session.status]));
              const name = student.fullName ?? student.studentCode;
              return (
                <tr key={student.studentCode}>
                  <th scope="row" className="sticky left-0 z-1 !border-b-0 bg-cp-surface !py-1 !text-[15px] !text-cp-ink max-sm:max-w-36 max-sm:truncate">{name}</th>
                  {ordered.map((session) => {
                    const cell = CELLS[statuses.get(session.sessionId) ?? "unrecorded"];
                    return (
                      <td key={session.sessionId} className="!px-0.5 !py-1">
                        <span role="img" aria-label={t(cell.label)} data-tip={`${name}\n${t(sessionName(session))}\n${t(cell.label)}`} className={`mx-auto block h-6 w-8 rounded-md ${cell.className}`} />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
