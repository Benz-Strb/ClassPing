"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { DateRangeInput, NumberInput } from "@/components/controls";
import { ExportPreviewDialog } from "@/components/export-preview";
import { Icon } from "@/components/icon";
import { MultiSelect } from "@/components/multi-select";
import { notify } from "@/components/notifications";
import { TextBone } from "@/components/skeleton";
import { useWebUser } from "@/components/web-access";
import { API_URL, apiFetch, apiGet } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import {
  buildExportQuery, datePresets, DEFAULT_FILE, describeFilters, exportProblem, EXTRAS, FORMATS, keysOf, NO_FILTERS, PARTS, partsOf, RESULTS, SORTS, SOURCES,
  type ExportFile, type ExportFilters, type ExportPreview, type Part,
} from "@/lib/export";
import { useT } from "@/lib/i18n";
import { REPORT_FRESH_MS } from "@/lib/memory";
import type { ReportData } from "@/lib/reports";
import { supabase } from "@/lib/supabase";
import { bangkokDate, formatDay, formatTime, WEEKDAYS } from "@/lib/time";
import { ui } from "@/lib/ui";
import "@/components/export.css";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((value) => value !== item) : [...list, item]);
const FAILED = "ดาวน์โหลดไฟล์ไม่สำเร็จ";

