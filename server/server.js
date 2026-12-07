import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  initStorage,
  getStorageStatus,
  persistUpsertStudents,
  persistDeleteStudent,
  persistDeleteStudentsByCourse,
  persistClearAllStudents,
  persistInsertExamRecord,
  persistDeleteExamRecord,
  persistClearAllExamRecords,
  persistSettings
} from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Path to data and images
const DATA_FILE = path.join(__dirname, '..', 'data', 'questions.json');
const IMAGES_DIR = path.join(__dirname, '..', 'data', 'images');
const CLIENT_DIST = path.join(__dirname, '..', 'client', 'dist');

// Serve static question images
app.use('/images', express.static(IMAGES_DIR));

// Serve static frontend build if available (Production / Render)
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
}

// Load questions into memory
let questions = [];
try {
  const rawData = fs.readFileSync(DATA_FILE, 'utf-8');
  questions = JSON.parse(rawData);
  console.log(`Loaded ${questions.length} questions successfully.`);
} catch (error) {
  console.error('Error loading questions.json:', error);
}

// Anti-cheat & Exam settings (configurable by Admin)
const DEFAULT_SETTINGS = {
  requireExamCode: false,
  examCode: 'ST2026',
  requireCameraVerify: true,
  minFaceMatchScore: 70,
  antiCheatTabSwitch: true,
  maxViolations: 3,
  maxAttempts: 0, // 0 = unlimited
  captureIntervalSec: 240, // periodic silent snapshot every 4 mins
  courseModes: {} // { [courseName]: 'practice' | 'exam' }
};

// In-memory state synced with MongoDB Atlas (or local JSON fallback)
let studentsMap = {};
let examHistory = [];
let examSettings = { ...DEFAULT_SETTINGS };

function getCourseMode(courseName) {
  if (!courseName) return 'practice';
  return examSettings.courseModes?.[courseName] === 'exam' ? 'exam' : 'practice';
}

// In-memory Phone QR verification sessions (token -> session)
const verifySessions = new Map();
// Cleanup expired verify sessions (> 60 minutes)
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [token, sess] of verifySessions.entries()) {
    if (sess.createdAt < cutoff) verifySessions.delete(token);
  }
}, 10 * 60 * 1000);

// In-memory single active exam session per CCCD (cccd -> { examSessionId, deviceId, startedAt })
const activeExamSessions = new Map();

// Helper to compute duplicate device warnings across examHistory
function computeDeviceCccdMap() {
  const map = {};
  examHistory.forEach(r => {
    if (!r.deviceId || !r.cccd) return;
    if (!map[r.deviceId]) map[r.deviceId] = new Set();
    map[r.deviceId].add(r.cccd);
  });
  return map;
}

// Admin authentication
const ADMIN_USERNAME = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASS || 'admin123';
const adminTokens = new Set();

function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (!token || !adminTokens.has(token)) {
    return res.status(401).json({ error: 'Vui lòng đăng nhập tài khoản Quản trị (Admin)!' });
  }
  next();
}

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  if (String(username || '').trim() === ADMIN_USERNAME && String(password || '') === ADMIN_PASSWORD) {
    const token = crypto.randomBytes(24).toString('hex');
    adminTokens.add(token);
    return res.json({ success: true, token, username: ADMIN_USERNAME });
  }
  return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu Admin!' });
});

app.post('/api/admin/logout', (req, res) => {
  const token = req.headers['x-admin-token'];
  if (token) adminTokens.delete(token);
  res.json({ success: true });
});

app.get('/api/admin/verify', (req, res) => {
  const token = req.headers['x-admin-token'];
  if (token && adminTokens.has(token)) {
    return res.json({ authenticated: true, username: ADMIN_USERNAME });
  }
  return res.status(401).json({ authenticated: false });
});

