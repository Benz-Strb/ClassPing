import { useState } from "react";
import { roomGroups } from "@/lib/admin-groups";
import type { Room } from "@/lib/types";
import { ui } from "@/lib/ui";

export function RoomDirectory({ rooms }: { rooms: Room[] }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toUpperCase();
  const groups = roomGroups(rooms.filter(room => room.name.toUpperCase().includes(search)));
  return <div className="space-y-3">
    <input type="search" aria-label="ค้นหาเลขห้อง" placeholder="ค้นหาเลขห้อง เช่น 213A หรือ 51103"
      className="w-full" value={query} onChange={event => setQuery(event.target.value)} />
    {!groups.length && <p className={ui.feedback}>ไม่พบห้องเรียน</p>}
    <div key={search} className="space-y-3">
      {groups.map(({ building, count, floors }) => (
        <details key={building ?? "unknown"} open={!!search} className="rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">
          <summary className="cursor-pointer rounded-2xl px-5 py-4 font-semibold text-cp-ink marker:text-cp-action hover:bg-cp-surface-subtle">
            <span className="float-right text-sm font-normal text-cp-muted">{building !== null && `${floors.length} ชั้น · `}{count} ห้อง</span>
            {building === null ? "ยังไม่ระบุตึก" : `ตึก ${building}`}
          </summary>
          <div className="divide-y divide-cp-border border-t border-cp-border px-5">
            {floors.map(({ floor, rooms: list }) => (
              <details key={floor ?? "unknown"} open={!!search || floors.length === 1}>
                <summary className="cursor-pointer py-3 text-sm font-medium text-cp-action">
                  {floor === null ? "ยังไม่ระบุชั้น" : `ชั้น ${floor}`} · {list.length} ห้อง
                </summary>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(106px,1fr))] gap-2 pb-4">
                  {list.map(room => <li key={room.id} className="rounded-xl bg-cp-bg p-3 text-center">
                    <strong className="block break-all font-semibold text-cp-ink">{room.name}</strong>
                    {floor !== null && <span className="text-xs text-cp-muted">ลำดับ {room.sequence}</span>}
                  </li>)}
                </ul>
              </details>
            ))}
          </div>
        </details>
      ))}
    </div>
  </div>;
}
