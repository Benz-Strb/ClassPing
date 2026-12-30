import { useEffect, useState } from 'react';
import { useLang } from './preferences';
import { askPush, pushState, registerDevice, type PushState } from './push';

export interface Push { state: PushState; ask: () => Promise<void> }

// tick เปลี่ยนเมื่อกลับเข้าแอป เผื่อเพิ่งไปเปิดหรือปิดในตั้งค่าของเครื่อง
export function usePush(tick: number): Push {
  const lang = useLang();
  const [state, setState] = useState<PushState>('none');
  useEffect(() => {
    let current = true;
    void pushState().then((next) => { if (current) setState(next); }, () => undefined);
    return () => { current = false; };
  }, [tick]);
  // ลงทะเบียนไม่สำเร็จจะลองใหม่ตอนกลับเข้าแอปครั้งหน้า
  useEffect(() => { if (state === 'on') void registerDevice(lang).catch(() => undefined); }, [lang, state, tick]);
  return { state, ask: async () => setState(await askPush()) };
}
