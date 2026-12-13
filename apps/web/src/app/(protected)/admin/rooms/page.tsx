"use client";

import { useRouter } from "next/navigation";
import { RoomDirectory } from "@/components/room-directory";
import { RoomImport } from "@/components/room-import";
import { RetryButton } from "@/components/retry-button";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { Room } from "@/lib/types";

export default function AdminRoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Room[]>("/admin/rooms")
      .then(setRooms)
      .catch(async (value: unknown) =>
        setError(await handleApiError(value, router)),
      );
  }, [router]);

  async function createRoom(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const room = await apiFetch<Room>("/admin/rooms", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setRooms((current) =>
        [...(current ?? []), room].sort((a, b) =>
          a.name.localeCompare(b.name, "th"),
        ),
      );
      setName("");
    } catch (value) {
      setError(await handleApiError(value, router));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="rooms-title"
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px] cp-enter"
    >
      <div className="space-y-4">
        <div className={ui.pageHeader}>
          <div>
            <h2 id="rooms-title">ห้องเรียน</h2>
            <p className="mt-1 text-sm text-cp-muted">ห้องที่ใช้จัดตารางเรียนและติดตั้งกล้อง</p>
          </div>
          {rooms && <span className={badgeClass("info")}>{rooms.length} ห้อง</span>}
        </div>
        {error && (
          <p role="alert">
            {error}
          </p>
        )}
        {rooms === null ? (
          error ? <RetryButton /> : <p role="status" className={ui.feedback}>กำลังโหลดห้องเรียน...</p>
        ) : rooms.length === 0 ? (
          <p className={ui.feedback}>ยังไม่มีห้องเรียน</p>
        ) : (
          <RoomDirectory rooms={rooms} />
        )}
      </div>

      <aside className="min-w-0 space-y-5">
        {rooms && <RoomImport rooms={rooms} onAdded={added => setRooms(current =>
          [...(current ?? []), ...added].sort((a, b) => a.name.localeCompare(b.name, "th"))
        )} />}
        <form
          onSubmit={createRoom}
          className={`${ui.surface} h-fit space-y-4`}
        >
          <h3 className="text-lg font-semibold text-cp-ink">เพิ่มห้องเรียน</h3>
          <label htmlFor="room-name" className={ui.fieldLabel}>
            <span>ชื่อห้อง</span>
            <input
              id="room-name"
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="เช่น ห้อง 301"
            />
          </label>
          <button
            disabled={saving}
            className="w-full rounded-lg action-filled px-4 py-2.5 text-sm disabled:opacity-50"
          >
            {saving ? "กำลังเพิ่ม..." : "เพิ่มห้องเรียน"}
          </button>
        </form>
      </aside>
    </section>
  );
}
