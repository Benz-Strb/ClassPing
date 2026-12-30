"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { countAttendance, initialOf, matchesCount, needsAttention, type CountKey } from "@/lib/attendance";
import { roomLabel } from "@/lib/text";
import { bangkokTimeToIso, formatDay, formatTime } from "@/lib/time";
import { badgeClass, ui } from "@/lib/ui";
import type { AttendanceRow, AttendanceStatus, SessionAttendance, TripView } from "@/lib/types";
import { AttendanceStrip, countLabel } from "./attendance-strip";
import { SessionPicker } from "./checkin-sessions";
import { Select, SearchInput } from "./controls";
import { Icon } from "./icon";
import { confirmAction } from "./notifications";
import { Photo } from "./photo";
import { FaceReview, ReassignForm, reviewItems, type ReviewAction } from "./review-card";
import { TripChip } from "./trip-chip";
import { TripDialog, type TripResult } from "./trip-dialog";
import { useAttendance, useRegisteredFaces } from "./use-attendance";
import { useExamRights } from "./use-exam-rights";
import { CheckinSkeleton, SessionLineSkeleton } from "./checkin-skeleton";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

const STATUS: Record<AttendanceStatus, { label: string; dot: string }> = {
  present: { label: "มา", dot: "bg-cp-present" },
  late: { label: "สาย", dot: "bg-cp-late" },
  absent: { label: "ขาด", dot: "bg-cp-absent" },
  leave: { label: "ลา", dot: "bg-cp-leave" },
  pending: { label: "รอตรวจ", dot: "bg-cp-pending" },
};
const UNSEEN = { label: "ยังไม่เห็น", dot: "bg-cp-unseen" };
const EDITABLE = ["present", "late", "absent"] as const;

const OUT_LABEL = {
  out_now: { text: (n: number) => (n ? `ออกไป ${n} นาที` : "เพิ่งออก"), className: "text-cp-warning" },
  out: { text: (n: number) => `นอกห้อง ${n} นาที`, className: "text-cp-muted" },
  gone: { text: (n: number) => `หาย ${n} นาที`, className: "text-cp-danger" },
  gone_no_return: { text: () => "หาย ไม่กลับ", className: "text-cp-danger" },
};

export function CheckinView() {
  const { id, sessionId } = useParams<{ id: string; sessionId: string }>();
  // เปลี่ยนคาบแล้วเริ่มใหม่ทั้งหน้า ไม่ให้ข้อมูลคาบเก่าค้าง
  return <Session key={sessionId} courseId={id} sessionId={sessionId} />;
}

function Session({ courseId, sessionId }: { courseId: string; sessionId: string }) {
  const t = useT();
  const attendance = useAttendance(sessionId);
  const { data, error } = attendance;
  return (
    <>
      <div className="cp-band flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <SessionPicker courseId={courseId} sessionId={sessionId} />
        {!data && !error && <SessionLineSkeleton />}
        {data && !data.session.cancelled && data.session.status !== "upcoming" && (
          <Link href={`/live/${sessionId}`} className={`${ui.btnSecondary} border-transparent`}>{t("ดูกล้อง")}</Link>
        )}
        {data && (
          <p className="text-cp-on-band">
            {t(formatDay(data.session.onDate))} {formatTime(data.session.startsAt)}–{formatTime(data.session.endsAt)}, {t(roomLabel(data.session.roomName))}
          </p>
        )}
      </div>
      {data ? <Loaded courseId={courseId} attendance={attendance} data={data} error={error} />
        : error ? <LoadError message={error} /> : <CheckinSkeleton />}
    </>
  );
}

