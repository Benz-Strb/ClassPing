import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const backend = 'http://127.0.0.1:3211';
const course = { id: 'course-1', code: 'CS101', name: 'วิชาทดสอบ', section: null };
const startsAt = '2026-12-11T02:00:00Z';
const endsAt = '2026-12-11T04:00:00Z';
const student = { studentCode: '66000001', fullName: 'นักศึกษาทดสอบ' };

type Account = 'teacher' | 'student' | 'admin' | 'wrong-domain' | 'revoked';

async function setSession(context: BrowserContext, account: Account, expiresIn = 3600) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = {
    id: 'e2e-user',
    email: `${account}@example.test`,
    aud: 'authenticated',
    user_metadata: {},
    app_metadata: {},
  };
  // Supabase's HS256 claims path validates the session with the local /auth/v1/user fixture.
  const signature = Buffer.from(account).toString('base64url');
  const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: expiresAt, sub: user.id })}.${signature}`;
  await context.addCookies([{
    name: 'sb-127-auth-token',
    value: `base64-${encode({
      access_token: accessToken,
      refresh_token: 'local-refresh',
      expires_at: expiresAt,
      expires_in: expiresIn,
      token_type: 'bearer',
      user,
    })}`,
    domain: '127.0.0.1',
    path: '/',
  }]);
}

async function mockCourse(page: Page) {
  await page.route(`${backend}/courses/${course.id}`, (route) =>
    route.fulfill({ json: { data: course } }),
  );
}

test('signed-out visitors are redirected to login', async ({ page }) => {
  await page.goto('/courses');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('shows an actionable error when the login popup is blocked', async ({ page }) => {
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto('/login');
  await page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' }).click();
  await expect(page.getByText(/เบราว์เซอร์บล็อกหน้าต่างเลือกบัญชี/)).toBeVisible();
});

test('student web sessions are redirected to login with the app message', async ({ context, page }) => {
  await setSession(context, 'student');
  await page.goto('/leave');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText(/นักศึกษากรุณาใช้งานผ่านแอป ClassPing/)).toBeVisible();
});

for (const decision of ['approved', 'rejected'] as const) {
  test(`teacher reviews a leave request: ${decision}`, async ({ context, page }) => {
    await setSession(context, 'teacher');
    let status: 'pending' | 'approved' | 'rejected' = 'pending';
    const request = {
      id: 'leave-1',
      session: { courseCode: course.code, courseName: course.name, startsAt, endsAt },
      student: { fullName: student.fullName, studentId: student.studentCode },
      reason: 'พบแพทย์',
      ocrStatus: 'completed',
      createdAt: startsAt,
      attachments: [],
    };
    await page.route(`${backend}/leave-requests/review`, (route) =>
      route.fulfill({ json: { data: [{ ...request, status }] } }),
    );
    await page.route(`${backend}/leave-requests/${request.id}/review`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toEqual({ decision, reviewNote: 'ตรวจเอกสารแล้ว' });
      status = decision;
      return route.fulfill({ json: { data: { ...request, status } } });
    });

    await page.goto('/leave/review');
    await expect(page.getByText(student.fullName, { exact: false })).toBeVisible();
    await page.getByRole('textbox', { name: /หมายเหตุถึงนักศึกษา/ }).fill('ตรวจเอกสารแล้ว');
    await page.getByRole('button', { name: decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ', exact: true }).click();
    await expect(page.getByText(decision === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ', { exact: true })).toBeVisible();
  });
}

const attendanceRow = {
  ...student, faceEnrolled: true, status: 'present', absentByTime: false,
  firstSeenAt: startsAt, confidence: null, imageUrl: null, updatedBy: null, reviewReason: null,
  outOfRoom: { totalSeconds: 0, minutes: 0, label: null, trips: [] },
};
const attendance = {
  session: { onDate: '2026-12-11', startsAt, endsAt, roomName: 'ห้อง 1', status: 'ended', recorded: true },
  rows: [attendanceRow], unknown: [], tripReviews: [], unknownTrips: [],
};

test('teacher updates a recorded attendance status', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const path = `${backend}/sessions/session-1/attendance`;
  await page.route(path, (route) => route.fulfill({ json: { data: attendance } }));
  await page.route(`${path}/${student.studentCode}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ status: 'late' });
    return route.fulfill({ json: { data: { ...attendance, rows: [{ ...attendanceRow, status: 'late' }] } } });
  });

  await page.goto(`/courses/${course.id}/checkin/session-1`);
  await expect(page.getByText(student.fullName, { exact: true })).toBeVisible();
  await page.getByRole('combobox').selectOption('late');
  await expect(page.getByText(/มา 0 · สาย 1/)).toBeVisible();
});

