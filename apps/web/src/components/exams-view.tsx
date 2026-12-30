"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { confirmAction, notify } from "@/components/notifications";
import { ApiError, apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { addDays, bangkokDate, formatDay } from "@/lib/time";
import type { CourseRules, Exam, Person, Room } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { DateInput, Select, TimeInput, SearchInput } from "./controls";
import { Dialog } from "./dialog";
import { fromRulesForm, RuleFields, toRulesForm, type RulesForm } from "./rule-fields";
import { Skeleton, TextBone, times } from "./skeleton";
import { LoadError } from "./retry-button";
import { useExamRights } from "./use-exam-rights";
import { useT } from "@/lib/i18n";

interface Data {
  exams: Exam[];
  rooms: Room[];
  teachers: Person[];
  rules: CourseRules;
}

interface ExamForm extends RulesForm {
  title: string;
  date: string;
  start: string;
  end: string;
  roomId: string;
  proctorIds: string[];
}

const statusOf = (exam: Exam, now: Date) =>
  new Date(exam.endsAt) <= now ? "ended" : new Date(exam.startsAt) <= now ? "live" : "upcoming";

const personName = (p: Person) => p.name ?? p.email;

export function ExamsView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useRemembered<Data>(`exams:${id}`);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // "new" = กำลังเพิ่ม, id = กำลังแก้คาบนั้น
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<ExamForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const limited = data != null && data.rules.maxMissed != null;
  const { rights, error: rightsError } = useExamRights(id, limited, version);
  // เก็บคาบสอบที่เปิดดูไว้จนหน้าต่างปิดเสร็จ
  const [barred, setBarred] = useState<{ exam: Exam; open: boolean } | null>(null);

  useEffect(() => {
    Promise.all([
      apiGet<Exam[]>(`/courses/${id}/exams`),
      apiGet<Room[]>("/rooms"),
      apiGet<Person[]>("/teachers"),
      apiGet<CourseRules>(`/courses/${id}/rules`),
    ])
      .then(([exams, rooms, teachers, rules]) => { setData({ exams, rooms, teachers, rules }); setError(null); })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, version, setData]);

  if (!data) return error ? <LoadError message={error} /> :  (
    <section className={ui.surface} aria-label={t("คาบสอบ")}>
      <div className={ui.sectionHeader}>
        <h2>{t("คาบสอบ")}</h2>
        <button type="button" disabled className={ui.btnPrimary}>{t("เพิ่มคาบสอบ")}</button>
      </div>
      <Skeleton>
        <ul className="cp-rows">
          {times(2, (index) => (
            <li key={index} className="flex-wrap">
              <div className="min-w-0 flex-[1_1_260px]">
                <p><TextBone className="w-32" /></p>
                <p className="text-sm"><TextBone className="w-56" /><br /><TextBone className="w-40" /><br /><TextBone className="w-80" /></p>
              </div>
              <div className="-mx-2.5 flex"><span className="cp-link"><TextBone className="w-5" /></span><span className="cp-link"><TextBone className="w-5" /></span></div>
            </li>
          ))}
        </ul>
      </Skeleton>
    </section>
  );

  const now = new Date();
  const upcoming = data.exams.filter((e) => statusOf(e, now) !== "ended");
  const past = data.exams.filter((e) => statusOf(e, now) === "ended").reverse();
  const locked = Boolean(data.exams.find((e) => e.id === editing)?.locked);

  function startNew() {
    setEditing("new");
    setFormError(null);
    setForm({
      title: "",
      date: addDays(bangkokDate(new Date()), 7),
      start: "09:00",
      end: "12:00",
      roomId: data!.rooms[0]?.id ?? "",
      ...toRulesForm(data!.rules),
      proctorIds: [],
    });
  }

  function startEdit(exam: Exam) {
    setEditing(exam.id);
    setFormError(null);
    setForm({
      title: exam.title,
      date: exam.onDate,
      start: exam.start,
      end: exam.end,
      roomId: exam.room.id,
      ...toRulesForm(exam),
      proctorIds: exam.proctors.map((p) => p.id),
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    const { title, date, start, end, roomId, proctorIds } = form;
    const send = (replaceClasses: boolean) => {
      const body = JSON.stringify({ title, date, start, end, roomId, ...fromRulesForm(form), proctorIds, replaceClasses });
      return editing === "new"
        ? apiFetch(`/courses/${id}/exams`, { method: "POST", body })
        : apiFetch(`/exams/${editing}`, { method: "PATCH", body });
    };
    setBusy(true);
    setFormError(null);
    try {
      try {
        await send(false);
      } catch (e) {
        // ทับคาบเรียนของวิชานี้ ถามก่อนว่าจะให้คาบสอบแทนไหม
        if (!(e instanceof ApiError) || e.code !== "REPLACES_CLASS") throw e;
        if (!(await confirmAction(e.message, { title: "ให้คาบสอบแทนคาบเรียน?", confirmLabel: "ใช้คาบสอบแทน" }))) return;
        await send(true);
      }
      notify(editing === "new" ? `เพิ่ม ${title} แล้ว` : `แก้ ${title} แล้ว`);
      setEditing(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setFormError(await handleApiError(e, router));
    } finally {
      setBusy(false);
    }
  }

  async function remove(exam: Exam) {
    if (!(await confirmAction(`${exam.title} ${formatDay(exam.onDate)} ${exam.start}–${exam.end}`, { title: "ลบคาบสอบนี้?", confirmLabel: "ลบ", danger: true }))) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/exams/${exam.id}`, { method: "DELETE" });
      notify(`ลบ ${exam.title} แล้ว`);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(await handleApiError(e, router));
    } finally {
      setBusy(false);
    }
  }

  const barredOf = (exam: Exam) => rights?.exams.find((item) => item.sessionId === exam.id)?.students;

  const examRow = (exam: Exam) => {
    const status = statusOf(exam, now);
    const lost = barredOf(exam);
    return (
      <li key={exam.id} className="flex-wrap">
        <div className="min-w-0 flex-[1_1_260px]">
          <p className="flex flex-wrap items-center gap-2.5">
            <strong className="font-semibold [overflow-wrap:anywhere]">{exam.title}</strong>
            {status === "live" && <span className={badgeClass("live")}>{t("กำลังสอบ")}</span>}
          </p>
          <p className="text-sm text-cp-muted">
            {t(formatDay(exam.onDate))} {exam.start}–{exam.end}, {t(roomLabel(exam.room.name))}
            <br />
            {t("คุมสอบ:")} {exam.proctors.length ? exam.proctors.map(personName).join(", ") : t("ยังไม่ได้เลือก")}
            <br />
            {t(`สายหลัง ${exam.lateAfterMin} นาที`)}, {t(exam.absentAfterMin === null ? "ขาดเมื่อหมดคาบ" : `ขาดหลัง ${exam.absentAfterMin} นาที`)}, {t(`นอกห้องเกิน ${exam.outOfRoomLimitMin} นาที`)}
            {lost?.length === 0 && <><br />{t("ทุกคนมีสิทธิ์สอบ")}</>}
          </p>
          {lost && lost.length > 0 && (
            <button type="button" className={`${ui.link} -ml-2.5 !text-cp-danger`} onClick={() => setBarred({ exam, open: true })}>{t(`หมดสิทธิ์สอบ ${lost.length} คน`)}</button>
          )}
        </div>
        <div className="-mx-2.5 flex flex-wrap">
          {status === "ended" ? (
            <Link className={ui.link} href={`/courses/${id}/reports?kind=exam&startDate=${exam.onDate}&endDate=${exam.onDate}`}>{t("ดูผล")}</Link>
          ) : (
            <>
              <button type="button" disabled={busy} className={ui.link} onClick={() => startEdit(exam)}>{t(exam.locked ? "เปลี่ยนคนคุมสอบ" : "แก้ไข")}</button>
              {!exam.locked && <button type="button" disabled={busy} className={ui.link} data-tone="quiet" onClick={() => void remove(exam)}>{t("ลบ")}</button>}
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      {(error ?? rightsError) && <p role="alert">{t((error ?? rightsError)!)}</p>}
      <section className={ui.surface} aria-labelledby="exams-title">
        <div className={ui.sectionHeader}>
          <h2 id="exams-title">{t("คาบสอบ")}</h2>
          <button type="button" className={ui.btnPrimary} onClick={startNew}>{t("เพิ่มคาบสอบ")}</button>
        </div>
        {upcoming.length === 0 ? <p className="text-cp-muted">{t("ยังไม่มีคาบสอบ")}</p> : <ul className="cp-rows">{upcoming.map(examRow)}</ul>}
      </section>
      {past.length > 0 && (
        <section className={ui.surface} aria-labelledby="past-exams-title">
          <h2 id="past-exams-title">{t("สอบไปแล้ว")}</h2>
          <ul className="cp-rows">{past.map(examRow)}</ul>
        </section>
      )}

      <Dialog open={editing !== null} title={t(editing === "new" ? "เพิ่มคาบสอบ" : locked ? "เปลี่ยนคนคุมสอบ" : "แก้คาบสอบ")} onClose={() => { if (!busy) setEditing(null); }}>
        {form && (
          <form onSubmit={save} className="grid gap-4">
            {locked ? <p className="text-cp-muted">{t("กล้องเริ่มเช็กชื่อแล้ว แก้ได้แค่คนคุมสอบ")}</p> : (
              <>
                <label className={ui.fieldLabel}>
                  {t("ชื่อการสอบ")}
                  <input required maxLength={100} placeholder={t("เช่น สอบกลางภาค")} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={ui.fieldLabel}>{t("วันที่")}<DateInput required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
                  <label className={ui.fieldLabel}>
                    {t("ห้อง")}
                    <Select required value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}>
                      {data.rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
                    </Select>
                  </label>
                  <label className={ui.fieldLabel}>{t("เริ่ม")}<TimeInput required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
                  <label className={ui.fieldLabel}>{t("จบ")}<TimeInput required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
                </div>
                <fieldset className="grid gap-4 border-t border-cp-border pt-4 sm:grid-cols-2">
                  <legend className="sr-only">{t("เกณฑ์ของคาบสอบ")}</legend>
                  <RuleFields form={form} onChange={setForm} />
                </fieldset>
              </>
            )}
            <Proctors teachers={data.teachers} selected={form.proctorIds} onChange={(proctorIds) => setForm({ ...form, proctorIds })} />
            {formError && <p role="alert">{t(formError)}</p>}
            <div className="flex flex-wrap justify-end gap-2.5">
              <button type="button" className={ui.btnSecondary} disabled={busy} onClick={() => setEditing(null)}>{t("ยกเลิก")}</button>
              <button className={ui.btnPrimary} disabled={busy}>{t(busy ? "กำลังบันทึก..." : "บันทึก")}</button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={barred?.open ?? false} title={t("หมดสิทธิ์สอบ")} onClose={() => setBarred((current) => current && { ...current, open: false })}>
        {barred && (
          <>
            <p className="font-medium [overflow-wrap:anywhere]">{barred.exam.title} {t(formatDay(barred.exam.onDate))}</p>
            <p className="text-sm text-cp-muted">{t(`ขาดและลาเกิน ${rights?.max ?? 0} ครั้ง นับเฉพาะคาบเรียนก่อนวันสอบ`)}</p>
            <ul className="cp-rows mt-2 max-h-[50vh] overflow-y-auto">
              {barredOf(barred.exam)?.map((student) => (
                <li key={student.studentCode}>
                  <div className="min-w-0 flex-1">
                    <strong className="mr-2.5 font-semibold [overflow-wrap:anywhere]">{student.fullName ?? t("ยังไม่มีชื่อ")}</strong><span className="text-cp-muted">{student.studentCode}</span>
                  </div>
                  <span className="whitespace-nowrap tabular-nums">{t(`${student.count} ครั้ง`)}</span>
                  <Link className={ui.link} href={`/courses/${id}/reports?kind=class&studentCode=${student.studentCode}`}>{t("ดูผล")}</Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Dialog>
    </>
  );
}

function Proctors({ teachers, selected, onChange }: { teachers: Person[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const shown = teachers.filter((teacher) => `${teacher.name ?? ""} ${teacher.email}`.toLowerCase().includes(search));
  return (
    <fieldset className="min-w-0 border-t border-cp-border pt-4">
      <legend className="sr-only">{t("อาจารย์คุมสอบ")}</legend>
      <div className="mb-2 flex min-h-11 flex-wrap items-center justify-between gap-2">
        <span className="font-medium" aria-hidden="true">{t("อาจารย์คุมสอบ ")}{selected.length > 0 && <span className="font-normal text-cp-muted">{t(`เลือก ${selected.length} คน`)}</span>}</span>
        {teachers.length > 8 && <SearchInput label={t("ค้นชื่ออาจารย์")} value={query} onChange={setQuery} />}
      </div>
      {teachers.length === 0 ? (
        <p className="text-cp-muted">{t("ยังไม่มีอาจารย์ในระบบ อาจารย์ต้องเข้าสู่ระบบก่อนถึงจะเลือกได้")}</p>
      ) : (
        <div className="grid max-h-52 gap-x-4 overflow-y-auto sm:grid-cols-2">
          {shown.map((teacher) => (
            <label key={teacher.id} className="flex min-h-10 min-w-0 items-center gap-2.5">
              <input
                type="checkbox"
                checked={selected.includes(teacher.id)}
                onChange={(event) => onChange(event.target.checked ? [...selected, teacher.id] : selected.filter((id) => id !== teacher.id))}
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{personName(teacher)}</span>
            </label>
          ))}
          {!shown.length && <p className="text-cp-muted">{t("ไม่พบ")}</p>}
        </div>
      )}
    </fieldset>
  );
}
