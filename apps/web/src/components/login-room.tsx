"use client";

import { memo, useEffect, useId, useRef, useState } from 'react';
import { disc, drawClassroom, GRADIENTS, ROOM, type Classroom, type Group, type Item } from "../../../mobile/src/lib/classroom";
import { playRoom, type RollCall } from "@/lib/login-room";

function Cluster({ of: { zone, part, key, at, clip, items }, ids }: { of: Group; ids: string }) {
  const clipId = useId();
  return (
    <g
      data-zone={zone}
      data-part={part}
      data-key={key}
      transform={at && `translate(${at[0]} ${at[1]}) scale(${at[2]})`}
      clipPath={clip && `url(#${clipId})`}
    >
      {clip && <clipPath id={clipId}><path d={clip} /></clipPath>}
      <Drawing items={items} ids={ids} />
    </g>
  );
}

function Drawing({ items, ids }: { items: Item[]; ids: string }) {
  return items.map((item, i) => 'items' in item ? <Cluster key={i} of={item} ids={ids} /> : (
    <path
      key={i}
      d={item.d}
      fill={item.fill?.replace('url(#', `url(#${ids}`) ?? 'none'}
      stroke={item.stroke}
      strokeWidth={item.width}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={item.opacity}
    />
  ));
}

// ชิ้นที่ขยับ คลาสกับตำแหน่งตอนขยับถูกแก้ตรงๆ จาก playRoom วาดใหม่เฉพาะตอนขนาดจอเปลี่ยน
const Room = memo(function Room({ room, ids }: { room: Classroom; ids: string }) {
  return (
    <>
      <defs>
        {Object.entries(GRADIENTS).map(([name, { from, to, colors }]) => (
          <linearGradient key={name} id={ids + name}><stop offset={from} stopColor={colors[0]} /><stop offset={to} stopColor={colors[1]} /></linearGradient>
        ))}
        <linearGradient id={`${ids}ray`} gradientUnits="userSpaceOnUse" data-light>
          <stop offset="0" stopColor={ROOM.ray} stopOpacity=".7" /><stop offset="1" stopColor={ROOM.ray} stopOpacity=".05" />
        </linearGradient>
      </defs>
      <Drawing items={[...room.room, ...room.cells, room.camera]} ids={ids} />
      <g data-part="cone"><path fill={`url(#${ids}ray)`} /></g>
      <Drawing items={[room.plant, room.teacher, ...room.students]} ids={ids} />
      <g data-part="mark">
        <g strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" stroke={ROOM.page}>
          <path d={disc([0, 0], 15.5)} fill={ROOM.page} stroke="none" />
          <g data-mark="here"><path d={disc([0, 0], 12.4)} fill={ROOM.mark} stroke="none" /><path d="M-5.4 .4L-1.6 4.2L5.8 -4" /></g>
          <g data-mark="empty"><path d={disc([0, 0], 12.4)} fill={ROOM.none} stroke="none" /><path d="M-4.8 0H4.8" /></g>
        </g>
      </g>
    </>
  );
});

// cover คือภาพนิ่งที่ฉากหยดน้ำใช้คลุมหน้า วาดจากตำแหน่งของหน้าจริงที่อยู่ข้างใต้
export function LoginRoom({ cover = false }: { cover?: boolean }) {
  const art = useRef<SVGSVGElement>(null);
  const roll = useRef<RollCall>({ seen: new Set(), turn: 0 });
  const [room, setRoom] = useState<Classroom | null>(null);
  const ids = useId();

  useEffect(() => {
    const page = cover ? document.querySelector('.signin-page') : art.current!.closest('.signin-page');
    const board = page?.querySelector('.signin-board'), logo = page?.querySelector('.signin-logo');
    if (!page || !board || !logo) return;
    const watch = new ResizeObserver(() => {
      const frame = page.getBoundingClientRect();
      const place = (element: Element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { x: left - frame.left, y: top - frame.top, width, height };
      };
      const hung = place(logo);
      setRoom(drawClassroom(frame.width, frame.height, place(board), { x: hung.x, y: hung.y, size: hung.width }));
      if (cover) watch.disconnect();
    });
    watch.observe(page);
    watch.observe(board);
    return () => watch.disconnect();
  }, [cover]);

  useEffect(() => {
    if (!room || cover) return;
    return playRoom(art.current!, art.current!.closest<HTMLElement>('.signin-page')!, room, roll.current, matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [cover, room]);

  return (
    <svg ref={art} className="signin-room absolute inset-0 size-full" data-still={cover} data-drawn={!!room} aria-hidden="true">
      {room && <Room room={room} ids={ids} />}
    </svg>
  );
}