// Exam configurations by license rank according to new regulations:
// Hạng B: 30 câu (20 phút, đạt 27/30)
// Hạng C1: 35 câu (22 phút, đạt 32/35)
// Hạng C: 40 câu (24 phút, đạt 36/40)
const EXAM_CONFIGS = {
  'B': { 
    name: 'Hạng B (B số sàn và B tự động)', 
    total: 30, 
    duration: 20 * 60, 
    passScore: 27, 
    criticalCount: 1,
    dist: { 1: 7, 2: 1, 3: 2, 4: 1, 5: 9, 6: 9 }
  },
  'C1': { 
    name: 'Hạng C1 (Xe tải 3.5 tấn đến 7.5 tấn)', 
    total: 35, 
    duration: 22 * 60, 
    passScore: 32, 
    criticalCount: 1,
    dist: { 1: 8, 2: 1, 3: 2, 4: 1, 5: 11, 6: 11 }
  },
  'C': { 
    name: 'Hạng C (Xe tải trên 7.5 tấn)', 
    total: 40, 
    duration: 24 * 60, 
    passScore: 36, 
    criticalCount: 1,
    dist: { 1: 9, 2: 1, 3: 3, 4: 1, 5: 12, 6: 13 }
  },
  'A1': { 
    name: 'Hạng A1 (Mô tô 2 bánh)', 
    total: 25, 
    duration: 19 * 60, 
    passScore: 21, 
    criticalCount: 1,
    dist: { 1: 8, 2: 1, 3: 1, 4: 0, 5: 7, 6: 7 }
  },
  'A': { 
    name: 'Hạng A (Mô tô phân khối lớn)', 
    total: 25, 
    duration: 19 * 60, 
    passScore: 23, 
    criticalCount: 1,
    dist: { 1: 8, 2: 1, 3: 1, 4: 0, 5: 7, 6: 7 }
  }
};

// Map SBD to Rank:
// 1 - 100: Hạng B
// 101 - 150: Hạng C1
// 151 - 200: Hạng C
export function getRankFromSBD(sbdNum) {
  if (sbdNum >= 1 && sbdNum <= 100) return 'B';
  if (sbdNum >= 101 && sbdNum <= 150) return 'C1';
  if (sbdNum >= 151 && sbdNum <= 200) return 'C';
  return 'B'; // default
}

// GET /api/candidate/:sbd
app.get('/api/candidate/:sbd', (req, res) => {
  const sbd = parseInt(req.params.sbd);
  if (isNaN(sbd) || sbd <= 0) {
    return res.status(400).json({ error: 'Số báo danh không hợp lệ' });
  }

  const rank = getRankFromSBD(sbd);
  const config = EXAM_CONFIGS[rank];

  res.json({
    sbd,
    name: `THÍ SINH SỐ ${sbd}`,
    rank,
    rankName: config.name,
    totalQuestions: config.total,
    durationMinutes: config.duration / 60,
    passScore: config.passScore,
    session: 'K88-2025',
    seat: `Máy số ${sbd <= 50 ? sbd : (sbd % 50) + 1}`,
    cccd: `079200${sbd.toString().padStart(6, '0')}`
  });
});

// POST /api/bc1/import - Import parsed students from BC1 XML file(s) (Admin only)
app.post('/api/bc1/import', requireAdmin, async (req, res) => {
  const { students } = req.body;
  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ error: 'Danh sách học viên trống hoặc không hợp lệ' });
  }

  // Check if any incoming course has ALREADY been imported
  const existingCoursesMap = new Map();
  Object.values(studentsMap).forEach(s => {
    const c = String(s.course || '').trim();
    if (c) existingCoursesMap.set(c.toUpperCase(), c);
  });

  const duplicateCoursesSet = new Set();
  students.forEach(st => {
    const incomingCourse = String(st.course || '').trim();
    if (incomingCourse && existingCoursesMap.has(incomingCourse.toUpperCase())) {
      duplicateCoursesSet.add(existingCoursesMap.get(incomingCourse.toUpperCase()));
    }
  });

  if (duplicateCoursesSet.size > 0) {
    const dupList = [...duplicateCoursesSet].join(', ');
    return res.status(409).json({
      error: `Khóa "${dupList}" đã được import BC1 rồi! Không thể import trùng khóa.`
    });
  }

  const normalizedList = [];
  students.forEach(st => {
    const cccd = String(st.cccd || '').trim();
    if (!cccd) return;
    const obj = {
      cccd,
      sbd: st.sbd || '',
      name: st.name || '',
      dob: st.dob || '',
      address: st.address || '',
      rank: st.rank || 'B',
      rawRank: st.rawRank || st.rank || 'B',
      course: st.course || 'TỰ LUYỆN LÝ THUYẾT',
      centerName: st.centerName || '',
      photo: st.photo || null
    };
    studentsMap[cccd] = obj;
    normalizedList.push(obj);
  });

  try {
    await persistUpsertStudents(normalizedList, studentsMap);
    res.json({
      success: true,
      importedCount: normalizedList.length,
      totalCount: Object.keys(studentsMap).length
    });
  } catch (err) {
    console.error('Error persisting BC1 students:', err);
    res.status(500).json({ error: 'Lỗi lưu danh sách học viên vào cơ sở dữ liệu!' });
  }
});

