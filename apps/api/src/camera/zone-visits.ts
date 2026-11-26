// preset ที่บอร์ดควรไปเยี่ยมเพราะเหตุการณ์ประตู (แผน 11 Task 5 ใส่ของจริง)
export interface ZoneVisitSource {
  due(sessionId: string, now: Date): string[];
}

export const ZONE_VISITS = Symbol('ZONE_VISITS');

// ยังไม่มีคำขอเยี่ยมโซน
export const noZoneVisits: ZoneVisitSource = { due: () => [] };
