"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { confirmAction, notify } from "@/components/notifications";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { addDays, bangkokDate, formatDay, formatTime, WEEKDAYS } from "@/lib/time";
import type { Course, Override, Room, Schedule, SessionView } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { Select, TimeInput } from "./controls";
import { Dialog } from "./dialog";
import { ExamBadge } from "./exam-badge";
import { TimetableImport } from "./timetable-import";
import { useWebUser } from "./web-access";
import { WeeklyTimetable } from "./weekly-timetable";
import { Bone, ListSkeleton, Skeleton, TextBone, times } from "./skeleton";
import { useT } from "@/lib/i18n";

interface Data {
  course: Course;
  schedules: Schedule[];
  rooms: Room[];
  sessions: SessionView[];
  overrides: Override[];
}

interface SlotForm {
  weekday: number;
  startTime: string;
  endTime: string;
  roomId: string;
}

// ฟอร์มที่เปิดอยู่: เพิ่ม/แก้ตารางประจำ หรือเปลี่ยนเฉพาะคาบวันนั้น
type Editing =
  | { kind: "slot"; id: string | null; form: SlotForm }
  | { kind: "day"; session: SessionView; form: SlotForm };

type DayRow =
  | { kind: "session"; key: string; session: SessionView; changed: boolean }
  | { kind: "cancelled"; key: string; schedule: Schedule; onDate: string }
  | { kind: "replaced"; key: string; onDate: string; start: string; end: string };

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function ScheduleView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const user = useWebUser();
  const [data, setData] = useRemembered<Data>(`schedule:${id}`);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const from = bangkokDate(new Date());
    const to = addDays(from, 6);
    const range = `from=${from}&to=${to}`;
    Promise.all([
      apiGet<Course>(`/courses/${id}`),
      apiGet<Schedule[]>(`/courses/${id}/schedules`),
      apiGet<Room[]>("/rooms"),
      apiGet<SessionView[]>(`/courses/${id}/sessions?${range}`),
      apiGet<Override[]>(`/courses/${id}/overrides?${range}`),
    ])
      .then(([course, schedules, rooms, sessions, overrides]) => {
        setData({ course, schedules, rooms, sessions, overrides });
        setError(null);
      })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, version, setData]);

  async function run(action: () => Promise<unknown>, done: string, onError = setError) {
    setBusy(true);
    onError(null);
    try {
      await action();
      setOpen(false);
      notify(done);
      setVersion((v) => v + 1);
    } catch (e) {
      onError(await handleApiError(e, router));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <p role="alert">{t(error)}</p> : <ScheduleSkeleton />;

  function edit(next: Editing) {
    setFormError(null);
    setEditing(next);
    setOpen(true);
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const { form } = editing;
    if (editing.kind === "slot") {
      void run(() => editing.id
        ? apiFetch(`/schedules/${editing.id}`, { method: "PATCH", body: JSON.stringify(form) })
        : apiFetch(`/courses/${id}/schedules`, { method: "POST", body: JSON.stringify(form) }),
      editing.id ? "แก้ตารางแล้ว" : "เพิ่มคาบแล้ว", setFormError);
      return;
    }
    void run(() => apiFetch(`/schedules/${editing.session.scheduleId}/overrides/${editing.session.onDate}`, {
      method: "PUT",
      body: JSON.stringify({ roomId: form.roomId, startTime: form.startTime, endTime: form.endTime }),
    }), "เปลี่ยนคาบแล้ว", setFormError);
  }

  async function removeSchedule(schedule: Schedule) {
    const label = `${WEEKDAYS[schedule.weekday]} ${schedule.startTime}–${schedule.endTime}`;
    if (!(await confirmAction(`ทุกวัน${label}`, { title: "ลบคาบประจำนี้?", confirmLabel: "ลบ", danger: true }))) return;
    void run(() => apiFetch(`/schedules/${schedule.id}`, { method: "DELETE" }), "ลบคาบประจำแล้ว");
  }

  async function cancelDay(session: SessionView) {
    const time = `${formatDay(session.onDate)} ${formatTime(session.startsAt)}–${formatTime(session.endsAt)}`;
    const started = session.status !== "upcoming";
    const question = started ? `${time}\nคาบนี้เริ่มแล้ว ถ้างด คาบนี้จะถูกลบ กล้องหยุดเช็กชื่อ และรายงานไม่นับคาบนี้` : time;
    if (!(await confirmAction(question, { title: "งดสอนคาบนี้?", confirmLabel: "งดสอน", danger: true }))) return;
    void run(() => apiFetch(`/schedules/${session.scheduleId}/overrides/${session.onDate}`, { method: "PUT", body: JSON.stringify({ cancelled: true }) }), "งดสอนแล้ว");
  }

  const undo = (scheduleId: string, onDate: string) =>
    void run(() => apiFetch(`/schedules/${scheduleId}/overrides/${onDate}`, { method: "DELETE" }), "ใช้ตามตารางเดิมแล้ว");

  const isOverridden = (scheduleId: string | null, onDate: string) =>
    data.overrides.some((o) => o.scheduleId === scheduleId && o.onDate === onDate);

  // คาบที่ถูกลบแสดงเป็นแถวงดสอนแถวเดียว
  const active = data.sessions.filter((s) => !s.cancelled);
  const rows: DayRow[] = [
    ...active.map((session): DayRow => ({ kind: "session", key: session.id, session, changed: isOverridden(session.scheduleId, session.onDate) })),
    ...data.overrides
      .filter((o) => o.cancelled)
      .flatMap((o): DayRow[] => {
        const schedule = data.schedules.find((s) => s.id === o.scheduleId);
        return schedule ? [{ kind: "cancelled", key: `${o.scheduleId}|${o.onDate}`, schedule, onDate: o.onDate }] : [];
      }),
    ...replacedByExam({ ...data, sessions: active }),
  ].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const schedules = [...data.schedules].sort((a, b) => (a.weekday + 6) % 7 - (b.weekday + 6) % 7 || a.startTime.localeCompare(b.startTime));

  return (
    <>
      {error && <p role="alert">{t(error)}</p>}
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
        <section className={ui.surface} aria-labelledby="week-sessions-title">
          <div className={ui.sectionHeader}><h2 id="week-sessions-title">{t("คาบใน 7 วันนี้")}</h2></div>
          {rows.length === 0 ? <p className="text-cp-muted">{t("ไม่มีคาบใน 7 วันนี้")}</p> : (
            <ul className="cp-rows">
              {rows.map((row) => (
                <li key={row.key} className="flex-wrap">
                  {row.kind === "session" ? (
                    <>
                      <DayText date={row.session.onDate} detail={`${formatTime(row.session.startsAt)}–${formatTime(row.session.endsAt)}, ${t(roomLabel(row.session.roomName))}`}>
                        {row.session.kind === "exam" && <ExamBadge title={row.session.title} />}
                        {row.session.status === "live" && <span className={badgeClass("live")}>{t("กำลังเรียน")}</span>}
                        {row.changed && <span className={badgeClass("info")}>{t("เปลี่ยนแล้ว")}</span>}
                      </DayText>
                      {row.session.scheduleId && (
                        <div className="-mx-2.5 flex flex-wrap">
                          {row.session.status === "upcoming" && row.changed && (
                            <button type="button" disabled={busy} className={ui.link} onClick={() => undo(row.session.scheduleId!, row.session.onDate)}>{t("ใช้ตามเดิม")}</button>
                          )}
                          {row.session.status === "upcoming" && (
                            <button type="button" disabled={busy} className={ui.link} onClick={() => edit({
                              kind: "day",
                              session: row.session,
                              form: { weekday: 0, startTime: formatTime(row.session.startsAt), endTime: formatTime(row.session.endsAt), roomId: row.session.roomId },
                            })}>{t("เปลี่ยน")}</button>
                          )}
                          <button type="button" disabled={busy} className={ui.link} data-tone="quiet" onClick={() => void cancelDay(row.session)}>{t("งดสอน")}</button>
                        </div>
                      )}
                    </>
                  ) : row.kind === "cancelled" ? (
                    <>
                      <DayText struck date={row.onDate} detail={`${row.schedule.startTime}–${row.schedule.endTime}`}><span className={badgeClass("danger")}>{t("งดสอน")}</span></DayText>
                      <button type="button" disabled={busy} className={`${ui.link} -mx-2.5`} onClick={() => undo(row.schedule.id, row.onDate)}>{t("ยกเลิกงด")}</button>
                    </>
                  ) : (
                    <DayText struck date={row.onDate} detail={`${row.start}–${row.end}`}><span className={badgeClass()}>{t("แทนด้วยคาบสอบ")}</span></DayText>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={ui.surface} aria-labelledby="slots-title">
          <div className={ui.sectionHeader}>
            <h2 id="slots-title">{t("ตารางประจำ")}</h2>
            <div className="flex flex-wrap gap-2.5">
              <TimetableImport into={data.course} label={t("นำเข้าจากไฟล์")} onImported={() => setVersion((v) => v + 1)} />
              <button type="button" className={ui.btnPrimary} onClick={() => edit({ kind: "slot", id: null, form: { weekday: 1, startTime: "09:00", endTime: "12:00", roomId: data.rooms[0]?.id ?? "" } })}>{t("เพิ่มคาบ")}</button>
            </div>
          </div>
          {schedules.length === 0 ? <p className="text-cp-muted">{t("ยังไม่มีตารางประจำ")}</p> : (
            <ul className="cp-rows">
              {schedules.map((schedule) => (
                <li key={schedule.id} className="flex-wrap">
                  <p className="min-w-0 flex-[1_1_180px]">
                    <strong className="block font-semibold">{t(`ทุกวัน${WEEKDAYS[schedule.weekday]}`)}</strong>
                    <span className="text-sm text-cp-muted">{schedule.startTime}–{schedule.endTime}, {t(roomLabel(schedule.roomName))}</span>
                  </p>
                  <div className="-mx-2.5 flex">
                    <button type="button" disabled={busy} className={ui.link} onClick={() => edit({
                      kind: "slot",
                      id: schedule.id,
                      form: { weekday: schedule.weekday, startTime: schedule.startTime, endTime: schedule.endTime, roomId: schedule.roomId },
                    })}>{t("แก้ไข")}</button>
                    <button type="button" disabled={busy} className={ui.link} data-tone="quiet" onClick={() => void removeSchedule(schedule)}>{t("ลบ")}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {data.schedules.length > 0 && (
        <div className={ui.surface}>
          <WeeklyTimetable title={t("ตารางเรียนรายสัปดาห์")} rows={data.schedules.map((slot) => ({
            ...slot,
            courseCode: data.course.code,
            courseName: data.course.name,
            section: data.course.section ?? "",
            teacherName: user?.role === "teacher" ? user.fullName ?? "" : "",
          }))} />
        </div>
      )}

      <Dialog
        open={open}
        title={t(editing?.kind === "day" ? `เปลี่ยนคาบ${formatDay(editing.session.onDate)}` : editing?.id ? "แก้คาบประจำ" : "เพิ่มคาบประจำ")}
        onClose={() => { if (!busy) setOpen(false); }}
      >
        {editing && (
          <form onSubmit={save} className="grid gap-4">
            <SlotFields form={editing.form} rooms={data.rooms} withWeekday={editing.kind === "slot"} onChange={(form) => setEditing({ ...editing, form })} />
            {formError && <p role="alert">{t(formError)}</p>}
            <div className="flex flex-wrap justify-end gap-2.5">
              <button type="button" className={ui.btnSecondary} disabled={busy} onClick={() => setOpen(false)}>{t("ยกเลิก")}</button>
              <button className={ui.btnPrimary} disabled={busy}>{t(busy ? "กำลังบันทึก..." : "บันทึก")}</button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

const LINKS = <span className="-mx-2.5 flex"><span className="cp-link"><TextBone className="w-9" /></span><span className="cp-link"><TextBone className="w-9" /></span></span>;

function ScheduleSkeleton() {
  const t = useT();
  return (
    <>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
        <section className={ui.surface} aria-label={t("คาบใน 7 วันนี้")}>
          <div className={ui.sectionHeader}><h2>{t("คาบใน 7 วันนี้")}</h2></div>
          <ListSkeleton rows={2} tail={LINKS} />
        </section>
        <section className={ui.surface} aria-label={t("ตารางประจำ")}>
          <div className={ui.sectionHeader}>
            <h2>{t("ตารางประจำ")}</h2>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" disabled className={ui.btnSecondary}>{t("นำเข้าจากไฟล์")}</button>
              <button type="button" disabled className={ui.btnPrimary}>{t("เพิ่มคาบ")}</button>
            </div>
          </div>
          <ListSkeleton rows={2} tail={LINKS} />
        </section>
      </div>
      <section className={ui.surface} aria-label={t("ตารางเรียนรายสัปดาห์")}>
        <div className={ui.sectionHeader}><h2>{t("ตารางเรียนรายสัปดาห์")}</h2></div>
        {/* สัดส่วนเดียวกับภาพตารางจริง */}
        <Skeleton className="flex aspect-[1900/764] flex-col overflow-hidden rounded-xl border border-cp-border text-[clamp(7px,1vw,13px)]">
          {times(8, (row) => (
            <div key={row} className={`grid min-h-0 grid-cols-[1fr_repeat(5,minmax(0,3fr))] items-center border-cp-border ${row ? "border-t" : ""} ${row === 1 ? "flex-[2.2]" : "flex-1"}`}>
              <span className="px-[20%]">{row > 0 && <TextBone className="w-full" />}</span>
              {row === 0 && times(5, (hour) => <span key={hour} className="text-center"><TextBone className="w-1/2" /></span>)}
              {row === 1 && <Bone className="col-start-3 h-4/5" />}
            </div>
          ))}
        </Skeleton>
      </section>
    </>
  );
}

function DayText({ date, detail, struck = false, children }: { date: string; detail: string; struck?: boolean; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="min-w-0 flex-[1_1_180px]">
      <p className="flex flex-wrap items-center gap-2.5">
        <strong className={`font-semibold ${struck ? "text-cp-muted line-through" : ""}`}>{t(formatDay(date))}</strong>
        {children}
      </p>
      <p className={`text-sm text-cp-muted ${struck ? "line-through" : ""}`}>{detail}</p>
    </div>
  );
}

function sortKey(row: DayRow) {
  if (row.kind === "session") return `${row.session.onDate} ${formatTime(row.session.startsAt)}`;
  if (row.kind === "replaced") return `${row.onDate} ${row.start}`;
  return `${row.onDate} ${row.schedule.startTime}`;
}

// คาบเรียนที่ไม่ถูกสร้างเพราะมีคาบสอบของวิชานี้ทับในวันนั้น
function replacedByExam(data: Data): DayRow[] {
  const exams = data.sessions.filter((s) => s.kind === "exam");
  const rows: DayRow[] = [];
  for (const exam of exams) {
    const examStart = formatTime(exam.startsAt);
    const examEnd = formatTime(exam.endsAt);
    for (const schedule of data.schedules) {
      if (schedule.weekday !== weekdayOf(exam.onDate)) continue;
      const override = data.overrides.find(
        (o) => o.scheduleId === schedule.id && o.onDate === exam.onDate,
      );
      if (override?.cancelled) continue;
      const start = override?.startTime ?? schedule.startTime;
      const end = override?.endTime ?? schedule.endTime;
      const created = data.sessions.some(
        (s) => s.scheduleId === schedule.id && s.onDate === exam.onDate,
      );
      if (!created && start < examEnd && examStart < end) {
        rows.push({ kind: "replaced", key: `${schedule.id}|${exam.onDate}`, onDate: exam.onDate, start, end });
      }
    }
  }
  return rows;
}

function SlotFields({ form, rooms, onChange, withWeekday }: { form: SlotForm; rooms: Room[]; onChange: (form: SlotForm) => void; withWeekday: boolean }) {
  const t = useT();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {withWeekday && (
          <label className={ui.fieldLabel}>
            {t("วัน")}
            <Select value={form.weekday} onChange={(e) => onChange({ ...form, weekday: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6, 0].map((day) => <option key={day} value={day}>{t(WEEKDAYS[day])}</option>)}
            </Select>
          </label>
        )}
        <label className={ui.fieldLabel}>
          {t("ห้อง")}
          <Select required value={form.roomId} onChange={(e) => onChange({ ...form, roomId: e.target.value })}>
            {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <label className={ui.fieldLabel}>{t("เริ่ม")}<TimeInput required value={form.startTime} onChange={(e) => onChange({ ...form, startTime: e.target.value })} /></label>
        <label className={ui.fieldLabel}>{t("จบ")}<TimeInput required value={form.endTime} onChange={(e) => onChange({ ...form, endTime: e.target.value })} /></label>
      </div>
    </>
  );
}