const emptyReport = {
  course, filter: { kind: 'all' }, sessions: [], students: [],
  summary: {
    totalSessions: 0, totalStudents: 0, attendanceRate: 0,
    counts: { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 },
  },
};

for (const format of ['csv', 'pdf'] as const) {
  test(`teacher downloads an attendance report as ${format}`, async ({ context, page }) => {
    await setSession(context, 'teacher');
    await mockCourse(page);
    const path = `${backend}/courses/${course.id}/reports/attendance`;
    const content = format === 'csv' ? 'studentCode,status\n66000001,present\n' : '%PDF-1.4\n';
    const filter = `?studentCode=${student.studentCode}`;
    const report = { json: { data: emptyReport } };
    await page.route(path, (route) => route.fulfill(report));
    await page.route(path + filter, (route) => route.fulfill(report));
    await page.route(`${path}/${format}${filter}`, (route) => {
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      return route.fulfill({ body: content, contentType: format === 'csv' ? 'text/csv' : 'application/pdf' });
    });

    await page.goto(`/courses/${course.id}/reports`);
    await expect(page.getByRole('button', { name: 'ส่งออก CSV' })).toBeEnabled();
    await page.getByPlaceholder('เช่น 66000001').fill(student.studentCode);
    await Promise.all([
      page.waitForResponse(path + filter),
      page.getByRole('button', { name: 'ค้นหา' }).click(),
    ]);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: `ส่งออก ${format.toUpperCase()}` }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(new RegExp(`^attendance-report-CS101-.*\\.${format}$`));
    expect(await readFile(await download.path(), 'utf8')).toBe(content);
  });
}

test('admin changes a user role', async ({ context, page }) => {
  await setSession(context, 'admin');
  const user = {
    id: 'student-1', email: 'student@example.test', fullName: student.fullName,
    role: 'student', studentId: student.studentCode, hasFace: false,
  };
  await page.route(`${backend}/admin/users`, (route) =>
    route.fulfill({ json: { data: [user] } }),
  );
  await page.route(`${backend}/admin/users/${user.id}/role`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ role: 'teacher' });
    return route.fulfill({ json: { data: { ...user, role: 'teacher' } } });
  });

  await page.goto('/admin/users');
  const role = page.getByRole('combobox', { name: `บทบาทของ ${user.email}` });
  await expect(role).toHaveValue('student');
  await role.selectOption('teacher');
  await expect(page.getByRole('status')).toContainText(`เปลี่ยนบทบาทของ ${user.fullName} แล้ว`);
  await expect(role).toHaveValue('teacher');
});

test('teacher cannot open the admin user page', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByRole('combobox', { name: /บทบาทของ/ })).toHaveCount(0);
});

test('OAuth denial returns to login with a retry message', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText('เข้าสู่ระบบไม่สำเร็จ กรุณากดเข้าสู่ระบบอีกครั้ง')).toBeVisible();
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeEnabled();
});

