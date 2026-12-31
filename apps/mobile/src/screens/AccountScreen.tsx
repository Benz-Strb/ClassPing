import {useWindowDimensions} from 'react-native';
import {AppIcon, type AppIconName} from '../ui/AppIcon';
import { memo, type ReactNode } from 'react';
import {Band} from '../ui/Band';
import {DarkModeSwitch} from '../ui/DarkModeSwitch';
import {LanguagePicker} from '../ui/LanguagePicker';
import {ProfileAvatar} from '../ui/ProfileAvatar';
import {StyleSheet, View} from 'react-native';
import {Pressable, ScrollView, Text} from '../ui/primitives';
import { themed, useTheme } from '../ui/theme';
import type {FaceStatus, Me} from '../lib/types';
import { useLang, useT } from '../lib/preferences';
import { displayName, facultyName, majorName } from '../lib/programs';

const DETAIL_ICONS: Record<string, AppIconName> = { 'รหัสนักศึกษา': 'card', 'คณะ': 'school', 'สาขา': 'book', 'การลงทะเบียนใบหน้า': 'scan' };

export const AccountScreen = memo(function AccountScreen({me, face, banner, onUpload, onNotices, onSignOut}: {me: Me; face: FaceStatus | null; banner?: ReactNode; onUpload?: () => void; onNotices?: () => void; onSignOut: () => void}) {
  const t = useT();
  const lang = useLang();
  const styles = useStyles();
  const { colors } = useTheme();
  const {width, fontScale} = useWindowDimensions();
  const compact = width < 360 || fontScale > 1.4;
  return <ScrollView contentContainerStyle={styles.content}>
    <Band><Text accessibilityRole="header" style={styles.title}>{t("บัญชีของฉัน")}</Text></Band>
    <View style={[styles.profile, compact && styles.profileStacked]}>
      <ProfileAvatar user={me} style={styles.avatar} textStyle={styles.initial} />
      <View style={[styles.identity, compact && styles.identityStacked]}><Text style={styles.name}>{displayName(me, lang)}</Text><Text selectable style={styles.muted}>{me.email}</Text></View>
    </View>
    {!!(me.studentId || me.faculty || me.major) && <View style={styles.details}>
      {([
        ...(me.studentId ? [['รหัสนักศึกษา', me.studentId]] : []),
        ...(me.faculty ? [['คณะ', facultyName(me.faculty, lang)]] : []),
        ...(me.major ? [['สาขา', majorName(me.major, lang)]] : []),
        ...(me.studentId ? [['การลงทะเบียนใบหน้า', t(face?.complete ? 'เรียบร้อยแล้ว' : 'ยังไม่ครบ')]] : []),
      ] as [string, string][]).map(([label, value], index, all) => <View key={label} style={[styles.row, index === all.length - 1 && styles.lastRow]}>
        <AppIcon name={DETAIL_ICONS[label] ?? "card"} size={18} color={colors.muted} />
        <View style={styles.detail}><Text style={styles.detailLabel}>{t(label)}</Text><Text selectable style={styles.value}>{value}</Text></View>
      </View>)}
    </View>}
    <View style={styles.details}>
      <View style={styles.language}>
        <View style={styles.setting}><AppIcon name="globe" size={18} color={colors.muted} /><Text style={styles.settingLabel}>{t('ภาษา')}</Text></View>
        <LanguagePicker />
      </View>
      <DarkModeSwitch />
      {onUpload && <Pressable still style={styles.link} onPress={onUpload}><AppIcon name="calendar" size={18} color={colors.muted} /><Text style={[styles.settingLabel, styles.linkText]}>{t('จัดการตารางเรียน')}</Text><AppIcon name="chevron" size={18} color={colors.muted} /></Pressable>}
      {onNotices && <Pressable still style={styles.link} onPress={onNotices}><AppIcon name="bell" size={18} color={colors.muted} /><Text style={[styles.settingLabel, styles.linkText]}>{t('การแจ้งเตือน')}</Text><AppIcon name="chevron" size={18} color={colors.muted} /></Pressable>}
    </View>
    {banner}
    {me.role !== 'student' && <Text style={styles.muted}>{t("จัดการวิชาและระบบได้บนเว็บ ClassPing")}</Text>}
    <Pressable style={styles.signOut} onPress={onSignOut}><AppIcon name="logout" color={colors.danger} size={20} /><Text style={styles.signOutText}>{t("ออกจากระบบ")}</Text></Pressable>
  </ScrollView>;
});

const useStyles = themed(({ typography, workspace, colors, cardSurface }) => StyleSheet.create({
  content: {paddingTop: 18, paddingBottom: 24, gap: 16, maxWidth: 800, width: '100%', alignSelf: 'center'},
  title: {...typography.pageTitle},
  profile: {flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20, ...cardSurface},
  avatar: {width: 64, height: 64, borderRadius: 32, backgroundColor: workspace.selectedStrong, alignItems: 'center', justifyContent: 'center'},
  initial: {fontSize: 24, fontWeight: '500', color: colors.identity},
  profileStacked: {flexDirection: 'column', alignItems: 'flex-start'},
  identityStacked: {flex: 0, width: '100%'},
  setting: {flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1},
  identity: {flex: 1, minWidth: 0, gap: 4},
  name: {fontSize: 20, lineHeight: 30, fontWeight: '500'},
  muted: {fontSize: 14, lineHeight: 23, color: colors.muted},
  details: {...cardSurface, paddingHorizontal: 18},
  row: {flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: workspace.divider},
  lastRow: {borderBottomWidth: 0},
  language: {gap: 12, paddingVertical: 16, borderBottomWidth: 1, borderColor: workspace.divider},
  link: {minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: workspace.divider},
  linkText: {flex: 1},
  settingLabel: {fontSize: 15, fontWeight: '500'},
  detail: {flex: 1, minWidth: 0},
  detailLabel: {fontSize: 13, lineHeight: 20, color: colors.muted},
  value: {fontSize: 15, lineHeight: 24, fontWeight: '500'},
  signOut: {flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 48, backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12},
  signOutText: {color: colors.danger, fontWeight: '500'},
}));
