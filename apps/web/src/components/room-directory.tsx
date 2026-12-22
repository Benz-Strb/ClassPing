import { useState } from "react";
import { roomGroups } from "@/lib/admin-groups";
import type { Room } from "@/lib/types";
import { ui } from "@/lib/ui";

export function RoomDirectory({ rooms }: { rooms: Room[] }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toUpperCase();
  const groups = roomGroups(rooms.filter(room => room.name.toUpperCase().includes(search)));
  return (
    <section className={ui.surface} aria-label="รายชื่อห้อง">
      <div className={ui.sectionHeader}>
        <h2>{rooms.length} ห้อง</h2>
        <input type="search" aria-label="ค้นเลขห้อง" placeholder="ค้นเลขห้อง เช่น 213A" className="w-64 max-sm:w-full" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {!groups.length && <p className="text-cp-muted">ไม่พบห้อง</p>}
      <div key={search}>
        {groups.map(({ building, count, floors }) => (
          <details key={building ?? "unknown"} open={!!search || groups.length === 1} className="border-t border-cp-border">
            <summary className="flex min-h-13 items-center justify-between gap-3 text-lg font-medium">
              {building === null ? "ยังไม่ระบุตึก" : `ตึก ${building}`}
              <span className="text-sm font-normal text-cp-muted">{building !== null && `${floors.length} ชั้น, `}{count} ห้อง</span>
            </summary>
            <div className="pb-3">
              {floors.map(({ floor, rooms: list }) => (
                <details key={floor ?? "unknown"} open={!!search || floors.length === 1}>
                  <summary className="flex min-h-11 items-center gap-2.5">
                    {floor === null ? "ยังไม่ระบุชั้น" : `ชั้น ${floor}`} <span className="text-sm text-cp-muted">{list.length} ห้อง</span>
                  </summary>
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 pt-1 pb-3">
                    {list.map(room => (
                      <li key={room.id} className="rounded-xl bg-cp-selected px-2 py-2.5 text-center">
                        <strong className="block font-semibold break-all">{room.name}</strong>
                        {floor !== null && <span className="text-[13px] text-cp-muted">ลำดับ {room.sequence}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
