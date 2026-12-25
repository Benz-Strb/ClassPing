import { captureRef } from 'react-native-view-shot';

// ภาพหน้าจอเก็บในหน่วยความจำอย่างเดียว ไม่เขียนลงเครื่อง
export const takeSnapshot = (view: Parameters<typeof captureRef>[0]): Promise<string | null> =>
  captureRef(view, { format: 'jpg', quality: 0.92, result: 'data-uri' });