// ตัวเลขจริงมาจากเซิร์ฟเวอร์ รอให้หยุดกดก่อนค่อยถาม
function usePreview(id: string, query: string | null) {
  const router = useRouter();
  const [state, setState] = useState<{ query: string | null; data: ExportPreview | null; error: string | null }>({ query: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(false);

  useEffect(() => {
    if (query === null) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      asked.current = true;
      apiFetch<ExportPreview>(`/courses/${id}/reports/attendance/preview${query}`, { signal: abort.signal })
        .then((data) => { if (!abort.signal.aborted) setState({ query, data, error: null }); })
        .catch(async (e: unknown) => {
          if (abort.signal.aborted) return;
          const error = await handleApiError(e, router);
          if (!abort.signal.aborted) setState({ query, data: null, error });
        });
    }, asked.current ? 250 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [id, query, attempt, router]);

  return { data: state.data, error: state.query === query ? state.error : null, fresh: state.query === query && state.data !== null, retry: () => { setState((old) => ({ ...old, query: null, error: null })); setAttempt((count) => count + 1); } };
}

export default function ExportReportPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  // เหตุผลการลาให้เฉพาะอาจารย์
  const teacher = useWebUser()?.role === "teacher";

  // มาจากหน้ารายงานพร้อมตัวกรองที่เลือกไว้
  const [filters, setFilters] = useState<ExportFilters>(() => {
    const kind = params.get("kind");
    const date = (name: string) => { const value = params.get(name) ?? ""; return DATE.test(value) ? value : ""; };
    const one = (name: string) => { const value = params.get(name); return value ? [value] : []; };
    return { ...NO_FILTERS, kind: kind === "class" || kind === "exam" ? kind : "all", from: date("startDate"), to: date("endDate"), students: one("studentCode"), sessions: one("sessionId") };
  });
  const [file, setFile] = useState<ExportFile>(DEFAULT_FILE);
  const [options, setOptions] = useState<Pick<ReportData, "students" | "sessions">>({ students: [], sessions: [] });
  const [downloading, setDownloading] = useState(false);
  const pushed = useRef(false);

  const { format } = file;
  const parts = partsOf(file);
  const query = buildExportQuery(filters, file);
  const preview = usePreview(id, parts.length ? `${query}&format=${format}` : null);
  const problem = exportProblem(file, preview.fresh ? preview.data : null);
  const change = (next: Partial<ExportFilters>) => setFilters((old) => ({ ...old, ...next }));
  const changeFile = (next: Partial<ExportFile>) => setFile((old) => ({ ...old, ...next }));

  useEffect(() => {
    let cancelled = false;
    apiGet<ReportData>(`/courses/${id}/reports/attendance`, REPORT_FRESH_MS)
      .then((report) => {
        if (cancelled) return;
        setOptions({
          students: [...report.students].sort((a, b) => a.studentCode.localeCompare(b.studentCode)),
          sessions: report.sessions.filter((session) => Date.parse(session.startsAt) <= Date.now()).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id]);

  const students = options.students.map((student) => ({ value: student.studentCode, label: student.fullName ?? student.studentCode, detail: student.fullName ? student.studentCode : "" }));
  const sessions = options.sessions.map((session) => ({
    value: session.sessionId,
    label: t(`${formatDay(session.onDate)}${session.kind === "exam" ? `, ${session.title || "สอบ"}` : ""}`),
    detail: `${formatTime(session.startsAt)}–${formatTime(session.endsAt)}`,
  }));
  const days = [...new Set(options.sessions.map((session) => new Date(`${session.onDate}T00:00:00Z`).getUTCDay()))].sort();
  const rooms = [...new Set(options.sessions.map((session) => session.roomName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
  const said = describeFilters(filters, (code) => students.find((student) => student.value === code)?.label ?? code);

  const open = params.get("preview") === "1";
  const show = () => {
    const next = new URLSearchParams(params);
    next.set("preview", "1");
    pushed.current = true;
    window.history.pushState(null, "", `?${next}`);
  };
  // กดย้อนกลับของเบราว์เซอร์ก็ปิดตัวอย่างเหมือนกัน
  const hide = () => {
    // กดปิดซ้ำเร็ว ๆ ต้องไม่ย้อนเลยไปอีกหน้า
    if (pushed.current) { pushed.current = false; window.history.back(); return; }
    const next = new URLSearchParams(params);
    next.delete("preview");
    window.history.replaceState(null, "", `?${next}`);
  };

  async function download() {
    setDownloading(true);
    try {
      const path = `${API_URL}/courses/${id}/reports/attendance`;
      const info = preview.fresh ? preview.data! : await apiFetch<ExportPreview>(`/courses/${id}/reports/attendance/preview${query}&format=${format}`);
      if (exportProblem(file, info)) return;
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch(`${path}/${format}${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(FAILED);
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = info.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      notify("ดาวน์โหลดแล้ว");
    } catch {
      notify(FAILED, "error");
    } finally {
      setDownloading(false);
    }
  }

  const blocked = problem !== "" || preview.error !== null || (!preview.data && !preview.fresh);
  const downloadLabel = t(downloading ? "กำลังดาวน์โหลด..." : `ดาวน์โหลด ${FORMATS[format].name}`);
  const count = (value: ReactNode) => <dd className="min-w-0 [overflow-wrap:anywhere]">{value === null ? <TextBone className="w-20" /> : <span key={typeof value === "string" ? value : undefined} className="cp-fade">{value}</span>}</dd>;
  const data = preview.data;

  return (
    <div className="grid items-start gap-5 max-lg:pb-16 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className={ui.surface} aria-labelledby="export-title">
        <Link href={`/courses/${id}/reports`} className="cp-link -ml-2.5 !min-h-9 gap-1 !px-2"><Icon name="left" className="size-4" />{t("รายงาน")}</Link>
        <h2 id="export-title" className="mb-1">{t("ส่งออกรายงาน")}</h2>

        <Group title={t("ไฟล์")}>
          <div role="group" aria-label={t("ชนิดไฟล์")} className="grid grid-cols-3 gap-2 sm:col-span-2 sm:gap-2.5">
            {keysOf(FORMATS).map((key) => (
              <button key={key} type="button" className="cp-pick cp-pick-file" aria-pressed={format === key} onClick={() => changeFile({ format: key })}>{FORMATS[key].name}</button>
            ))}
          </div>
        </Group>

        <Group title={t("นักศึกษา")}>
          <Field label={t("รายชื่อ")}>
            <MultiSelect label={t("รายชื่อ")} empty={t("ทุกคน")} search={t("ชื่อหรือรหัสนักศึกษา")} chosen={(total) => t(`เลือก ${total} คน`)} options={students} value={filters.students} onChange={(value) => change({ students: value })} />
          </Field>
          <Field label={t("อัตราเข้าเรียน")}>
            <div className="cp-rate" data-open={filters.rate !== "all"}>
              <Segmented label={t("อัตราเข้าเรียน")} value={filters.rate} options={{ all: t("ทั้งหมด"), below: t("ต่ำกว่า"), from: t("ตั้งแต่") }} onChange={(rate) => change({ rate })} />
              <div inert={filters.rate === "all"}>
                <NumberInput aria-label={t("อัตรา (%)")} className="cp-wide" min={5} max={100} step={5} value={filters.percent || ""} onChange={(event) => change({ percent: clamp(event.target.value, 100) })} />
              </div>
            </div>
          </Field>
          <div className="grid gap-x-5 gap-y-3.5 sm:col-span-2 sm:grid-cols-3">
            <Minimum label={t("ขาดตั้งแต่ (ครั้ง)")} value={filters.minAbsent} onChange={(minAbsent) => change({ minAbsent })} />
            <Minimum label={t("สายตั้งแต่ (ครั้ง)")} value={filters.minLate} onChange={(minLate) => change({ minLate })} />
            <Minimum label={t("นอกห้องตั้งแต่ (นาที)")} step={5} value={filters.minOut} onChange={(minOut) => change({ minOut })} />
          </div>
        </Group>

        <Group title={t("คาบ")}>
          <Field label={t("ช่วงวันที่")}>
            <DateRangeInput label={t("ช่วงวันที่")} empty={t("ทุกวัน")} presets={datePresets(bangkokDate(new Date()))} className={`w-full ${filters.from || filters.to ? "is-on" : ""}`} from={filters.from} to={filters.to} onChange={(from, to) => change({ from, to })} />
          </Field>
          <Field label={t("เลือกคาบ")}>
            <MultiSelect label={t("เลือกคาบ")} empty={t("ทุกคาบ")} chosen={(total) => t(`เลือก ${total} คาบ`)} options={sessions} value={filters.sessions} onChange={(value) => change({ sessions: value })} />
          </Field>
          <Field label={t("ประเภท")}>
            <Segmented label={t("ประเภท")} value={filters.kind} options={{ all: t("ทั้งหมด"), class: t("คาบเรียน"), exam: t("คาบสอบ") }} onChange={(kind) => change({ kind })} />
          </Field>
          {days.length > 1 && (
            <Field label={t("วันที่สอน")}>
              <Picks label={t("วันที่สอน")} options={days.map((day) => [day, t(WEEKDAYS[day])])} value={filters.days} onChange={(value) => change({ days: value })} />
            </Field>
          )}
          {rooms.length > 1 && (
            <Field label={t("ห้อง")} wide>
              <Picks label={t("ห้อง")} options={rooms.map((room) => [room, room])} value={filters.rooms} onChange={(value) => change({ rooms: value })} />
            </Field>
          )}
        </Group>

        <Group title={t("ผลเข้าเรียน")} hint={t("ใช้กับตารางรายครั้ง")}>
          <Field label={t("ผล")} wide>
            <Picks label={t("ผล")} options={keysOf(RESULTS).map((key) => [key, t(RESULTS[key])])} value={filters.results} onChange={(value) => change({ results: value.length === keysOf(RESULTS).length ? [] : value })} />
          </Field>
          <Field label={t("ที่มาของผล")} wide>
            <Segmented label={t("ที่มาของผล")} value={filters.source} options={{ all: t(SOURCES.all), camera: t(SOURCES.camera), leave: t(SOURCES.leave), teacher: t(SOURCES.teacher) }} onChange={(source) => change({ source })} />
          </Field>
        </Group>

        <Group title={t("ข้อมูลในไฟล์")}>
          {format === "csv" ? (
            <Field label={t("ตาราง")} wide>
              <Segmented label={t("ตาราง")} value={file.table} options={{ students: t(PARTS.students), sessions: t(PARTS.sessions), grid: t(PARTS.grid), log: t(PARTS.log) }} onChange={(table) => changeFile({ table })} />
            </Field>
          ) : (
            <Checks label={t(format === "pdf" ? "หน้าในไฟล์" : "แผ่นในไฟล์")} options={keysOf(PARTS).map((key) => [key, t(PARTS[key])])} value={file.parts[format]} onChange={(value: Part[]) => changeFile({ parts: { ...file.parts, [format]: value } })} />
          )}
          <Checks label={t("ข้อมูลเพิ่มเติม")} options={keysOf(EXTRAS).filter((key) => teacher || key !== "reason").map((key) => [key, t(EXTRAS[key])])} value={file.extra} onChange={(extra) => changeFile({ extra })} hint={teacher ? t("เหตุผลการลาเป็นเรื่องส่วนตัวของนักศึกษา เลือกเมื่อจำเป็น") : undefined} />
          <Field label={t("เรียงนักศึกษา")} wide>
            <Segmented label={t("เรียงนักศึกษา")} value={file.sort} options={{ code: t(SORTS.code), name: t(SORTS.name), rate: t(SORTS.rate) }} onChange={(sort) => changeFile({ sort })} />
          </Field>
        </Group>
      </section>

      <aside className={`${ui.surface} !px-5 !py-5 lg:sticky lg:top-5`} aria-label={t("ไฟล์ที่จะได้")} aria-busy={!preview.fresh}>
        <h2 className="mb-3">{t("ไฟล์ที่จะได้")}</h2>
        <dl className="mb-4 grid grid-cols-[86px_minmax(0,1fr)] gap-x-3 gap-y-2 [&>dt]:text-cp-muted">
          <dt>{t("ชื่อไฟล์")}</dt>{count(data && data.fileName)}
          <dt>{t("นักศึกษา")}</dt>{count(data && t(`${data.students} คน`))}
          <dt>{t("คาบ")}</dt>{count(data && t(`${data.sessions} คาบ`))}
          {format === "pdf" && <><dt>{t("จำนวน")}</dt>{count(data && data.pageCount > 0 ? t(`${data.pageCount} หน้า`) : null)}</>}
          {format === "csv" && <><dt>{t("จำนวน")}</dt>{count(data && t(`${data.rows.toLocaleString("en-US")} แถว`))}</>}
          <dt>{t(format === "csv" ? "ตาราง" : format === "pdf" ? "หน้า" : "แผ่น")}</dt>{count(parts.length ? parts.map((part, index) => <span key={part}><span className="whitespace-nowrap">{t(PARTS[part])}{index < parts.length - 1 && ","}</span> </span>) : "-")}
          <dt>{t("ตัวกรอง")}</dt>{count(said.map(t).join(", ") || t("ไม่ได้กรอง"))}
        </dl>
        {problem && <p role="status" className="cp-fade mb-3 !text-cp-danger">{t(problem)}</p>}
        {preview.error && <div role="alert" className="mb-3">{t(preview.error)} <button type="button" className="min-h-8 underline" onClick={preview.retry}>{t("ลองใหม่")}</button></div>}
        <div className="cp-export-actions">
          <button type="button" className={ui.btnPrimary} disabled={blocked} onClick={show}>{t("ดูตัวอย่าง")}</button>
          <button type="button" className={ui.btnSecondary} disabled={blocked || downloading} onClick={() => void download()}>{downloadLabel}</button>
        </div>
        {said.length > 0 && <button type="button" className={`${ui.link} cp-fade mt-1.5 w-full`} onClick={() => setFilters(NO_FILTERS)}>{t("ล้างตัวกรอง")}</button>}
      </aside>

      <ExportPreviewDialog open={open && !problem && !preview.error} preview={preview.fresh ? data : null} format={format} filters={said.map(t).join(", ")} onClose={hide}>
        <button type="button" className={ui.btnPrimary} disabled={blocked || downloading} onClick={() => void download()}>{downloadLabel}</button>
      </ExportPreviewDialog>
    </div>
  );
}

const clamp = (value: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(value)) || 0));

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-7 gap-y-3.5 border-t border-cp-border py-6 first-of-type:border-t-0 first-of-type:pt-4 last:pb-1 md:grid-cols-[132px_minmax(0,1fr)]">
      <div>
        <h3>{title}</h3>
        {hint && <p className="text-sm text-cp-muted">{hint}</p>}
      </div>
      <div className="grid items-start gap-x-5 gap-y-4.5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <p className="mb-1.5 text-sm text-cp-muted">{label}</p>
      {children}
    </div>
  );
}

// ปุ่มเลือกได้ค่าเดียว พื้นสีเลื่อนตามค่าที่เลือก
function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  const keys = keysOf(options);
  return (
    <div role="group" aria-label={label} className="cp-seg" style={{ "--n": keys.length, "--i": keys.indexOf(value) } as React.CSSProperties}>
      {keys.map((key) => <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{options[key]}</button>)}
    </div>
  );
}

// ไม่เลือกเลยคือทั้งหมด
function Picks<T extends string | number>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T[]; onChange: (value: T[]) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([key, text]) => <button key={key} type="button" className="cp-pick" aria-pressed={value.includes(key)} onClick={() => onChange(toggle(value, key))}>{text}</button>)}
    </div>
  );
}

function Checks<T extends string>({ label, options, value, onChange, hint }: { label: string; options: [T, string][]; value: T[]; onChange: (value: T[]) => void; hint?: string }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1 text-sm text-cp-muted">{label}</legend>
      <div className="grid grid-cols-2 gap-x-5">
        {options.map(([key, text]) => (
          <label key={key} className="flex min-h-10 cursor-pointer items-center gap-2.5">
            <input type="checkbox" checked={value.includes(key)} onChange={() => onChange(toggle(value, key))} />
            {text}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1 text-sm text-cp-muted">{hint}</p>}
    </fieldset>
  );
}

function Minimum({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (value: number) => void }) {
  return (
    <label className="min-w-0 text-sm text-cp-muted">
      <span className="mb-1.5 block">{label}</span>
      <NumberInput className={`cp-wide text-[15px] text-cp-ink ${value ? "is-on" : ""}`} min={0} max={999} step={step} placeholder="0" value={value || ""} onChange={(event) => onChange(clamp(event.target.value, 999))} />
    </label>
  );
}
