"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { Camera, CameraKind } from "@/lib/admin";
import type { Room } from "@/lib/types";

const kindLabel: Record<CameraKind, string> = { front: "หน้าห้อง", door: "ประตู", overview: "ภาพรวม" };

// ดูอย่างเดียว การติดตั้งหรือเปลี่ยนกล้องทำที่เครื่องด้วย npm run db:seed:camera
export default function AdminCamerasPage() {
  const router = useRouter();
  const [data, setData] = useState<{ rooms: Room[]; cameras: Camera[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch<Room[]>("/admin/rooms"), apiFetch<Camera[]>("/admin/cameras")])
      .then(([rooms, cameras]) => { if (!cancelled) setData({ rooms, cameras }); })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setError(message); });
    return () => { cancelled = true; };
  }, [router]);

  return <section className="space-y-5 cp-enter" aria-labelledby="cameras-title">
    <div className={ui.pageHeader}>
      <div>
        <h2 id="cameras-title">กล้องประจำห้อง</h2>
        <p className="mt-1 text-sm text-cp-muted">ดูว่ากล้องแต่ละห้องติดต่อระบบครั้งล่าสุดเมื่อไหร่</p>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {!data ? !error && <p role="status" className={ui.feedback}>กำลังโหลดกล้อง...</p> : !data.rooms.length ? <p className={ui.feedback}>ยังไม่มีห้องเรียน <Link href="/admin/rooms" className="font-medium text-cp-action-hover underline">เพิ่มห้องเรียน</Link></p> :
      <ul className="divide-y divide-cp-border overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">{data.rooms.map((room) => {
        const cameras = data.cameras.filter((camera) => camera.roomId === room.id);
        const front = cameras.find((camera) => camera.kind === "front");
        const overview = cameras.find((camera) => camera.kind === "overview");
        return <li key={room.id} className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-cp-surface-subtle">
          <div className="space-y-1.5">
            <h3 className="text-base font-semibold text-cp-ink">{room.name}</h3>
            {!cameras.length && <p className="text-sm text-cp-muted">ยังไม่มีกล้อง</p>}
            {cameras.map((camera) => (
              <div key={camera.id} className="flex flex-wrap items-center gap-2 text-sm text-cp-muted">
                <span className="font-medium text-cp-ink">{kindLabel[camera.kind]}</span>
                <span>· ติดต่อครั้งล่าสุด: {camera.lastSeenAt ? new Date(camera.lastSeenAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }) : "ยังไม่เคยติดต่อ"}</span>
              </div>
            ))}
          </div>
          {front && overview && <Link href={`/admin/cameras/${front.id}/zones`} className={`${ui.btnSecondary} !min-h-10 !px-3.5 text-sm`}>ตั้งโซนกล้องเช็คชื่อ</Link>}
        </li>;
      })}</ul>}
  </section>;
}
