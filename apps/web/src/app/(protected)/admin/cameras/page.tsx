"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cameraState, type Camera, type CameraKind } from "@/lib/admin";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { bangkokDate, formatDay, formatTime } from "@/lib/time";
import type { Room } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { ListSkeleton, Skeleton, TextBone } from "@/components/skeleton";
import { LoadError } from "@/components/retry-button";
import { useT } from "@/lib/i18n";

const KIND_LABEL: Record<CameraKind, string> = { front: "กล้องหน้าห้อง", door: "กล้องประตู", overview: "กล้องภาพรวม" };
const REFRESH_MS = 60_000;

function lastSeen(camera: Camera, now: number) {
  if (!camera.hasToken) return "ส่งแค่ภาพ ดูได้ที่เมนูดูกล้อง";
  if (!camera.lastSeenAt) return "ยังไม่เคยติดต่อ";
  const day = bangkokDate(new Date(camera.lastSeenAt));
  return `ติดต่อล่าสุด ${day === bangkokDate(new Date(now)) ? "" : `${formatDay(day)} `}${formatTime(camera.lastSeenAt)}`;
}

// ดูอย่างเดียว การติดตั้งหรือเปลี่ยนกล้องทำที่เครื่องด้วย npm run db:seed:camera
export default function AdminCamerasPage() {
  const t = useT();
  const router = useRouter();
  const [data, setData] = useRemembered<{ rooms: Room[]; cameras: Camera[]; at: number }>("admin-cameras");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => Promise.all([apiGet<Room[]>("/admin/rooms"), apiFetch<Camera[]>("/admin/cameras")])
      .then(([rooms, cameras]) => { if (!cancelled) { setData({ rooms, cameras, at: Date.now() }); setError(null); } })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setError(message); });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [router, setData]);

  const rooms = (data?.rooms ?? []).map((room) => ({ ...room, cameras: data!.cameras.filter((camera) => camera.roomId === room.id) }));
  const withCameras = rooms.filter((room) => room.cameras.length > 0);
  const without = rooms.length - withCameras.length;

  return (
    <>
      <header className={ui.pageHeader}><h1>{t("กล้องประจำห้อง")}</h1></header>
      {error && (data ? <p role="alert">{t(error)}</p> : <LoadError message={error} />)}
      {!data ? !error && ["first", "next"].map((key) => (
          <div key={key} className={ui.surface}>
            <Skeleton className="mb-1"><p className="font-display text-xl leading-[1.45]"><TextBone className="w-28" /></p></Skeleton>
            <ListSkeleton rows={3} />
          </div>
        ))
        : withCameras.length === 0 ? <p className={ui.feedback}>{rooms.length ? t("ยังไม่มีห้องที่ติดกล้อง") : <>{t("ยังไม่มีห้องเรียน ")}<Link href="/admin/rooms">{t("เพิ่มห้องเรียน")}</Link></>}</p>
        : withCameras.map((room) => {
          const front = room.cameras.find((camera) => camera.kind === "front");
          const zones = front && room.cameras.some((camera) => camera.kind === "overview");
          return (
            <section key={room.id} className={ui.surface} aria-label={t(roomLabel(room.name))}>
              <h2 className="mb-1">{t(roomLabel(room.name))}</h2>
              <ul className="cp-rows">
                {room.cameras.map((camera) => (
                  <li key={camera.id} className="flex-wrap">
                    <p className="min-w-0 flex-1">
                      <strong className="block font-semibold">{camera.kind === "front" && zones ? t("กล้องเช็กชื่อ") : t(KIND_LABEL[camera.kind])}</strong>
                      <span className="text-sm text-cp-muted">{t(lastSeen(camera, data.at))}</span>
                    </p>
                    {cameraState(camera, data.at) === "offline" && <span className={badgeClass("warning")}>{t("ไม่ติดต่อ")}</span>}
                    {camera === front && zones && <Link href={`/admin/cameras/${front.id}/zones`} className={`${ui.link} -mr-2.5`}>{t("ตั้งโซน")}</Link>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      {data && withCameras.length > 0 && without > 0 && <p className="text-cp-muted">{t(`อีก ${without} ห้องยังไม่ติดกล้อง`)}</p>}
    </>
  );
}
