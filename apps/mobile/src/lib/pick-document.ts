import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

// เลือก PDF หรือรูปจากไฟล์ในเครื่อง ปิดหน้าต่างไปเฉยๆ ได้ null
export async function pickDocument(): Promise<{ uri: string; name: string } | null> {
  // Android เก็บสำเนาที่ระบบเตรียมให้ไว้นอกที่ที่แอปมีสิทธิ์อ่าน จึงคัดลอกจากไฟล์ต้นทางเอง
  const android = Platform.OS === 'android';
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: !android, multiple: false,
  });
  if (result.canceled) return null;
  const { uri, name } = result.assets[0];
  if (!android) return { uri, name };
  const copy = new File(Paths.cache, `document-${Date.now()}${name.match(/\.[a-z]+$/i)?.[0].toLowerCase() ?? ''}`);
  try {
    await new File(uri).copy(copy);
  } catch {
    throw new Error('เปิดไฟล์นี้ไม่ได้ กรุณาเลือกไฟล์อื่น');
  }
  return { uri: copy.uri, name };
}
