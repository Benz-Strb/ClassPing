import 'react-native-url-polyfill/auto';
import './web-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';

// ชื่อเดียวกับค่าเริ่มต้นของ supabase-js คนที่เข้าสู่ระบบอยู่แล้วไม่หลุด
export const AUTH_STORAGE_KEY = `sb-${new URL(process.env.EXPO_PUBLIC_SUPABASE_URL!).hostname.split('.')[0]}-auth-token`;

// ใช้แค่ login และถือ session ข้อมูลอื่นดึงผ่าน API ของเรา (apiFetch)
export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL!,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  {
    auth: {
      storage: AsyncStorage,
      storageKey: AUTH_STORAGE_KEY,
      flowType: 'pkce',
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
    },
  },
);
