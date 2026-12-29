"use client";

import Link from "next/link";
import Script from "next/script";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useBack } from "@/lib/back";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { bangkokDate, formatDay, formatTime } from "@/lib/time";
import { ui } from "@/lib/ui";
import { clock } from "@/lib/cctv";
import type { LiveFaces, Recording } from "@/lib/types";
import { CctvPlayer } from "./cctv-player";
import { ExamBadge } from "./exam-badge";
import { Icon } from "./icon";
import { Bone, Skeleton, TextBone, times, titleWidth } from "./skeleton";
import { useWebUser } from "./web-access";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

// กล้องตรวจหน้าวินาทีละครั้ง
const FACES_MS = 1000;

const KIND = {
  match: { label: "", box: "border-[#a9cceb]", tag: "bg-[#a9cceb] text-cp-on-bright" },
  review: { label: "ไม่แน่ใจ", box: "border-cp-late", tag: "bg-cp-late text-cp-on-bright" },
  unknown: { label: "ไม่รู้จัก", box: "border-[#c3d0dc]", tag: "bg-[#c3d0dc] text-cp-on-bright" },
};

// หน้ากล้องวงจรปิดของคาบ: ดูสดระหว่างคาบ ดูย้อนหลังได้ทั้งระหว่างและหลังจบคาบในตัวเล่นเดียวกัน
export function LiveViewer() {
  const back = useBack("live", useWebUser()?.role ?? null, { href: "/live", label: "กล้อง" });
  const t = useT();
  const { sessionId } = useParams<{ sessionId: string }>();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [info, setInfo] = useState<Recording | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frontLive, setFrontLive] = useState(false);
  const [faces, setFaces] = useState<LiveFaces["faces"]>([]);
  // เว็บแคมกลับภาพก่อนส่งแต่กรอบมาจากภาพที่ยังไม่กลับ ต้องกลับกรอบเอง ส่วนกล้องบอร์ดไม่กลับ
  const [mirrored, setMirrored] = useState(true);
  const [showBoxes, setShowBoxes] = useState(true);
  // ห้องมีกล้องภาพรวม: ภาพสดกับกล้องเช็กชื่อคนละมุม ไม่วาดกรอบ แสดงคนที่เห็นใน 60 วิแทน
  const [mode, setMode] = useState<"boxes" | "list">("boxes");
  const [recent, setRecent] = useState<NonNullable<LiveFaces["recent"]>>([]);
  const onFrontLive = useCallback((live: boolean) => setFrontLive(live), []);

  // รู้ก่อนว่าคาบนี้เวลาไหน ห้องมีกล้องอะไร และดาวน์โหลดได้ไหม
  useEffect(() => {
    let cancelled = false;
    apiFetch<Recording>(`/sessions/${sessionId}/recording`)
      .then((rec) => !cancelled && setInfo(rec))
      .catch(async (e: unknown) => {
        const message = await handleApiError(e, router);
        if (!cancelled) setError(message);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, router]);

  // กรอบหน้ามาจากการตรวจเช็กชื่อ อาจช้ากว่าภาพเล็กน้อย
  useEffect(() => {
    if (!frontLive) return;
    let stop = false;
    // คำขอก่อนหน้ายังไม่เสร็จก็ไม่เริ่มคำขอใหม่ คำตอบเก่าจะได้ไม่ทับของใหม่
    let running = false;
    const load = () => {
      if (running) return Promise.resolve();
      running = true;
      return apiFetch<LiveFaces>(`/sessions/${sessionId}/live/faces`)
        .then((data) => {
          if (stop) return;
          setMode(data.mode === "list" ? "list" : "boxes");
          setMirrored(data.mirrored !== false);
          setFaces(data.faces);
          setRecent(data.recent ?? []);
        })
        .catch(() => {
          if (stop) return;
          setFaces([]);
          setRecent([]);
        })
        .finally(() => {
          running = false;
        });
    };
    void load();
    const timer = setInterval(() => void load(), FACES_MS);
    return () => {
      stop = true;
      clearInterval(timer);
      setFaces([]);
      setRecent([]);
    };
  }, [frontLive, sessionId]);

  const boxes =
    showBoxes &&
    mode === "boxes" &&
    faces.map((face) => (
      <div
        key={face.n}
        className={`absolute border-2 ${KIND[face.kind].box}`}
        style={{
          left: `${(mirrored ? 1 - face.box[2] : face.box[0]) * 100}%`,
          top: `${face.box[1] * 100}%`,
          width: `${(face.box[2] - face.box[0]) * 100}%`,
          height: `${(face.box[3] - face.box[1]) * 100}%`,
        }}
      >
        <span
          className={`absolute -top-6 left-0 rounded px-1.5 text-sm font-semibold ${KIND[face.kind].tag}`}
        >
          {face.n}
        </span>
      </div>
    ));

  const empty = "py-2 text-cp-muted";

  return (
    <>
      <Script src="/mediamtx/reader.js" strategy="afterInteractive" onReady={() => setReady(true)} />
      <header className="cp-band">
        <Link href={back.href} className={ui.backLink}>
          <Icon name="left" className="size-4" />
          {t(back.label)}
        </Link>
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h1>{info ? info.session.courseName : t("กล้องวงจรปิด")}</h1>
          {!info && !error && <p className="cp-bone-band"><TextBone className="w-72" /></p>}
          {info && (
            <p className="flex flex-wrap items-center gap-2.5 text-cp-on-band">
              {info.session.courseCode}, {t(roomLabel(info.session.roomName))}, {t(formatDay(bangkokDate(new Date(info.session.startsAt))))} {formatTime(info.session.startsAt)}–{formatTime(info.session.endsAt)}
              {info.session.kind === "exam" && <ExamBadge title={info.session.title} />}
            </p>
          )}
        </div>
      </header>

      {error && <LoadError message={error} />}
      {info === null ? (
        !error && <ViewerSkeleton />
      ) : info.cameras.length === 0 ? (
        <p className={ui.feedback}>{t("ห้องนี้ไม่มีกล้อง")}</p>
      ) : (
        // จอกว้างวางรายชื่อไว้ข้างตัวเล่นแบบหน้าจอ NVR ทั้งหมดอยู่ในจอเดียว จอแคบเรียงลงมา
        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <CctvPlayer
            sessionId={sessionId}
            cameras={info.cameras}
            startsAt={Date.parse(info.session.startsAt)}
            endsAt={Date.parse(info.session.endsAt)}
            canDownload={info.canDownload}
            ready={ready}
            onFrontLive={onFrontLive}
            frontOverlay={mode === "boxes" ? boxes : undefined}
          />
          {/* สูงเท่าตัวเล่น รายชื่อยาวเลื่อนในกล่องเอง */}
          <aside className="relative min-h-0 min-w-0">
            <div className="rounded-[18px] bg-cp-surface px-5 py-4.5 shadow-cp-card xl:absolute xl:inset-0 xl:overflow-y-auto">
              {info.cameras.includes("front") && mode === "list" && (
                <>
                  <h2>{t("เห็นใน 60 วินาทีล่าสุด")}</h2>
                  {!frontLive ? <p className={empty}>{t("แสดงเฉพาะตอนดูสด")}</p> : recent.length === 0 ? <p className={empty}>{t("ยังไม่เห็นใคร")}</p> : (
                    <ol className="cp-rows mb-3">
                      {recent.map((person, i) => (
                        <li key={`${person.studentCode ?? "?"}-${i}`} className="!py-2">
                          <PersonText name={person.name} code={person.studentCode} note={person.kind === "match" ? "" : t(KIND.review.label)} />
                          <span className="text-sm text-cp-muted tabular-nums">{clock(Date.parse(person.at))}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="text-sm text-cp-muted">{t("กล้องเช็กชื่อหมุนดูทีละโซน จึงไม่มีกรอบบนภาพหน้าห้อง")}</p>
                </>
              )}
              {info.cameras.includes("front") && mode === "boxes" && (
                <>
                  <h2>{t("คนในภาพหน้าห้อง")}</h2>
                  <label className="flex min-h-11 items-center gap-2.5">
                    <input type="checkbox" checked={showBoxes} onChange={(e) => setShowBoxes(e.target.checked)} />
                    {t("แสดงกรอบบนภาพ")}
                  </label>
                  {!frontLive ? <p className={empty}>{t("แสดงเฉพาะตอนดูสด")}</p> : faces.length === 0 ? <p className={empty}>{t("ยังไม่เห็นใครในภาพ")}</p> : (
                    <ol className="cp-rows mb-3">
                      {faces.map((face) => (
                        <li key={face.n} className="!items-start !py-2">
                          <span className={`min-w-7 rounded-md px-1.5 text-center font-semibold ${KIND[face.kind].tag}`}>{face.n}</span>
                          {face.kind === "unknown" ? <span className="text-cp-muted">{t("ไม่รู้จัก")}</span> : <PersonText name={face.name} code={face.studentCode} note={t(KIND[face.kind].label)} />}
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}
              <p className={`text-sm text-cp-muted ${info.cameras.includes("front") ? "mt-3 border-t border-cp-border pt-3" : ""}`}>
                {t("ไม่มีเสียง ระบบบันทึกทุกครั้งที่เปิดดูและดาวน์โหลด")}
                {info.expiresOn && t(` ไฟล์คาบนี้จะถูกลบตั้งแต่ ${formatDay(bangkokDate(new Date(info.expiresOn)))}`)}
              </p>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

// จอดำกับแถบควบคุม ข้าง ๆ เป็นรายชื่อ
function ViewerSkeleton() {
  const t = useT();
  return (
    <Skeleton label={t("กำลังโหลดกล้อง...")} className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="cp-bone-dark overflow-hidden rounded-[18px] bg-[#101b27]">
        <div className="mx-auto aspect-video w-full max-w-[min(100%,max(320px,calc((100dvh_-_380px)*16/9)))] bg-black" />
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2.5 pb-1">
          {["w-17", "w-19"].map((width) => <Bone key={width} className={`h-10 ${width} !rounded-xl`} />)}<TextBone className="w-16" /><span className="flex-1" />{["w-45", "w-55", "w-14"].map((width) => <Bone key={width} className={`h-10 ${width} !rounded-xl`} />)}
        </div>
        <div className="grid h-32 content-center gap-3 px-3"><Bone className="h-2.5 !rounded" /><Bone className="h-2.5 !rounded" /></div>
      </div>
      <div className="rounded-[18px] bg-cp-surface px-5 py-4.5 shadow-cp-card">
        <p className="font-display text-xl leading-[1.45]"><TextBone className="w-40" /></p>
        <ul className="cp-rows mt-2" data-fade="true">
          {times(6, (index) => (
            <li key={index} className="!items-start !py-2">
              <Bone className="h-6 w-7" />
              <span className="min-w-0 flex-1"><span className="block"><TextBone className={titleWidth(index)} /></span><span className="block text-sm"><TextBone className="w-20" /></span></span>
            </li>
          ))}
        </ul>
      </div>
    </Skeleton>
  );
}

function PersonText({ name, code, note }: { name: string | null; code: string | null; note: string }) {
  const t = useT();
  return (
    <span className="min-w-0 flex-1">
      <span className="block font-medium [overflow-wrap:anywhere]">{name ?? t("ยังไม่มีชื่อ")}</span>
      <span className="block text-sm text-cp-muted">{[code, note].filter(Boolean).join(", ")}</span>
    </span>
  );
}
