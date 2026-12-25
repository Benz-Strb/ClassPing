const PATHS = {
  today: "M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM3 10h18M8 3v4M16 3v4M8 14.5h3",
  courses: "M12 6.5C10 5 7 4.5 3.5 4.5V18c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4.500C17 4.5 14 5 12 6.500zM12 6.500V20",
  leave: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
  camera: "M5.5 6h7a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM15.5 11l6-3.500v9l-6-3.5",
  overview: "M4 20V11M10 20V4M16 20v-6M22 20H2",
  users: "M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM2.5 20c0-4 2.5-6 6.5-6s6.5 2 6.5 6M16 4.800a3.5 3.5 0 0 1 0 6.400M18 14.500c2.3.7 3.5 2.6 3.5 5.5",
  rooms: "M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M2.5 21h19M15 12v1",
  cctv: "M3 8.500l13-4 3 7.5-13 3.500zM9 15l-1 5H3M19 9.500l2.5-.8",
  history: "M3.5 12a8.5 8.5 0 1 0 2.8-6.300L3.5 8M3.5 3.500V8H8M12 7.500V12l3 2",
  user: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM5 20c0-4 3-6 7-6s7 2 7 6",
  menu: "M4 7h16M4 12h16M4 17h16",
  down: "M7 10l5 5 5-5",
  left: "M14 7l-5 5 5 5",
  right: "M10 7l5 5-5 5",
  calendar: "M7 5h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zM4 10h16M8.5 3v4M15.5 3v4",
  clock: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM12 7.500V12l3 2",
  moon: "M20 14.500A8.5 8.5 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z",
  logout: "M10 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h3M15 8l4 4-4 4M19 12H9.500",
  search: "M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM15.8 15.8L20 20",
  check: "M5 12.500l4.5 4.500L19 7.5",
  close: "M6 6l12 12M6 18L18 6",
  expand: "M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500",
  download: "M12 4v11M7.500 10.500L12 15l4.500-4.500M5 20h14",
  minus: "M6 12h12",
  plus: "M6 12h12M12 6v12",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
