import { StyleSheet } from 'react-native';
import { useT } from '../lib/preferences';
import { Band } from '../ui/Band';
import { ScrollView, Text } from '../ui/primitives';
import { themed } from '../ui/theme';
import { TimetableUpload } from './TimetableUpload';

export function UploadScreen({ onImported }: { onImported: () => void }) {
  const t = useT();
  const styles = useStyles();
  return <ScrollView contentContainerStyle={styles.content}>
    <Band><Text accessibilityRole="header" style={styles.title}>{t('อัปโหลดตารางเรียน')}</Text></Band>
    <TimetableUpload onImported={onImported} />
  </ScrollView>;
}

const useStyles = themed(({ typography }) => StyleSheet.create({
  content: { paddingTop: 18, paddingBottom: 32, gap: 28, maxWidth: 800 },
  title: { ...typography.pageTitle },
}));
