import type { IconName } from '../components/icon.tsx';
import type { Role } from './types.ts';

export interface NavigationLink {
  href: string;
  label: string;
  icon: IconName;
  group?: string;
}

// บัญชีอยู่ท้ายเมนูอยู่แล้ว ไม่ต้องมีในรายการของอาจารย์และผู้ดูแล
const TEACHER: NavigationLink[] = [
  { href: '/', label: 'วันนี้', icon: 'today' },
  { href: '/courses', label: 'รายวิชา', icon: 'courses' },
  { href: '/leave/review', label: 'ใบลา', icon: 'leave' },
  { href: '/live', label: 'กล้อง', icon: 'camera' },
];
const ADMIN: NavigationLink[] = [
  { href: '/admin', label: 'ภาพรวม', icon: 'overview' },
  { href: '/admin/users', label: 'ผู้ใช้', icon: 'users', group: 'จัดการ' },
  { href: '/admin/rooms', label: 'ห้องเรียน', icon: 'rooms', group: 'จัดการ' },
  { href: '/admin/courses', label: 'รายวิชาและตารางเรียน', icon: 'today', group: 'จัดการ' },
  { href: '/admin/leave-statuses', label: 'สถานะใบลา', icon: 'leave', group: 'จัดการ' },
  { href: '/live', label: 'ดูกล้อง', icon: 'camera', group: 'กล้อง' },
  { href: '/admin/cameras', label: 'กล้องประจำห้อง', icon: 'cctv', group: 'กล้อง' },
  { href: '/admin/video-views', label: 'ประวัติการดูกล้อง', icon: 'history', group: 'กล้อง' },
];
const STUDENT: NavigationLink[] = [
  { href: '/', label: 'หน้าหลัก', icon: 'today' },
  { href: '/leave', label: 'ยื่นลา', icon: 'leave' },
  { href: '/me', label: 'บัญชี', icon: 'user' },
];
const GUEST: NavigationLink[] = [
  { href: '/', label: 'หน้าหลัก', icon: 'today' },
  { href: '/login', label: 'เข้าสู่ระบบ', icon: 'user' },
];

export function navigationFor(role: Role | null): NavigationLink[] {
  if (!role) return GUEST;
  if (role === 'admin') return ADMIN;
  return role === 'teacher' ? TEACHER : STUDENT;
}

export function isActiveLink(href: string, pathname: string, role: Role | null): boolean {
  if (pathname === href) return true;
  // หน้ารายวิชาของผู้ดูแลเปิดมาจากเมนูรายวิชาและตารางเรียน
  if (role === 'admin' && href === '/admin/courses') return pathname.startsWith('/courses/');
  return href !== '/' && href !== '/admin' && pathname.startsWith(`${href}/`);
}