test('teacher can retry loading leave requests after a network failure', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const url = `${backend}/leave-requests/review`;
  await page.route(url, (route) => route.abort('connectionreset'));
  await page.goto('/leave/review');
  await expect(page.getByRole('alert').filter({ hasText: 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง' })).toBeVisible();
  await page.route(url, (route) => route.fulfill({ json: { data: [] } }));
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
  await expect(page.getByText('ไม่มีคำขอลา')).toBeVisible();
  await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toHaveCount(0);
});

test('attendance refreshes when a change conflicts with a new pending review', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const url = `${backend}/sessions/session-1/attendance`;
  const message = 'รายการนี้รอตรวจ กรุณาตรวจผลก่อนแก้สถานะ';
  let current = attendance;
  await page.route(url, (route) => route.fulfill({ json: { data: current } }));
  await page.route(`${url}/${student.studentCode}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ status: 'late' });
    current = { ...attendance, rows: [{ ...attendanceRow, status: 'pending' }] };
    return route.fulfill({ status: 409, json: { error: { code: 'PENDING_REVIEW', message } } });
  });

  await page.goto(`/courses/${course.id}/checkin/session-1`);
  await page.getByRole('combobox').selectOption('late');
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByText(/มา 0 · สาย 0 · ขาด 0 · ลา 0 · รอตรวจ 1/)).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('report export shows the server failure and allows another attempt', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const url = `${backend}/courses/${course.id}/reports/attendance`;
  await page.route(url, (route) => route.fulfill({ json: { data: emptyReport } }));
  await page.route(`${url}/pdf`, (route) =>
    route.fulfill({ body: '%PDF-1.4\n', contentType: 'application/pdf' }),
  );
  await page.route(`${url}/pdf`, (route) => route.fulfill({ status: 500 }), { times: 1 });

  await page.goto(`/courses/${course.id}/reports`);
  const exportPdf = page.getByRole('button', { name: 'ส่งออก PDF' });
  await exportPdf.click();
  await expect(page.getByRole('alert').filter({ hasText: 'ดาวน์โหลดไฟล์ไม่สำเร็จ' })).toBeVisible();
  await expect(exportPdf).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), exportPdf.click()]);
  expect(await readFile(await download.path(), 'utf8')).toBe('%PDF-1.4\n');
});

const accessRoutes = [
  { path: '/courses', endpoint: '/courses', marker: 'ยังไม่มีวิชา', roles: ['teacher', 'admin'] },
  { path: '/leave/review', endpoint: '/leave-requests/review', marker: 'ไม่มีคำขอลา', roles: ['teacher'] },
  { path: '/admin/users', endpoint: '/admin/users', marker: 'ยังไม่มีผู้ใช้', roles: ['admin'] },
  { path: '/admin/leave-statuses', endpoint: '/leave-requests/statuses', marker: 'สถานะการลา', roles: ['admin'] },
];

for (const role of ['guest', 'student', 'teacher', 'admin'] as const) {
  for (const { path, endpoint, marker, roles } of accessRoutes) {
    test(`role access: ${role} opens ${path} directly`, async ({ context, page }) => {
      if (role !== 'guest') await setSession(context, role);
      const url = backend + endpoint;
      let calls = 0;
      await page.route(url, (route) => {
        calls += 1;
        return route.fulfill({ json: { data: [] } });
      });

      if (roles.includes(role)) {
        const adminCourses = role === 'admin' && path === '/courses';
        if (adminCourses) {
          await page.route(backend + '/admin/users', (route) => route.fulfill({ json: { data: [] } }));
        }
        await Promise.all([page.waitForResponse(url), page.goto(path)]);
        await expect(page).toHaveURL(new RegExp(`${adminCourses ? '/admin/courses' : path}$`));
        await expect(page.getByText(adminCourses ? 'ยังไม่มีรายวิชา' : marker, { exact: true })).toBeVisible();
      } else {
        await page.goto(path);
        const destination = role === 'guest' ? /\/login$/ : role === 'student' ? /\/login\?error=/ : /\/me$/;
        await expect(page).toHaveURL(destination);
        expect(calls).toBe(0);
      }
    });
  }
}

test('account outside the university domain is redirected with the API rejection', async ({ context, page }) => {
  await setSession(context, 'wrong-domain');
  await page.goto('/courses');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText('กรุณาใช้บัญชีมหาวิทยาลัย', { exact: true })).toBeVisible();
});

test('an existing session revoked by the API cannot open admin pages', async ({ context, page }) => {
  await setSession(context, 'revoked');
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('an expired admin session with a rejected refresh returns to login', async ({ context, page }) => {
  await setSession(context, 'admin', -60);
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('a teacher cannot load a different teacher’s course when the API returns 404', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const message = 'ไม่พบรายวิชา';
  await page.route(`${backend}/courses/other-course`, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'COURSE_NOT_FOUND', message } } }),
  );
  await page.route(`${backend}/courses/other-course/students`, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'COURSE_NOT_FOUND', message } } }),
  );

  await page.goto('/courses/other-course/students');
  await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(student.fullName, { exact: true })).toHaveCount(0);
});
