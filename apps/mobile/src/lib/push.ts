import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { apiQuiet } from './api';
import { readTap, type Tapped } from './notices';
import type { Lang } from './translate';

// none คือเครื่องนี้เด้งไม่ได้ ดูได้ที่กระดิ่งอย่างเดียว
export type PushState = 'none' | 'ask' | 'on' | 'blocked';

const KEY = 'classping-push-token';
// ชื่อเดียวกับที่เซิร์ฟเวอร์ใส่มากับข้อความ
const CHANNEL = 'default';
// กดออกจากระบบแล้วไม่ให้รอนานถ้าเน็ตช้า
const LEAVE_MS = 2500;

const projectId = () => Constants.expoConfig?.extra?.eas?.projectId as string | undefined;

// เด้งได้เฉพาะแอป Android ที่ติดตั้งเอง Expo Go บน Android โหลดส่วนนี้แล้วขึ้น error จึงไม่โหลด
type Notifications = typeof import('expo-notifications');
let loaded: Promise<Notifications | null> | undefined;
async function notifications() {
  if (Platform.OS !== 'android' || isRunningInExpoGo() || !projectId()) return null;
  // แอปที่ติดตั้งไว้ก่อนมีแจ้งเตือนไม่มีส่วนนี้ในเครื่อง
  return loaded ??= import('expo-notifications').catch(() => null);
}

const stateOf = ({ granted, canAskAgain }: { granted: boolean; canAskAgain: boolean }): PushState => granted ? 'on' : canAskAgain ? 'ask' : 'blocked';
// สร้างไม่สำเร็จ Android ใช้ช่องสำรองแทน
const openChannel = (push: Notifications) => push.setNotificationChannelAsync(CHANNEL, { name: 'ClassPing', importance: push.AndroidImportance.HIGH }).catch(() => null);

export async function pushState(): Promise<PushState> {
  const push = await notifications();
  return push ? stateOf(await push.getPermissionsAsync()) : 'none';
}

export async function askPush(): Promise<PushState> {
  const push = await notifications();
  if (!push) return 'none';
  // Android 13 ขึ้นไปไม่ถามถ้ายังไม่มีช่องแจ้งเตือน
  await openChannel(push);
  return stateOf(await push.requestPermissionsAsync());
}

let registered: Lang | null = null;
// เพิ่มทุกครั้งที่ออกจากระบบ การลงทะเบียนที่ค้างอยู่ต้องหยุด
let round = 0;
let dropping: Promise<void> = Promise.resolve();

export async function registerDevice(language: Lang): Promise<void> {
  const push = await notifications();
  if (!push || registered === language) return;
  const started = round;
  await dropping;
  await openChannel(push);
  const { data: token } = await push.getExpoPushTokenAsync({ projectId: projectId() });
  if (started !== round) return;
  await AsyncStorage.setItem(KEY, token);
  await apiQuiet('/me/push-device', { method: 'PUT', body: JSON.stringify({ token, language }) });
  if (started === round) registered = language;
}

function stopRegistering() {
  round += 1;
  registered = null;
}

// เรียกก่อนออกจากระบบ ตอนที่ยังมีสิทธิ์บอกเซิร์ฟเวอร์
export async function leaveDevice(): Promise<void> {
  stopRegistering();
  const token = await AsyncStorage.getItem(KEY).catch(() => null);
  if (token) await apiQuiet('/me/push-device', { method: 'DELETE', body: JSON.stringify({ token }) }, LEAVE_MS).catch(() => undefined);
}

// ไม่มีใครเข้าสู่ระบบแล้ว เครื่องนี้ต้องไม่ได้รับข้อความของคนเดิม ไม่สำเร็จก็ลองใหม่ตอนเปิดแอปครั้งหน้า
export function dropDevice(): Promise<void> {
  stopRegistering();
  dropping = dropping.then(async () => {
    if (!await AsyncStorage.getItem(KEY)) return;
    const push = await notifications();
    if (!push) return;
    push.clearLastNotificationResponse();
    await push.dismissAllNotificationsAsync();
    await push.unregisterForNotificationsAsync();
    await AsyncStorage.removeItem(KEY);
  }).catch(() => undefined);
  return dropping;
}

// ข้อความที่กดเปิดแอปขึ้นมา เครื่องอาจแจ้งซ้ำทั้งสองทาง
let opened: string | null = null;

export function watchPush({ onTap, onArrive }: { onTap: (tapped: Tapped) => void; onArrive: () => void }): () => void {
  let active = true;
  let stops: { remove: () => void }[] = [];
  void notifications().then((push) => {
    if (!push || !active) return;
    type Response = NonNullable<ReturnType<typeof push.getLastNotificationResponse>>;
    const open = ({ notification: { request } }: Response) => {
      if (request.identifier === opened) return;
      opened = request.identifier;
      push.clearLastNotificationResponse();
      const tapped = readTap(request.content.data);
      if (tapped) onTap(tapped);
    };
    stops = [push.addNotificationResponseReceivedListener(open), push.addNotificationReceivedListener(() => onArrive())];
    const last = push.getLastNotificationResponse();
    if (last) open(last);
  }).catch(() => undefined);
  return () => { active = false; stops.forEach(stop => stop.remove()); };
}
