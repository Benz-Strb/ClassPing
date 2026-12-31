import { memo, type RefObject } from 'react';
import { StyleSheet } from 'react-native';
import { useT } from '../lib/preferences';
import { Band } from '../ui/Band';
import { ScrollView } from '../ui/primitives';
import { StackedPage } from '../ui/StackedPage';
import { themed } from '../ui/theme';
import { TimetableUpload } from './TimetableUpload';

export const UploadScreen = memo(function UploadScreen({ onBack, onImported, working }: { onBack: () => void; onImported: () => void; working: RefObject<boolean> }) {
  const t = useT();
  const styles = useStyles();
  return <StackedPage title={t('จัดการตารางเรียน')} onBack={onBack}><ScrollView contentContainerStyle={styles.content}>
    <Band />
    <TimetableUpload onImported={onImported} working={working} />
  </ScrollView></StackedPage>;
});

const useStyles = themed(() => StyleSheet.create({
  content: { paddingBottom: 32, gap: 16, maxWidth: 800 },
}));