// GET /api/students - Get all imported BC1 students & summary (Admin only)
app.get('/api/students', requireAdmin, (req, res) => {
  const list = Object.values(studentsMap);
  const courses = [...new Set(list.map(s => s.course).filter(Boolean))];
  res.json({
    total: list.length,
    courses,
    students: list
  });
});

// DELETE /api/students/course/:course - Delete all students in a specific course (Admin only)
app.delete('/api/students/course/:course', requireAdmin, async (req, res) => {
  const targetCourse = String(req.params.course || '').trim();
  if (!targetCourse) {
    return res.status(400).json({ error: 'Tên khóa học không hợp lệ!' });
  }
  let removed = 0;
  for (const cccd of Object.keys(studentsMap)) {
    if (String(studentsMap[cccd].course || '').trim().toUpperCase() === targetCourse.toUpperCase()) {
      delete studentsMap[cccd];
      removed++;
    }
  }
  if (removed > 0) {
    try {
      await persistDeleteStudentsByCourse(targetCourse, studentsMap);
    } catch (err) {
      console.error('Error deleting course students:', err);
    }
  }
  // Clean up courseModes entry for the deleted course
  if (examSettings.courseModes && examSettings.courseModes[targetCourse]) {
    delete examSettings.courseModes[targetCourse];
    try {
      await persistSettings(examSettings);
    } catch (err) {
      console.error('Error updating settings after course delete:', err);
    }
  }
  res.json({ success: true, removed, totalCount: Object.keys(studentsMap).length });
});

// DELETE /api/students/:cccd - Delete a single student by CCCD (Admin only)
app.delete('/api/students/:cccd', requireAdmin, async (req, res) => {
  const cccd = String(req.params.cccd || '').trim();
  if (studentsMap[cccd]) {
    delete studentsMap[cccd];
    try {
      await persistDeleteStudent(cccd, studentsMap);
    } catch (err) {
      console.error('Error deleting student:', err);
    }
  }
  res.json({ success: true, totalCount: Object.keys(studentsMap).length });
});

// DELETE /api/students - Clear all imported BC1 students (Admin only)
app.delete('/api/students', requireAdmin, async (req, res) => {
  studentsMap = {};
  try {
    await persistClearAllStudents();
  } catch (err) {
    console.error('Error clearing students:', err);
  }
  res.json({ success: true, totalCount: 0 });
});

// GET /api/exam/settings/public - Public anti-cheat flags (does NOT expose secret examCode)
app.get('/api/exam/settings/public', (req, res) => {
  res.json({
    requireExamCode: Boolean(examSettings.requireExamCode),
    requireCameraVerify: Boolean(examSettings.requireCameraVerify),
    minFaceMatchScore: Number(examSettings.minFaceMatchScore) || 70,
    antiCheatTabSwitch: Boolean(examSettings.antiCheatTabSwitch),
    maxViolations: Number(examSettings.maxViolations) || 3,
    maxAttempts: Number(examSettings.maxAttempts) || 0,
    captureIntervalSec: Number(examSettings.captureIntervalSec) || 240
  });
});

// POST /api/exam/validate-entry - Validate exam code & maxAttempts before camera verify / exam start
app.post('/api/exam/validate-entry', (req, res) => {
  const { cccd, examCode } = req.body || {};
  const cleanCccd = String(cccd || '').trim();
  const student = cleanCccd ? studentsMap[cleanCccd] : null;
  const courseMode = getCourseMode(student?.course);

  // In 'practice' mode: free practice, no exam code & no attempt limit
  if (courseMode === 'exam') {
    if (examSettings.requireExamCode) {
      const expected = String(examSettings.examCode || '').trim().toUpperCase();
      const provided = String(examCode || '').trim().toUpperCase();
      if (!provided || provided !== expected) {
        return res.status(403).json({ error: 'Mã ca thi không đúng hoặc chưa được nhập!' });
      }
    }

    if (examSettings.maxAttempts > 0 && cleanCccd) {
      const usedExamAttempts = examHistory.filter(r => r.cccd === cleanCccd && r.examMode === 'exam').length;
      if (usedExamAttempts >= examSettings.maxAttempts) {
        return res.status(403).json({
          error: `Học viên này đã sử dụng hết ${usedExamAttempts}/${examSettings.maxAttempts} lượt thi chính thức quy định!`
        });
      }
    }
  }

  res.json({ ok: true, courseMode });
});

