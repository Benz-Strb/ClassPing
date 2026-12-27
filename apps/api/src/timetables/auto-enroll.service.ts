import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ROSTER_REPO, type RosterRepo } from '../courses/roster.repo.js';
import { normalizeCode } from './timetable-draft.js';
import { documentTeachers, inDocument, readTimetableProof, type DocumentCourse } from './timetable-identity.js';
import { matchTimetableRow, type MatchRow } from './timetable-match.js';
import { TimetablesRepo, type SavedStudent } from './timetables.repo.js';

export interface JoinResult {
  index: number;
  status: 'enrolled' | 'existing' | 'unmatched' | 'ambiguous' | 'removed' | 'failed';
  message: string;
  courseId?: string;
}

const JOINED = 'เข้าร่วมรายวิชาแล้ว';

// พานักศึกษาเข้าวิชาที่ตารางตรงกัน ไม่ว่าใครจะอัปโหลดตารางก่อน
@Injectable()
export class AutoEnrollService {
  private readonly logger = new Logger(AutoEnrollService.name);

  constructor(
    private readonly repo: TimetablesRepo,
    @Inject(ROSTER_REPO) private readonly roster: RosterRepo,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // documentCourses คือวิชาในเอกสารที่ตรวจเจ้าของแล้ว พิมพ์วิชาอื่นเพิ่มเองเข้าไม่ได้
  async joinStudent(studentCode: string, rows: MatchRow[], documentCourses: DocumentCourse[]): Promise<JoinResult[]> {
    const candidates = await this.repo.candidates(rows.map(row => row.courseCode));
    const matches = rows.map(row => matchTimetableRow(row, candidates, documentTeachers(documentCourses, row.courseCode, row.section)));
    const [enrolled, removed] = matches.some(match => match.course)
      ? (await Promise.all([this.roster.courseIdsOf(studentCode), this.roster.removedCourseIds(studentCode)])).map(ids => new Set(ids))
      : [new Set<string>(), new Set<string>()];

    // วิชาเดียวเรียนได้หลายคาบต่อสัปดาห์ คาบถัดไปของวิชาที่เพิ่งเข้าให้บอกผลเดียวกัน
    const joined = new Set<string>();
    const results: JoinResult[] = [];
    for (const [index, { course, status, message }] of matches.entries()) {
      if (!course) {
        results.push({ index, status: status === 'ambiguous' ? 'ambiguous' : 'unmatched', message });
      } else if (!inDocument(documentCourses, course.code, course.section)) {
        results.push({ index, status: 'failed', message: 'วิชานี้ไม่อยู่ในตารางเรียนที่อัปโหลด กรุณาอัปโหลดตารางเรียนใหม่' });
      } else if (joined.has(course.id)) {
        results.push({ index, courseId: course.id, status: 'enrolled', message: JOINED });
      } else if (enrolled.has(course.id)) {
        results.push({ index, courseId: course.id, status: 'existing', message: 'มีชื่อในรายวิชานี้แล้ว' });
      } else if (removed.has(course.id)) {
        results.push({ index, status: 'removed', message: 'อาจารย์เอาชื่อออกจากวิชานี้แล้ว ติดต่ออาจารย์ให้เพิ่มชื่อ' });
      } else {
        try {
          await this.roster.addCodes(course.id, [studentCode]);
          joined.add(course.id);
          results.push({ index, courseId: course.id, status: 'enrolled', message: JOINED });
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          results.push({ index, status: 'failed', message: error.message });
        }
      }
    }
    return results;
  }

  // เรียกหลังอาจารย์บันทึกคาบเรียน พลาดแล้วไม่ทำให้การบันทึกของอาจารย์ล้มเหลว
  async pullStudents(courseIds: string[]): Promise<number> {
    if (!courseIds.length) return 0;
    try {
      return await this.pull(new Set(courseIds));
    } catch (error) {
      this.logger.warn(`ดึงนักศึกษาเข้าวิชาไม่สำเร็จ: ${String(error)}`);
      return 0;
    }
  }

  private async pull(courseIds: Set<string>): Promise<number> {
    const codes = [...new Set((await this.repo.courseCodes([...courseIds])).map(normalizeCode))];
    const students = await this.repo.savedWith(codes);
    if (!students.length) return 0;

    const candidates = await this.repo.candidates(codes);
    const joining = new Map<string, Set<string>>();
    for (const student of students) {
      const documentCourses = this.documentCourses(student);
      for (const row of student.rows) {
        const { course } = matchTimetableRow(row, candidates, documentTeachers(documentCourses, row.courseCode, row.section));
        if (!course || !courseIds.has(course.id) || !inDocument(documentCourses, course.code, course.section)) continue;
        joining.set(course.id, (joining.get(course.id) ?? new Set()).add(student.studentCode));
      }
    }

    const joined = new Set<string>();
    for (const [courseId, wanted] of joining) {
      const [current, removed] = await Promise.all([this.roster.listCodes(courseId), this.roster.removedCodes(courseId)]);
      const skip = new Set([...current, ...removed]);
      const codes = [...wanted].filter(code => !skip.has(code));
      if (!codes.length) continue;
      await this.roster.addCodes(courseId, codes);
      codes.forEach(code => joined.add(code));
    }
    return joined.size;
  }

  private documentCourses({ userId, studentCode, ownershipProof }: SavedStudent): DocumentCourse[] {
    try {
      return readTimetableProof({ id: userId, studentId: studentCode }, ownershipProof, this.config.supabaseServiceRoleKey, true).courses;
    } catch {
      return [];
    }
  }
}
