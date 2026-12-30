import type { RealtimeChannel } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { supabase } from './supabase';

// ช่องชื่อเดิมเปิดใหม่ได้ต่อเมื่อปิดเสร็จแล้ว
let last: Promise<unknown> = Promise.resolve();

// เซิร์ฟเวอร์บอกว่ามีเรื่องใหม่ของคนนี้ ไม่มีเนื้อหามาด้วย พับแอปแล้วไม่ต่อสายค้างไว้ เปิดกลับมาทุกหน้าโหลดใหม่อยู่แล้ว
export function watchNews(userId: string, onNews: () => void): () => void {
  let wanted = false;
  let channel: RealtimeChannel | null = null;
  const open = () => {
    let joined = false;
    channel = supabase.channel(`notices-${userId}`)
      .on('broadcast', { event: 'new' }, () => { if (wanted) onNews(); })
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // สายหลุดไปแล้วต่อใหม่ได้ ช่วงนั้นอาจพลาดสัญญาณ
        if (joined && wanted) onNews();
        joined = true;
      });
  };
  const want = (next: boolean) => {
    if (next === wanted) return;
    wanted = next;
    last = last.then(async () => {
      if (wanted === !!channel) return;
      if (!channel) return open();
      const old = channel;
      channel = null;
      await supabase.removeChannel(old);
    }).catch(() => undefined);
  };
  // iPhone ปัดศูนย์แจ้งเตือนลงมาเป็น inactive ยังเห็นแอปอยู่
  const subscription = AppState.addEventListener('change', (state) => { if (state !== 'inactive') want(state === 'active'); });
  if (AppState.currentState !== 'background') want(true);
  return () => { subscription.remove(); want(false); };
}
