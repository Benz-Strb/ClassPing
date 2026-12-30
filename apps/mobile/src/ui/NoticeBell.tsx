import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { recall, watch } from '../lib/memory';
import { checkUnread, UNREAD } from '../lib/notices';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { Pressable } from './primitives';
import { themed, useTheme } from './theme';

export function NoticeBell({ active, refreshTick, onPress }: { active: boolean; refreshTick: number; onPress: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [unread, setUnread] = useState(() => recall<{ unread: boolean }>(UNREAD)?.unread ?? false);
  useEffect(() => watch<{ unread: boolean }>(UNREAD, next => setUnread(next.unread)), []);
  useEffect(() => { if (active) void checkUnread(); }, [active, refreshTick]);
  return <Pressable bare accessibilityLabel={t(unread ? 'การแจ้งเตือน, มีเรื่องใหม่' : 'การแจ้งเตือน')} onPress={onPress} style={styles.button}>
    <AppIcon name="bell" size={24} color={colors.ink} />
    {unread && <View style={styles.dot} />}
  </Pressable>;
}

const useStyles = themed(({ colors, workspace }) => StyleSheet.create({
  // ขอบขวาของรูปกระดิ่งตรงกับขอบเนื้อหา
  button: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 10, right: 11, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: workspace.band, backgroundColor: colors.danger },
}));
