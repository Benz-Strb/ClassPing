"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/dialog";
import { notify } from "@/components/notifications";
import { RetryButton } from "@/components/retry-button";
import { RoomDirectory } from "@/components/room-directory";
import { RoomImport } from "@/components/room-import";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import type { Room } from "@/lib/types";
import { ui } from "@/lib/ui";
import { CardSkeleton } from "@/components/skeleton";

const byName = (a: Room, b: Room) => a.name.localeCompare(b.name, "th");

export default function AdminRoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useRemembered<Room[]>("admin-rooms");
  const [open, setOpen] = useState<"add" | "import" | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Room[]>("/admin/rooms").then(setRooms)
      .catch(async (value: unknown) => setError(await handleApiError(value, router)));
  }, [router, setRooms]);

  async function createRoom(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const room = await apiFetch<Room>("/admin/rooms", { method: "POST", body: JSON.stringify({ name }) });
      setRooms((current) => [...(current ?? []), room].sort(byName));
      notify(`เพิ่มห้อง ${room.name} แล้ว`);
      setName("");
      setOpen(null);
    } catch (value) {
      setFormError(await handleApiError(value, router));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className={ui.pageHeader}>
        <h1>ห้องเรียน</h1>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className={ui.btnSecondary} disabled={!rooms} onClick={() => setOpen("import")}>นำเข้า Excel</button>
          <button type="button" className={ui.btnPrimary} disabled={!rooms} onClick={() => { setFormError(null); setOpen("add"); }}>เพิ่มห้อง</button>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {rooms === null ? (error ? <div><RetryButton /></div> : <CardSkeleton rows={7} />)
        : rooms.length === 0 ? <p className={ui.feedback}>ยังไม่มีห้องเรียน</p>
        : <RoomDirectory rooms={rooms} />}

      <Dialog open={open === "add"} title="เพิ่มห้อง" onClose={() => { if (!saving) setOpen(null); }}>
        <form onSubmit={createRoom} className="grid gap-4">
          <label className={ui.fieldLabel}>ชื่อห้อง<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="เช่น 593" /></label>
          {formError && <p role="alert">{formError}</p>}
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" className={ui.btnSecondary} disabled={saving} onClick={() => setOpen(null)}>ยกเลิก</button>
            <button className={ui.btnPrimary} disabled={saving}>{saving ? "กำลังเพิ่ม..." : "เพิ่ม"}</button>
          </div>
        </form>
      </Dialog>
      <Dialog open={open === "import"} title="นำเข้าห้องจาก Excel" onClose={() => setOpen(null)}>
        {rooms && <RoomImport rooms={rooms} onAdded={(added) => setRooms((current) => [...(current ?? []), ...added].sort(byName))} />}
      </Dialog>
    </>
  );
}