// GET /api/admin/settings - Get full settings including examCode, courseModes & storageStatus (Admin only)
app.get('/api/admin/settings', requireAdmin, (req, res) => {
  res.json({
    ...examSettings,
    storageStatus: getStorageStatus()
  });
});

// PUT /api/admin/settings - Update settings (Admin only)
app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const body = req.body || {};
  examSettings = {
    requireExamCode: Boolean(body.requireExamCode),
    examCode: String(body.examCode || 'ST2026').trim().toUpperCase() || 'ST2026',
    requireCameraVerify: Boolean(body.requireCameraVerify),
    minFaceMatchScore: Math.max(50, Math.min(95, parseInt(body.minFaceMatchScore) || 70)),
    antiCheatTabSwitch: Boolean(body.antiCheatTabSwitch),
    maxViolations: Math.max(1, Math.min(10, parseInt(body.maxViolations) || 3)),
    maxAttempts: Math.max(0, Math.min(20, parseInt(body.maxAttempts) || 0)),
    captureIntervalSec: Math.max(30, Math.min(600, parseInt(body.captureIntervalSec) || 240)),
    courseModes: body.courseModes && typeof body.courseModes === 'object'
      ? { ...body.courseModes }
      : { ...(examSettings.courseModes || {}) }
  };
  try {
    await persistSettings(examSettings);
    res.json({ success: true, settings: examSettings });
  } catch (err) {
    console.error('Error persisting settings:', err);
    res.status(500).json({ error: 'Lỗi lưu cấu hình vào cơ sở dữ liệu!' });
  }
});

// PUT /api/admin/course-mode - Toggle a specific course between 'practice' and 'exam' (Admin only)
app.put('/api/admin/course-mode', requireAdmin, async (req, res) => {
  const { course, mode } = req.body || {};
  const cleanCourse = String(course || '').trim();
  if (!cleanCourse || !['practice', 'exam'].includes(mode)) {
    return res.status(400).json({ error: 'Tên khóa hoặc chế độ không hợp lệ!' });
  }
  if (!examSettings.courseModes) examSettings.courseModes = {};
  examSettings.courseModes[cleanCourse] = mode;
  try {
    await persistSettings(examSettings);
    res.json({ success: true, course: cleanCourse, mode, courseModes: examSettings.courseModes });
  } catch (err) {
    console.error('Error persisting course mode:', err);
    res.status(500).json({ error: 'Lỗi lưu chế độ khóa học vào cơ sở dữ liệu!' });
  }
});

// ================= PHONE QR CAMERA VERIFICATION ROUTES =================
// POST /api/verify/session - Create a phone QR verification session
app.post('/api/verify/session', (req, res) => {
  const { cccd, studentName, rank } = req.body || {};
  const token = crypto.randomBytes(12).toString('hex');
  verifySessions.set(token, {
    token,
    cccd: String(cccd || '').trim(),
    studentName: String(studentName || '').trim(),
    rank: String(rank || 'B').trim(),
    status: 'pending',
    photo: null,
    snapshots: [],
    createdAt: Date.now()
  });
  res.json({ token });
});

// GET /api/verify/session/:token - Poll or read session details
app.get('/api/verify/session/:token', (req, res) => {
  const sess = verifySessions.get(req.params.token);
  if (!sess) {
    return res.status(404).json({ error: 'Phiên xác thực đã hết hạn hoặc không tồn tại!' });
  }
  res.json({
    token: sess.token,
    cccd: sess.cccd,
    studentName: sess.studentName,
    rank: sess.rank,
    status: sess.status,
    photo: sess.photo,
    snapshotsCount: sess.snapshots.length
  });
});