function Loaded({ courseId, attendance, data, error }: { courseId: string; attendance: ReturnType<typeof useAttendance>; data: SessionAttendance; error: string | null }) {
  const t = useT();
  const show = useSearchParams().get("show");
  const [filter, setFilter] = useState<CountKey>(show === "out" ? "out" : "total");
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim().toLowerCase());
  const [openTrip, setOpenTrip] = useState<{ code: string; tripId: string } | null>(null);
  // เปิดใหม่ทุกครั้งเริ่มจากเวลาที่บันทึกไว้ ไม่ใช่ที่พิมพ์ค้าง
  const [opened, setOpened] = useState(0);
  // รอบที่เปิดดูล่าสุด เก็บไว้ให้หน้าต่างแสดงต่อจนปิดเสร็จ
  const [shownTrip, setShownTrip] = useState<{ of: object; trip: TripView; code: string; fullName: string | null } | null>(null);
  const { session, rows, unknown, unknownTrips } = data;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (session.status !== "live") return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [session.status]);
  const count = countAttendance(data);
  const items = reviewItems(data).length;
  const faces = useRegisteredFaces(courseId, items > 0);
  const { rights, error: rightsError } = useExamRights(courseId, session.kind === "exam");
  const barred = rights?.exams.find((exam) => exam.sessionId === session.id)?.students;
  const hasSide = items > 0 || unknown.length > 0 || unknownTrips.length > 0;
  const backAtFor = (hhmm: string) => bangkokTimeToIso(session.onDate, hhmm, session.startsAt, session.endsAt);

  const reviewCodes = data.tripReviews.map((trip) => trip.guessCode);

  const visible = rows.filter((row) =>
    matchesCount(row, filter, session.status, reviewCodes)
    && (!search || row.studentCode.includes(search) || (row.fullName ?? "").toLowerCase().includes(search)));
  const grouped = filter === "total" && !search;
  const attention = grouped ? visible.filter((row) => needsAttention(row, session.status)) : [];
  const rest = attention.length ? visible.filter((row) => !attention.includes(row)) : visible;

  const selectedRow = openTrip ? rows.find((row) => row.studentCode === openTrip.code) : undefined;
  const selected = selectedRow?.outOfRoom.trips.find((trip) => trip.id === openTrip?.tripId);
  if (openTrip && selected && selectedRow && (shownTrip?.of !== openTrip || shownTrip.trip !== selected)) {
    setShownTrip({ of: openTrip, trip: selected, code: selectedRow.studentCode, fullName: selectedRow.fullName });
  }

  const table = (list: AttendanceRow[], label: string) => (
    <div className={ui.tableWrap}>
      <table aria-label={label} className="table-fixed">
        <thead>
          <tr>
            <th className="w-[38%]">{t("นักศึกษา")}</th>
            <th className="w-16">{t("เข้า")}</th>
            <th>{t(`อยู่ในห้อง ${formatTime(session.startsAt)}–${formatTime(session.endsAt)}`)}</th>
            <th className="w-[148px]">{t("สถานะ")}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((row) => (
            <StudentRow
              key={row.studentCode}
              row={row}
              session={session}
              now={now}
              busy={attendance.busy}
              missed={barred?.find((student) => student.studentCode === row.studentCode)?.count}
              onChange={(status) => attendance.setStatus(row.studentCode, status)}
              onOpenTrip={(tripId) => { setOpened((times) => times + 1); setOpenTrip({ code: row.studentCode, tripId }); }}
            />
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="contents" onErrorCapture={attendance.reloadImages}>
      <section className={`${ui.surface} !py-4`} aria-label={t("สรุปคาบ")}>
        <p role="status" className="sr-only">
          {t(`มา ${count.present} · สาย ${count.late} · ขาด ${count.absent} · ลา ${count.leave} · รอตรวจ ${count.review} · ยังไม่เห็น ${count.unseen}`)}
        </p>
        <AttendanceStrip count={count} selected={filter} onSelect={(key) => setFilter((current) => (current === key ? "total" : key))} />
        {session.cancelled ? (
          <p className={`${badgeClass("danger")} mt-3`}>{t("งดสอน รายงานไม่นับคาบนี้")}</p>
        ) : session.status === "ended" && !session.recorded && (
          <p className={`${badgeClass("warning")} mt-3 !whitespace-normal`}>{t("คาบนี้ไม่มีข้อมูลจากกล้อง รายงานจึงยังไม่นับ")}</p>
        )}
      </section>

      {(error ?? rightsError) && <p role="alert">{t((error ?? rightsError)!)}</p>}

      <div className={`grid min-w-0 items-start gap-5 ${hasSide ? "lg:grid-cols-[minmax(0,1fr)_minmax(300px,352px)]" : ""}`}>
        <section className={ui.surface} aria-labelledby="roster-title">
          <div className={ui.sectionHeader}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id="roster-title">{t("รายชื่อ")}</h2>
              {filter !== "total" && (
                <button type="button" className="cp-chip" aria-label={t(`เลิกกรอง ${t(countLabel(filter))}`)} onClick={() => setFilter("total")}>
                  {t(countLabel(filter))} <Icon name="close" />
                </button>
              )}
            </div>
            <SearchInput label={t("ค้นชื่อหรือรหัส")} value={query} onChange={setQuery} />
          </div>
          {rows.length === 0 ? (
            <p className="text-cp-muted">{t("วิชานี้ยังไม่มีนักศึกษา ")}<Link href={`/courses/${courseId}/students`} className="text-cp-link">{t("เพิ่มนักศึกษา")}</Link></p>
          ) : visible.length === 0 ? (
            <p className="text-cp-muted">{t("ไม่พบนักศึกษา")}</p>
          ) : (
            <>
              {attention.length > 0 && (
                <div className="mb-7">
                  <h3 className="mb-1 font-sans font-semibold">{t("ต้องตรวจสอบ ")}<span className="font-normal text-cp-muted">{t(`${attention.length} คน`)}</span></h3>
                  {table(attention, t("ต้องตรวจสอบ"))}
                </div>
              )}
              {attention.length > 0 && rest.length > 0 && <h3 className="mb-1 font-sans font-semibold">{t("คนอื่น ")}<span className="font-normal text-cp-muted">{t(`${rest.length} คน`)}</span></h3>}
              {rest.length > 0 && table(rest, t(attention.length ? "คนอื่น" : "รายชื่อ"))}
            </>
          )}
        </section>

        {hasSide && (
          <div className="grid min-w-0 gap-5 max-lg:order-first">
            <FaceReview data={data} faces={faces} control={attendance} backAtFor={backAtFor} />
            {(unknown.length > 0 || unknownTrips.length > 0) && (
              <section className={ui.surface} aria-labelledby="unknown-title">
                <h2 id="unknown-title">{t("คนที่ไม่รู้จัก")}</h2>
                <p className="mb-3 text-sm text-cp-muted">{t("หน้าที่ไม่ตรงกับใครในวิชา เก็บไว้ 7 วัน")}</p>
                {unknown.length > 0 && (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(68px,1fr))] gap-2.5">
                    {unknown.map((face, index) => (
                      <figure key={`${face.seenAt}-${index}`} className="text-center text-sm text-cp-muted tabular-nums">
                        <Photo src={face.imageUrl} size="aspect-square w-full" />
                        <figcaption>{formatTime(face.seenAt)}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
                {unknownTrips.length > 0 && (
                  <ul className="cp-rows">
                    {unknownTrips.map((trip) => (
                      <UnknownTrip key={trip.id} trip={trip} candidates={rows} busy={attendance.busy} backAtFor={backAtFor} onReview={(action) => attendance.reviewTrip(trip.id, action)} />
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {shownTrip && (
        <TripDialog
          key={opened}
          open={!!selected}
          studentCode={shownTrip.code}
          fullName={shownTrip.fullName}
          trip={shownTrip.trip}
          session={session}
          busy={attendance.busy}
          onSave={(backAt) => attendance.saveTrip(shownTrip.trip.id, backAt)}
          onDelete={() => attendance.deleteTrip(shownTrip.trip.id)}
          onClose={() => setOpenTrip(null)}
        />
      )}
    </div>
  );
}

function StudentRow({
  row,
  session,
  now,
  busy,
  missed,
  onChange,
  onOpenTrip,
}: {
  row: AttendanceRow;
  session: SessionAttendance["session"];
  now: number;
  busy: boolean;
  // จำนวนครั้งที่ขาดและลาของคนที่หมดสิทธิ์สอบ คนอื่นไม่มีค่านี้
  missed?: number;
  onChange: (status: string) => void;
  onOpenTrip: (tripId: string) => void;
}) {
  const t = useT();
  const ended = session.status === "ended";
  const editable = EDITABLE.find((s) => s === row.status);
  const shown = row.status ? STATUS[row.status] : row.absentByTime ? STATUS.absent : UNSEEN;
  return (
    <tr>
      <td>
        <div className="flex min-w-0 items-center gap-3">
          {row.imageUrl ? (
            <Photo src={row.imageUrl} size="size-9 shrink-0 !rounded-full" />
          ) : (
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-cp-selected font-medium text-cp-on-band" aria-hidden="true">{initialOf(row.fullName)}</span>
          )}
          <div className="min-w-0 leading-snug">
            <div className="font-semibold [overflow-wrap:anywhere]">{row.fullName ?? t("ยังไม่มีชื่อ")}</div>
            <div className="text-sm text-cp-muted">{row.studentCode}</div>
            {missed !== undefined && <div className="text-sm text-cp-danger">{t(`หมดสิทธิ์สอบ ขาดและลา ${missed} ครั้ง`)}</div>}
            {!row.faceEnrolled && <div className="text-sm text-cp-warning">{t("ยังไม่ลงทะเบียนใบหน้า")}</div>}
          </div>
        </div>
      </td>
      <td>{row.firstSeenAt ? formatTime(row.firstSeenAt) : <span className="text-cp-muted">-</span>}</td>
      <td>
        <PresenceBar row={row} session={session} now={now} />
        {row.outOfRoom.trips.length > 0 && (
          <div className="mt-1.5 -ml-1 flex flex-wrap gap-x-1 gap-y-1.5">
            {row.outOfRoom.trips.map((trip) => (
              <TripChip key={trip.id} trip={trip} ended={ended} onClick={() => onOpenTrip(trip.id)} />
            ))}
          </div>
        )}
      </td>
      <td>
        {row.status === "pending" ? (
          <span className="flex min-h-10 items-center gap-2"><span className={`size-2.5 rounded-full ${shown.dot}`} aria-hidden="true" />{t(shown.label)}</span>
        ) : (
          <span className="relative block">
            <Select
              aria-label={t(`สถานะของ ${row.studentCode}`)}
              disabled={busy}
              value={editable ?? ""}
              onChange={(e) => onChange(e.target.value)}
              className="w-full [&>select]:!min-h-10 [&>select]:!pl-7.5"
            >
              {!editable && <option value="" disabled>{t(shown.label)}</option>}
              {EDITABLE.map((status) => (
                <option key={status} value={status}>
                  {t(STATUS[status].label)}
                </option>
              ))}
            </Select>
            <span className={`pointer-events-none absolute top-1/2 left-3 size-2.5 -translate-y-1/2 rounded-full ${shown.dot}`} aria-hidden="true" />
          </span>
        )}
        {row.outOfRoom.label && (
          <div className={`mt-0.5 text-sm ${OUT_LABEL[row.outOfRoom.label].className}`}>{t(OUT_LABEL[row.outOfRoom.label].text(row.outOfRoom.minutes))}</div>
        )}
        {row.updatedBy && <div className="mt-0.5 text-sm text-cp-muted">{t(`แก้โดย ${row.updatedBy}`)}</div>}
      </td>
    </tr>
  );
}

// ช่วงที่อยู่ในห้อง เว้นช่วงที่ออกไป คาบที่ยังเรียนอยู่ยาวถึงตอนนี้
function PresenceBar({ row, session, now }: { row: AttendanceRow; session: SessionAttendance["session"]; now: number }) {
  const start = Date.parse(session.startsAt);
  const end = Date.parse(session.endsAt);
  const until = session.status === "ended" ? end : Math.min(end, Math.max(start, now));
  const at = (time: number) => ((Math.max(start, Math.min(end, time)) - start) / (end - start)) * 100;
  const seen = row.firstSeenAt && row.status !== "absent" && row.status !== "leave" ? Date.parse(row.firstSeenAt) : null;
  return (
    <div className="relative h-2 overflow-hidden rounded-full bg-cp-track" aria-hidden="true">
      {seen !== null && (
        <>
          <span className="absolute inset-y-0 rounded-full bg-cp-present" style={{ left: `${at(seen)}%`, width: `${Math.max(0, at(until) - at(seen))}%` }} />
          {row.outOfRoom.trips.filter((trip) => !trip.brief).map((trip) => {
            const from = at(Date.parse(trip.outAt));
            return <span key={trip.id} className="absolute inset-y-0 border-y border-cp-present bg-cp-raise" style={{ left: `${from}%`, width: `${Math.max(0.5, at(trip.backAt ? Date.parse(trip.backAt) : until) - from)}%` }} />;
          })}
        </>
      )}
    </div>
  );
}

// รอบที่กล้องไม่รู้ว่าใคร อาจารย์ระบุตัวหรือลบทิ้ง
function UnknownTrip({
  trip,
  candidates,
  busy,
  backAtFor,
  onReview,
}: {
  trip: { id: string; outAt: string; imageUrl: string | null };
  candidates: AttendanceRow[];
  busy: boolean;
  backAtFor: (hhmm: string) => string;
  onReview: (action: ReviewAction) => Promise<TripResult>;
}) {
  const t = useT();
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: ReviewAction) {
    setError(null);
    const result = await onReview(action);
    if (!result.ok) setError(result.error);
  }

  async function reject() {
    if (!(await confirmAction("รอบนี้จะไม่ถูกนับเป็นเวลานอกห้อง", { title: "ลบรอบนี้?", confirmLabel: "ลบรอบนี้", danger: true }))) return;
    void submit({ action: "reject" });
  }

  return (
    <li className="!items-start">
      {trip.imageUrl ? <Photo src={trip.imageUrl} size="size-16 shrink-0" /> : <div className="size-16 shrink-0 rounded-xl bg-cp-bg-elevated" />}
      <div className="min-w-0 flex-1">
        <p className="tabular-nums">{t(`ออกตอน ${formatTime(trip.outAt)}`)}</p>
        {error && <p role="alert" className="my-2">{t(error)}</p>}
        {choosing ? (
          <div className="mt-2">
            <ReassignForm candidates={candidates} busy={busy} backAtFor={backAtFor} onSubmit={(action) => void submit(action)} onCancel={() => setChoosing(false)} />
          </div>
        ) : (
          <div className="-ml-2.5 flex flex-wrap">
            <button type="button" disabled={busy || candidates.length === 0} onClick={() => setChoosing(true)} className={ui.link}>{t("ระบุตัว")}</button>
            <button type="button" disabled={busy} onClick={reject} className={ui.link} data-tone="quiet">{t("ลบรอบนี้")}</button>
          </div>
        )}
      </div>
    </li>
  );
}
