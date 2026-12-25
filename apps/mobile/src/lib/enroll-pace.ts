import type { Pose } from './types';

// ให้เวลาเปลี่ยนท่า รูปที่ถ่ายเร็วไปจะยังเป็นท่าเดิมแล้วโดนตีกลับ
const POSE_GAP_MS = 1200;
// API รับการยืนยันบัตรนาทีละ 10 ครั้ง
const IDENTITY_GAP_MS = 6500;
const RATE_LIMITED_MS = 10_000;

// ต้องรออีกเท่าไรก่อนส่งรูปถัดไป elapsed = เวลาที่ใช้ไปแล้วตั้งแต่เริ่มถ่ายรูปนี้
export function nextShotDelay(pose: Pose, result: 'passed' | 'retake' | 'rate-limited', elapsed: number): number {
  if (result === 'rate-limited') return RATE_LIMITED_MS;
  if (result === 'passed') return POSE_GAP_MS;
  return pose === 'front' ? Math.max(POSE_GAP_MS, IDENTITY_GAP_MS - elapsed) : 0;
}