// POST /api/verify/session/:token/photo - Upload captured selfie/snapshot from phone
app.post('/api/verify/session/:token/photo', (req, res) => {
  const sess = verifySessions.get(req.params.token);
  if (!sess) {
    return res.status(404).json({ error: 'Phiên xác thực đã hết hạn hoặc không tồn tại!' });
  }
  const { photo, isSnapshot = false, label } = req.body || {};
  if (!photo || typeof photo !== 'string' || !photo.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Dữ liệu ảnh không hợp lệ!' });
  }

  if (!isSnapshot) {
    sess.photo = photo;
    sess.status = 'verified';
    sess.verifiedAt = new Date().toISOString();
    // Also record initial photo as first snapshot
    if (sess.snapshots.length === 0) {
      sess.snapshots.push({
        time: sess.verifiedAt,
        photo,
        label: label || 'Xác thực qua QR điện thoại (Đầu giờ)'
      });
    }
  } else {
    if (sess.snapshots.length < 6) {
      sess.snapshots.push({
        time: new Date().toISOString(),
        photo,
        label: label || 'Ảnh giám sát điện thoại (Trong lúc thi)'
      });
    }
  }

  res.json({ success: true, status: sess.status, snapshotsCount: sess.snapshots.length });
});

// GET /api/exam/session-check/:cccd/:examSessionId - Verify single active exam session
app.get('/api/exam/session-check/:cccd/:examSessionId', (req, res) => {
  const cccd = String(req.params.cccd || '').trim();
  const examSessionId = String(req.params.examSessionId || '').trim();
  if (!cccd) return res.json({ valid: true });
  const active = activeExamSessions.get(cccd);
  if (active && active.examSessionId !== examSessionId) {
    return res.json({
      valid: false,
      reason: 'Số CCCD này vừa đăng nhập làm bài trên một thiết bị khác!'
    });
  }
  res.json({ valid: true });
});

// GET /api/admin/results - Get all student exam submissions (Admin only)
app.get('/api/admin/results', requireAdmin, (req, res) => {
  const deviceMap = computeDeviceCccdMap();
  const summaries = examHistory.map(({ details, snapshots, ...summary }) => {
    const otherCccds = summary.deviceId && deviceMap[summary.deviceId]
      ? [...deviceMap[summary.deviceId]].filter(c => c !== summary.cccd)
      : [];
    const dur = typeof summary.durationSecondsUsed === 'number' ? summary.durationSecondsUsed : null;
    const suspiciousFast = dur !== null && dur < (summary.totalQuestions || 30) * 3.5;

    return {
      ...summary,
      violationsCount: Array.isArray(summary.violations) ? summary.violations.length : 0,
      snapshotsCount: Array.isArray(snapshots) ? snapshots.length : 0,
      firstSnapshot: Array.isArray(snapshots) && snapshots[0] ? snapshots[0].photo : null,
      duplicateDeviceCccds: otherCccds,
      suspiciousFast
    };
  });
  res.json({
    total: summaries.length,
    results: summaries
  });
});

// GET /api/admin/results/:id - Get full details of a specific exam submission (Admin only)
app.get('/api/admin/results/:id', requireAdmin, (req, res) => {
  const record = examHistory.find(r => r.id === req.params.id);
  if (!record) {
    return res.status(404).json({ error: 'Không tìm thấy bài làm này!' });
  }
  const student = record.cccd ? studentsMap[String(record.cccd).trim()] : null;
  const deviceMap = computeDeviceCccdMap();
  const duplicateDeviceCccds = record.deviceId && deviceMap[record.deviceId]
    ? [...deviceMap[record.deviceId]].filter(c => c !== record.cccd)
    : [];
  const dur = typeof record.durationSecondsUsed === 'number' ? record.durationSecondsUsed : null;
  const suspiciousFast = dur !== null && dur < (record.totalQuestions || 30) * 3.5;

  res.json({
    ...record,
    dob: record.dob || student?.dob || '',
    photo: student?.photo || null,
    duplicateDeviceCccds,
    suspiciousFast
  });
});

// DELETE /api/admin/results/:id - Delete a specific exam submission (Admin only)
app.delete('/api/admin/results/:id', requireAdmin, async (req, res) => {
  examHistory = examHistory.filter(r => r.id !== req.params.id);
  try {
    await persistDeleteExamRecord(req.params.id, examHistory);
  } catch (err) {
    console.error('Error deleting exam record:', err);
  }
  res.json({ success: true, total: examHistory.length });
});

