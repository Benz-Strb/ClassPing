import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { themes } from './theme';

// สีพื้นเดียวกับรูปโลโก้ที่เครื่องขึ้นให้ตอนเปิดแอป ในแอปไม่วาดโลโก้ซ้ำ จะเห็นเป็นโลโก้สองรอบ
const { colors } = themes.light;
const SLOW_MS = 1200;

// ก่อนรู้ว่าเข้าสู่ระบบไว้ไหม ปกติสั้นมาก นานค่อยมีวงหมุน
export function Opening() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return <View style={styles.screen} accessibilityRole="progressbar" accessibilityLabel="ClassPing">{slow && <ActivityIndicator color={colors.action} />}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
});
