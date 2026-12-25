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
import { Skeleton, TextBone, times } from "@/components/skeleton";
import { useT } from "@/lib/i18n";

const byName = (a: Room, b: Room) => a.name.localeCompare(b.name, "th");

export default function AdminRoomsPage() {
  const t = useT();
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
        <h1>{t("ห้องเรียน")}</h1>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className={ui.btnSecondary} disabled={!rooms} onClick={() => setOpen("import")}>{t("นำเข้า Excel")}</button>
          <button type="button" className={ui.btnPrimary} disabled={!rooms} onClick={() => { setFormError(null); setOpen("add"); }}>{t("เพิ่มห้อง")}</button>
        </div>
      </header>
      {error && <p role="alert">{t(error)}</p>}
      {rooms === null ? (error ? <div><RetryButton /></div> : (
        <section className={ui.surface} aria-label={t("รายชื่อห้อง")}>
          <div className={ui.sectionHeader}>
            <h2><TextBone className="w-20" /></h2>
            <input type="search" disabled readOnly value="" aria-label={t("ค้นเลขห้อง")} placeholder={t("ค้นเลขห้อง เช่น 213A")} className="w-64 max-sm:w-full" />
          </div>
          <Skeleton>
            <div data-fade="true">{times(5, (index) => <div key={index} className="flex min-h-13 items-center justify-between border-t border-cp-border text-lg"><TextBone className="w-16" /><span className="text-sm"><TextBone className="w-24" /></span></div>)}</div>
          </Skeleton>
        </section>
      ))
        : rooms.length === 0 ? <p className={ui.feedback}>{t("ยังไม่มีห้องเรียน")}</p>
        : <RoomDirectory rooms={rooms} />}

      <Dialog open={open === "add"} title={t("เพิ่มห้อง")} onClose={() => { if (!saving) setOpen(null); }}>
        <form onSubmit={createRoom} className="grid gap-4">
          <label className={ui.fieldLabel}>{t("ชื่อห้อง")}<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder={t("เช่น 593")} /></label>
          {formError && <p role="alert">{t(formError)}</p>}
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" className={ui.btnSecondary} disabled={saving} onClick={() => setOpen(null)}>{t("ยกเลิก")}</button>
            <button className={ui.btnPrimary} disabled={saving}>{t(saving ? "กำลังเพิ่ม..." : "เพิ่ม")}</button>
          </div>
        </form>
      </Dialog>
      <Dialog open={open === "import"} title={t("นำเข้าห้องจาก Excel")} onClose={() => setOpen(null)}>
        {rooms && <RoomImport rooms={rooms} onAdded={(added) => setRooms((current) => [...(current ?? []), ...added].sort(byName))} />}
      </Dialog>
    </>
  );
}