// DELETE /api/admin/results - Clear all exam submissions (Admin only)
app.delete('/api/admin/results', requireAdmin, async (req, res) => {
  examHistory = [];
  try {
    await persistClearAllExamRecords();
  } catch (err) {
    console.error('Error clearing exam records:', err);
  }
  res.json({ success: true, total: 0 });
});

// GET /api/students/cccd/:cccd - Lookup student by CCCD / CMT + effective mode for their course
app.get('/api/students/cccd/:cccd', (req, res) => {
  const cccd = String(req.params.cccd || '').trim();
  const student = studentsMap[cccd];
  if (!student) {
    return res.status(404).json({ error: `Không tìm thấy học viên có số CCCD ${cccd}` });
  }
  const config = EXAM_CONFIGS[student.rank] || EXAM_CONFIGS['B'];
  const courseMode = getCourseMode(student.course);
  const isOfficialExam = courseMode === 'exam';

  res.json({
    ...student,
    courseMode,
    effectiveSettings: {
      courseMode,
      requireExamCode: isOfficialExam && Boolean(examSettings.requireExamCode),
      requireCameraVerify: isOfficialExam && Boolean(examSettings.requireCameraVerify),
      minFaceMatchScore: Number(examSettings.minFaceMatchScore) || 70,
      antiCheatTabSwitch: isOfficialExam && Boolean(examSettings.antiCheatTabSwitch),
      maxViolations: Number(examSettings.maxViolations) || 3,
      maxAttempts: isOfficialExam ? (Number(examSettings.maxAttempts) || 0) : 0,
      captureIntervalSec: Number(examSettings.captureIntervalSec) || 240
    },
    totalQuestions: config.total,
    durationMinutes: config.duration / 60,
    passScore: config.passScore
  });
});

// GET /api/stats
app.get('/api/stats', (req, res) => {
  const chapters = {};
  let criticalCount = 0;
  let hasImageCount = 0;

  questions.forEach(q => {
    if (q.is_critical) criticalCount++;
    if (q.image) hasImageCount++;
    const ch = q.chapter;
    if (!chapters[ch]) {
      chapters[ch] = {
        chapter: ch,
        name: q.chapter_name,
        count: 0
      };
    }
    chapters[ch].count++;
  });

  res.json({
    total: questions.length,
    criticalCount,
    hasImageCount,
    chapters: Object.values(chapters),
    examConfigs: EXAM_CONFIGS
  });
});

// GET /api/questions
app.get('/api/questions', (req, res) => {
  const { chapter, critical, search, page = 1, limit = 50 } = req.query;
  let filtered = [...questions];

  if (chapter && chapter !== 'all') {
    filtered = filtered.filter(q => q.chapter === parseInt(chapter));
  }

  if (critical === 'true') {
    filtered = filtered.filter(q => q.is_critical);
  }

  if (search) {
    const s = search.toLowerCase();
    filtered = filtered.filter(q => q.question.toLowerCase().includes(s) || q.id.toString() === s);
  }

  const p = parseInt(page);
  const l = parseInt(limit);
  const total = filtered.length;
  const start = (p - 1) * l;
  const data = filtered.slice(start, start + l);

  res.json({
    total,
    page: p,
    limit: l,
    totalPages: Math.ceil(total / l),
    data
  });
});

// GET /api/questions/:id
app.get('/api/questions/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const question = questions.find(q => q.id === id);
  if (!question) {
    return res.status(404).json({ error: 'Question not found' });
  }
  res.json(question);
});

