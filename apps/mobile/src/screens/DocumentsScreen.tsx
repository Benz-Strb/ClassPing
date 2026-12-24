import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Scene, useDirection } from "../ui/motion";
import { Segmented } from "../ui/Segmented";
import { ScrollView, Text } from "../ui/primitives";
import { themed } from "../ui/theme";
import { LeaveScreen } from "./LeaveScreen";
import { TimetableUpload } from "./TimetableUpload";
import { useT } from '../lib/preferences';

export function DocumentsScreen({
  active,
  focusTick,
  onTimetableImported,
}: {
  active: boolean;
  focusTick: number;
  onTimetableImported: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const [section, setSection] = useState<"leave" | "timetable">("leave");
  const from = useDirection(section === "leave" ? 0 : 1);
  const [visitedTimetable, setVisitedTimetable] = useState(false);
  return (
    <View style={styles.root}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          {t("เอกสาร")}
        </Text>
        <Segmented
          items={[
            { key: "leave", label: t("การลา") },
            { key: "timetable", label: t("อัปโหลดตารางเรียน") },
          ]}
          value={section}
          onChange={(key) => {
            setSection(key);
            if (key === "timetable") setVisitedTimetable(true);
          }}
        />
      </View>
      <Scene shown={section === "leave"} from={from}>
        <LeaveScreen
          active={active && section === "leave"}
          focusTick={focusTick}
        />
      </Scene>
      {visitedTimetable && (
        <Scene shown={section === "timetable"} from={from}>
          <ScrollView contentContainerStyle={styles.timetable}>
            <TimetableUpload onImported={onTimetableImported} />
          </ScrollView>
        </Scene>
      )}
    </View>
  );
}

const useStyles = themed(({ typography }) => StyleSheet.create({
  root: { flex: 1 },
  timetable: { padding: 24, flexGrow: 1, width: "100%", maxWidth: 800, alignSelf: "center" },
  heading: { paddingHorizontal: 18, paddingTop: 20, paddingBottom: 4, gap: 20, width: "100%", maxWidth: 800, alignSelf: "center" },
  title: { ...typography.pageTitle },
}));
