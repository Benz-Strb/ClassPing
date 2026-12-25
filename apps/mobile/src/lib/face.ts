import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { apiFetch } from './api';
import type { FaceStatus, Pose } from './types';

const MAX_SIDE = 1280;
// ภาพหน้าจอบัตรใหญ่กว่ารูปหน้า (iPhone 1290x2796) ย่อแค่พอไม่เกิน 5 MB ให้ตัวเลขยังคม
const CARD_MAX_SIDE = 1600;

export interface Photo {
  uri: string;
  width: number;
  height: number;
}

// รูปเต็มจากกล้องกินหน่วยความจำหลายสิบ MB ต้องคืนทันที ไม่งั้นแอปเด้งเมื่อทำหลายรูปติดกัน
async function saveJpeg(photo: Photo, maxSide: number, compress: number): Promise<string> {
  const context = ImageManipulator.manipulate(photo.uri);
  try {
    if (Math.max(photo.width, photo.height) > maxSide) {
      context.resize(photo.width >= photo.height ? { width: maxSide } : { height: maxSide });
    }
    const image = await context.renderAsync();
    try {
      return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

// ย่อรูปก่อนส่ง รูปเต็มจากกล้องหน้าใหญ่เกินลิมิต 5 MB ได้ ถ้าเล็กพออยู่แล้วส่งไปเลย
async function shrink(photo: Photo): Promise<string> {
  if (Math.max(photo.width, photo.height) <= MAX_SIDE) return photo.uri;
  return saveJpeg(photo, MAX_SIDE, 0.8);
}

export async function uploadPose(pose: Pose, photo: Photo): Promise<FaceStatus> {
  const uri = await shrink(photo);
  const form = new FormData();
  // fetch ของ Expo ไม่รับแบบ { uri, name, type } ต้องใช้ File ของ expo-file-system
  form.append('image', new File(uri));
  try {
    return await apiFetch<FaceStatus>(`/me/face/${pose}`, { method: 'PUT', body: form });
  } finally {
    if (uri !== photo.uri) discardCached(uri);
  }
}

// ภาพบัตรที่เลือกแล้ว takenOn คือวันที่จับภาพหน้าจอ (YYYY-MM-DD) อ่านไม่ได้เป็น null
export interface CardImage {
  uri: string;
  takenOn: string | null;
}

// บัตรภาษาอังกฤษไม่มีวันที่บนบัตร จึงดูจากไฟล์รูป ไม่ใช้ DateTime เพราะแก้ภาพเก่าแล้ววันจะเปลี่ยนเป็นวันนี้
// Android หลายรุ่นไม่เขียนวันลงในรูป แต่ตั้งชื่อไฟล์เป็น Screenshot_20261225-113304
export function takenOn(image: { exif?: Record<string, unknown> | null; fileName?: string | null }): string | null {
  const written = [image.exif?.DateTimeOriginal, image.exif?.DateTimeDigitized].map((value) => String(value ?? '').match(/^(\d{4})[:-](\d{2})[:-](\d{2})/));
  const named = image.fileName?.match(/^Screenshot[_ -](2\d{3})-?(\d{2})-?(\d{2})(?!\d)/i);
  const date = [...written, named].find((found) => found && Number(found[1]) > 2000);
  if (!date) return null;
  // เครื่องที่ตั้งปฏิทินไทยอาจเขียนปีเป็น พ.ศ.
  const year = Number(date[1]);
  return [year > 2500 ? year - 543 : year, date[2], date[3]].join('-');
}

// ภาพบัตร: JPEG คุณภาพสูงพอให้อ่านตัวเลขได้ และไม่เกิน 5 MB แม้เป็นรูปถ่ายบัตร
export function prepareCard(image: Photo): Promise<string> {
  return saveJpeg(image, CARD_MAX_SIDE, 0.92);
}

// ภาพเอกสาร (ใบลา ตารางเรียน): API รับแค่ JPG PNG PDF จึงแปลง HEIC เป็น JPEG ก่อนส่ง
export function prepareDocument(image: Photo): Promise<string> {
  return saveJpeg(image, 2400, 0.9);
}

// ลบสำเนารูปในเครื่องหลังใช้เสร็จ ลบเฉพาะไฟล์ใน cache ของแอป ไม่แตะคลังรูป
export function discardCached(uri: string | null) {
  try {
    if (!uri?.startsWith(Paths.cache.uri)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // ลบไม่ได้ก็ไม่เป็นไร ระบบจะล้าง cache เอง
  }
}

// ส่งภาพบัตรคู่กับรูปหน้าตรง ผ่านแล้วรูปนี้เป็นท่าหน้าตรง
export async function verifyIdentity(card: CardImage, photo: Photo): Promise<FaceStatus> {
  const form = new FormData();
  const uri = await shrink(photo);
  form.append('card', new File(card.uri));
  if (card.takenOn) form.append('cardTakenOn', card.takenOn);
  form.append('face', new File(uri));
  // รอให้นานกว่าเวลาอ่านบัตรฝั่ง API (30 วิ) รวมเวลาตรวจหน้าและอัปโหลด
  try {
    return await apiFetch<FaceStatus>('/me/identity', { method: 'POST', body: form }, 60_000);
  } finally {
    if (uri !== photo.uri) discardCached(uri);
  }
}