// Helper: Shuffle array
function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// POST /api/exam/generate
app.post('/api/exam/generate', (req, res) => {
  const { rank, sbd, cccd, examCode, deviceId } = req.body;
  const cleanCccd = String(cccd || '').trim();
  const student = cleanCccd ? studentsMap[cleanCccd] : null;
  const courseMode = getCourseMode(student?.course);

  // Enforce exam code & max attempts ONLY in official 'exam' mode
  if (courseMode === 'exam') {
    if (examSettings.requireExamCode) {
      const expected = String(examSettings.examCode || '').trim().toUpperCase();
      const provided = String(examCode || '').trim().toUpperCase();
      if (!provided || provided !== expected) {
        return res.status(403).json({ error: 'Mã ca thi không đúng hoặc chưa được nhập!' });
      }
    }

    if (examSettings.maxAttempts > 0 && cleanCccd) {
      const usedExamAttempts = examHistory.filter(r => r.cccd === cleanCccd && r.examMode === 'exam').length;
      if (usedExamAttempts >= examSettings.maxAttempts) {
        return res.status(403).json({
          error: `Học viên này đã sử dụng hết ${usedExamAttempts}/${examSettings.maxAttempts} lượt thi chính thức quy định!`
        });
      }
    }
  }

  const actualRank = (rank && EXAM_CONFIGS[rank]) ? rank : (sbd ? getRankFromSBD(parseInt(sbd)) : 'B');
  const config = EXAM_CONFIGS[actualRank] || EXAM_CONFIGS['B'];

  const examSessionId = crypto.randomBytes(10).toString('hex');
  if (cleanCccd) {
    activeExamSessions.set(cleanCccd, {
      examSessionId,
      deviceId: deviceId || '',
      startedAt: Date.now()
    });
  }

  const criticalPool = questions.filter(q => q.is_critical);
  const nonCriticalPool = questions.filter(q => !q.is_critical);

  // Group by chapter
  const byChapter = {};
  for (let c = 1; c <= 6; c++) {
    byChapter[c] = nonCriticalPool.filter(q => q.chapter === c);
  }

  const selected = [];
  const selectedIds = new Set();

  // 1. Pick 1 critical question
  const shuffledCritical = shuffle(criticalPool);
  for (let i = 0; i < (config.criticalCount || 1); i++) {
    const q = shuffledCritical[i];
    selected.push(q);
    selectedIds.add(q.id);
  }

  // 2. Select questions proportionally per chapter
  const dist = config.dist;
  for (const ch of [1, 2, 3, 4, 5, 6]) {
    const needed = dist[ch] || 0;
    const available = shuffle(byChapter[ch].filter(q => !selectedIds.has(q.id)));
    for (let i = 0; i < Math.min(needed, available.length); i++) {
      selected.push(available[i]);
      selectedIds.add(available[i].id);
    }
  }

  // Fill up if still less than total
  while (selected.length < config.total) {
    const remaining = nonCriticalPool.filter(q => !selectedIds.has(q.id));
    if (remaining.length === 0) break;
    const pick = remaining[Math.floor(Math.random() * remaining.length)];
    selected.push(pick);
    selectedIds.add(pick.id);
  }

  // Trim to exact total
  const finalQuestions = selected.slice(0, config.total);

  res.json({
    examId: `EXAM-${actualRank}-${Date.now()}`,
    examSessionId,
    sbd: sbd || 2,
    candidateName: sbd ? `THÍ SINH SỐ ${sbd}` : 'THÍ SINH SỐ 2',
    rank: actualRank,
    rankName: config.name,
    totalQuestions: config.total,
    durationSeconds: config.duration,
    passScore: config.passScore,
    questions: finalQuestions.map((q, index) => ({
      index: index + 1,
      id: q.id,
      chapter: q.chapter,
      chapter_name: q.chapter_name,
      question: q.question,
      image: q.image ? `/images/${path.basename(q.image)}` : null,
      options: q.options,
      correct_option: q.correct_option,
      is_critical: q.is_critical,
      explanation: q.explanation
    }))
  });
});

// POST /api/exam/submit
app.post('/api/exam/submit', async (req, res) => {
  const {
    rank = 'B',
    answers = {},
    questionIds = [],
    sbd,
    cccd,
    studentName,
    course,
    dob,
    startedAt,
    deviceId = '',
    verifyToken = '',
    verifyMethod = 'none',
    faceMatchScore = null,
    webcamSnapshots = [],
    violations = [],
    autoSubmittedReason = ''
  } = req.body;
  const config = EXAM_CONFIGS[rank] || EXAM_CONFIGS['B'];

  let correctCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  let failedDueToCritical = false;
  const details = [];

  questionIds.forEach((id, index) => {
    const q = questions.find(item => item.id === id);
    if (!q) return;

    const rawAnswer = answers[id];
    let userAnswers = [];
    if (Array.isArray(rawAnswer)) {
      userAnswers = rawAnswer;
    } else if (rawAnswer !== undefined && rawAnswer !== null) {
      userAnswers = [rawAnswer];
    }

    const isAttempted = userAnswers.length > 0;
    // Standard 600 questions rule: exactly 1 option is correct
    const isCorrect = userAnswers.length === 1 && userAnswers[0] === q.correct_option;

    if (!isAttempted) {
      unattemptedCount++;
    } else if (isCorrect) {
      correctCount++;
    } else {
      wrongCount++;
      if (q.is_critical) {
        failedDueToCritical = true;
      }
    }

    details.push({
      index: index + 1,
      id: q.id,
      question: q.question,
      image: q.image ? `/images/${path.basename(q.image)}` : null,
      options: q.options,
      correct_option: q.correct_option,
      user_answer: userAnswers,
      is_correct: isCorrect,
      is_critical: q.is_critical,
      explanation: q.explanation
    });
  });

  const passed = correctCount >= config.passScore && !failedDueToCritical;

  const studentFromMap = cccd ? studentsMap[String(cccd).trim()] : null;
  const cleanCccd = cccd || studentFromMap?.cccd || '';
  const resolvedCourse = course || studentFromMap?.course || 'THI KẾT THÚC MÔN LÝ THUYẾT';
  const examMode = getCourseMode(resolvedCourse);
  const prevAttempts = cleanCccd
    ? examHistory.filter(r => r.cccd === cleanCccd && (r.examMode || 'exam') === examMode).length
    : 0;

  // Clear active exam session on submit
  if (cleanCccd) {
    activeExamSessions.delete(cleanCccd);
  }

  // Merge snapshots from PC webcam and/or Phone QR verify session (max 6)
  let allSnapshots = Array.isArray(webcamSnapshots) ? webcamSnapshots.slice(0, 6) : [];
  if (verifyToken && verifySessions.has(verifyToken)) {
    const sess = verifySessions.get(verifyToken);
    if (Array.isArray(sess.snapshots) && sess.snapshots.length > 0) {
      allSnapshots = [...sess.snapshots, ...allSnapshots].slice(0, 6);
    } else if (sess.photo && allSnapshots.length === 0) {
      allSnapshots = [{ time: sess.verifiedAt || new Date().toISOString(), photo: sess.photo, label: 'Ảnh xác thực điện thoại' }];
    }
    verifySessions.delete(verifyToken);
  }

  const submittedIso = new Date().toISOString();
  const startedIso = startedAt || submittedIso;
  const durationSecondsUsed = Math.max(
    1,
    Math.round((new Date(submittedIso).getTime() - new Date(startedIso).getTime()) / 1000)
  );
  const clientIp = (req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress || '').trim();

  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    startedAt: startedIso,
    submittedAt: submittedIso,
    durationSecondsUsed,
    attemptNumber: prevAttempts + 1,
    examMode,
    cccd: cleanCccd,
    studentName: studentName || studentFromMap?.name || `THÍ SINH SỐ ${sbd || 2}`,
    dob: dob || studentFromMap?.dob || '',
    course: resolvedCourse,
    sbd: sbd || studentFromMap?.sbd || 2,
    rank,
    totalQuestions: questionIds.length,
    correctCount,
    wrongCount,
    unattemptedCount,
    passScore: config.passScore,
    passed,
    failedDueToCritical,
    deviceId: String(deviceId || ''),
    clientIp,
    verifyMethod,
    faceMatchScore: typeof faceMatchScore === 'number' ? faceMatchScore : null,
    snapshots: allSnapshots,
    violations: Array.isArray(violations) ? violations : [],
    autoSubmittedReason: String(autoSubmittedReason || ''),
    details
  };

  // Save exam attempt to history (newest first)
  examHistory.unshift(record);
  try {
    await persistInsertExamRecord(record, examHistory);
  } catch (err) {
    console.error('Error persisting exam submission:', err);
  }

  res.json(record);
});

// SPA fallback for React router / frontend routes (Production / Render)
if (fs.existsSync(CLIENT_DIST)) {
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/images')) {
      return next();
    }
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

// Initialize MongoDB Atlas (or local JSON fallback), then start server
async function startServer() {
  const loaded = await initStorage(DEFAULT_SETTINGS);
  studentsMap = loaded.studentsMap;
  examHistory = loaded.examHistory;
  examSettings = loaded.examSettings;

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
