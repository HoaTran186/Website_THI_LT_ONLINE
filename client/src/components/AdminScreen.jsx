import React, { useState, useEffect, useRef } from 'react';
import {
  Upload, Users, Trash2, Search, CheckCircle, AlertCircle,
  FileText, User, ClipboardList, Eye, LogOut, ShieldCheck, XCircle, Printer,
  Settings, Camera, AlertTriangle, RefreshCw, Save
} from 'lucide-react';
import { parseBC1Xml } from '../utils/bc1Parser';
import { exportExamReportPdf } from '../utils/exportExamPdf';
import ExamReview from './ExamReview';

export default function AdminScreen({ adminToken, onAdminLogout, onOpenImageModal }) {
  const [subTab, setSubTab] = useState('students'); // 'students' | 'results' | 'settings'
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [results, setResults] = useState([]);
  const [settings, setSettings] = useState({
    requireExamCode: false,
    examCode: 'ST2026',
    requireCameraVerify: true,
    minFaceMatchScore: 70,
    antiCheatTabSwitch: true,
    maxViolations: 3,
    maxAttempts: 0,
    captureIntervalSec: 240,
    courseModes: {}
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');
  const [togglingCourse, setTogglingCourse] = useState('');
  const [storageStatus, setStorageStatus] = useState(null);

  // Filters & pagination for students
  const STUDENTS_PER_PAGE = 46;
  const RESULTS_PER_PAGE = 46;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('ALL');
  const [selectedRank, setSelectedRank] = useState('ALL');
  const [studentPage, setStudentPage] = useState(1);

  // Filters & pagination for results
  const [resSearch, setResSearch] = useState('');
  const [resStatus, setResStatus] = useState('ALL'); // 'ALL' | 'PASS' | 'FAIL'
  const [resRank, setResRank] = useState('ALL');
  const [resMode, setResMode] = useState('ALL'); // 'ALL' | 'exam' | 'practice'
  const [resultPage, setResultPage] = useState(1);

  const studentTableTopRef = useRef(null);
  const resultTableTopRef = useRef(null);

  useEffect(() => {
    setStudentPage(1);
  }, [searchQuery, selectedCourse, selectedRank]);

  useEffect(() => {
    setResultPage(1);
  }, [resSearch, resStatus, resRank, resMode]);

  // Review full exam details for a student
  const [reviewRecord, setReviewRecord] = useState(null);

  // Import state
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  const authHeaders = { 'x-admin-token': adminToken };

  const loadAllData = async () => {
    try {
      const [stRes, histRes, setRes] = await Promise.all([
        fetch('/api/students', { headers: authHeaders }),
        fetch('/api/admin/results', { headers: authHeaders }),
        fetch('/api/admin/settings', { headers: authHeaders })
      ]);

      if (stRes.status === 401 || histRes.status === 401 || setRes.status === 401) {
        onAdminLogout();
        return;
      }

      const stData = await stRes.json();
      const histData = await histRes.json();
      const setData = await setRes.json();
      setStudents(stData.students || []);
      setCourses(stData.courses || []);
      setResults(histData.results || []);
      if (setData && typeof setData === 'object') {
        const { storageStatus: stStatus, ...cleanSettings } = setData;
        setSettings(prev => ({ ...prev, ...cleanSettings }));
        if (stStatus) setStorageStatus(stStatus);
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Lỗi tải dữ liệu từ máy chủ!' });
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(settings)
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu cấu hình!');
      setSettings(data.settings);
      setSettingsMsg('✔ Đã lưu cấu hình chống gian lận & Mã ca thi thành công!');
    } catch (err) {
      setSettingsMsg(`⚠ ${err.message}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleCourseMode = async (courseName, mode) => {
    setTogglingCourse(courseName);
    try {
      const res = await fetch('/api/admin/course-mode', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ course: courseName, mode })
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = await res.json();
      if (res.ok && data.courseModes) {
        setSettings(prev => ({ ...prev, courseModes: data.courseModes }));
      }
    } finally {
      setTogglingCourse('');
    }
  };

  const generateRandomCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'ST';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    setSettings(prev => ({ ...prev, examCode: code }));
  };

  useEffect(() => {
    loadAllData();
  }, [adminToken]);

  const processFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setImporting(true);
    setStatusMsg(null);

    try {
      let allParsed = [];
      let parsedCourses = [];
      let duplicateCourses = [];
      let failedFiles = [];

      const existingCourseSet = new Set(courses.map(c => String(c || '').trim().toUpperCase()));
      const batchCourseSet = new Set();

      for (const file of files) {
        try {
          const text = await file.text();

          // Quick pre-check course name before decoding JP2 portraits
          const tenMatch = text.match(/<TEN_KHOA_HOC>([^<]+)<\/TEN_KHOA_HOC>/i);
          const maMatch = text.match(/<MA_KHOA_HOC>([^<]+)<\/MA_KHOA_HOC>/i);
          const quickCourse = (tenMatch?.[1] || maMatch?.[1] || '').trim();
          if (quickCourse) {
            const key = quickCourse.toUpperCase();
            if (existingCourseSet.has(key) || batchCourseSet.has(key)) {
              duplicateCourses.push(quickCourse);
              continue;
            }
          }

          const { students: stList, courseName } = parseBC1Xml(text);
          const resolvedCourse = String(courseName || stList[0]?.course || '').trim();
          if (resolvedCourse) {
            const key = resolvedCourse.toUpperCase();
            if (existingCourseSet.has(key) || batchCourseSet.has(key)) {
              duplicateCourses.push(resolvedCourse);
              continue;
            }
            batchCourseSet.add(key);
          }

          if (stList.length > 0) {
            allParsed = allParsed.concat(stList);
            if (resolvedCourse) parsedCourses.push(resolvedCourse);
          } else {
            failedFiles.push(`${file.name} (không có học viên)`);
          }
        } catch {
          failedFiles.push(`${file.name} (lỗi định dạng XML)`);
        }
      }

      if (duplicateCourses.length > 0 && allParsed.length === 0) {
        setStatusMsg({
          type: 'error',
          text: `Lỗi: Khóa "${[...new Set(duplicateCourses)].join(', ')}" đã được import BC1 rồi! Không thể import trùng khóa.`
        });
        setImporting(false);
        return;
      }

      if (allParsed.length === 0) {
        setStatusMsg({
          type: 'error',
          text: `Không đọc được học viên nào! ${failedFiles.length > 0 ? 'Chi tiết: ' + failedFiles.join(', ') : ''}`
        });
        setImporting(false);
        return;
      }

      const res = await fetch('/api/bc1/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ students: allParsed })
      });
      if (res.status === 401) {
        onAdminLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu dữ liệu lên máy chủ');

      await loadAllData();

      const courseText = parsedCourses.length > 0 ? ` — Khóa: ${[...new Set(parsedCourses)].join(', ')}` : '';
      const dupWarn = duplicateCourses.length > 0 ? ` (Bỏ qua khóa đã import rồi: ${[...new Set(duplicateCourses)].join(', ')})` : '';
      const warnText = failedFiles.length > 0 ? ` (Lỗi file: ${failedFiles.join(', ')})` : '';
      setStatusMsg({
        type: 'success',
        text: `Import thành công ${data.importedCount} học viên${courseText}! Tổng hệ thống: ${data.totalCount} học viên.${dupWarn}${warnText}`
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message || 'Lỗi khi import file BC1!' });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteStudent = async (cccd, name) => {
    if (!window.confirm(`Xóa học viên "${name}" (CCCD: ${cccd}) khỏi danh sách?`)) return;
    await fetch(`/api/students/${encodeURIComponent(cccd)}`, { method: 'DELETE', headers: authHeaders });
    await loadAllData();
  };

  const handleDeleteCourse = async (courseName, count) => {
    if (!window.confirm(`Bạn có chắc muốn xóa toàn bộ ${count} học viên của khóa "${courseName}"?`)) return;
    await fetch(`/api/students/course/${encodeURIComponent(courseName)}`, { method: 'DELETE', headers: authHeaders });
    if (selectedCourse === courseName) {
      setSelectedCourse('ALL');
    }
    await loadAllData();
    setStatusMsg({ type: 'success', text: `Đã xóa khóa "${courseName}" (${count} học viên).` });
  };

  const handleClearAllStudents = async () => {
    if (!window.confirm(`Bạn có chắc muốn xóa TẤT CẢ ${students.length} học viên đã import?`)) return;
    await fetch('/api/students', { method: 'DELETE', headers: authHeaders });
    await loadAllData();
    setStatusMsg({ type: 'success', text: 'Đã xóa toàn bộ danh sách học viên BC1.' });
  };

  const handleViewResultDetail = async (id) => {
    try {
      const res = await fetch(`/api/admin/results/${encodeURIComponent(id)}`, { headers: authHeaders });
      if (!res.ok) return;
      const fullRecord = await res.json();
      setReviewRecord(fullRecord);
    } catch {
      setStatusMsg({ type: 'error', text: 'Không thể tải chi tiết bài làm!' });
    }
  };

  const handleExportPdf = async (id) => {
    try {
      const res = await fetch(`/api/admin/results/${encodeURIComponent(id)}`, { headers: authHeaders });
      if (!res.ok) return;
      const fullRecord = await res.json();
      exportExamReportPdf(fullRecord);
    } catch {
      setStatusMsg({ type: 'error', text: 'Không thể tải dữ liệu để xuất PDF!' });
    }
  };

  const handleDeleteResult = async (id) => {
    if (!window.confirm('Xóa lịch sử bài làm này?')) return;
    await fetch(`/api/admin/results/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders });
    await loadAllData();
  };

  const handleClearAllResults = async () => {
    if (!window.confirm(`Xóa TẤT CẢ ${results.length} bài làm của học viên?`)) return;
    await fetch('/api/admin/results', { method: 'DELETE', headers: authHeaders });
    await loadAllData();
  };

  const formatDateTime = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return d.toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  };

  const rankBadgeStyle = (rank) => {
    const colors = {
      'B': { bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
      'C1': { bg: '#fef3c7', color: '#b45309', border: '#fcd34d' },
      'C': { bg: '#fee2e2', color: '#b91c1c', border: '#fca5a5' },
      'A1': { bg: '#dcfce7', color: '#15803d', border: '#86efac' },
      'A': { bg: '#f3e8ff', color: '#7e22ce', border: '#d8b4fe' }
    };
    const c = colors[rank] || colors['B'];
    return {
      display: 'inline-block',
      padding: '2px 10px',
      borderRadius: '12px',
      fontWeight: 800,
      fontSize: '12px',
      background: c.bg,
      color: c.color,
      border: `1px solid ${c.border}`
    };
  };

  // If Admin clicked "Xem chi tiết bài làm", show full ExamReview
  if (reviewRecord) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{
          background: '#0f172a',
          color: '#ffde59',
          padding: '10px 14px',
          fontSize: '13px',
          fontWeight: 700,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px'
        }}>
          <span>
            📋 ĐANG XEM BÀI LÀM CỦA: {reviewRecord.studentName} — CCCD: {reviewRecord.cccd || '-'} — Nộp lúc: {formatDateTime(reviewRecord.submittedAt)}
          </span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(reviewRecord.examMode || 'exam') === 'exam' && (
              <button
                type="button"
                onClick={() => exportExamReportPdf(reviewRecord)}
                style={{
                  background: '#16a34a',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '4px 12px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px'
                }}
              >
                <Printer size={14} />
                <span>Xuất Biên bản PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setReviewRecord(null)}
              style={{
                background: '#334155',
                color: '#fff',
                border: '1px solid #64748b',
                borderRadius: '4px',
                padding: '4px 12px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              ← Quay lại Quản lý Bài làm
            </button>
          </div>
        </div>

        {/* Proctoring Photo Comparison & Violation Audit Panel */}
        <div style={{
          background: '#f8fafc',
          borderBottom: '2px solid #cbd5e1',
          padding: '14px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ fontWeight: 900, fontSize: '14px', color: '#003366', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Camera size={17} color="#005090" />
              <span>ĐỐI CHIẾU ẢNH BC1 &amp; GIÁM SÁT CHỐNG GIAN LẬN</span>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '12.5px', fontWeight: 700 }}>
              {typeof reviewRecord.faceMatchScore === 'number' && (
                <span style={{ background: '#dcfce7', color: '#15803d', border: '1px solid #86efac', padding: '3px 9px', borderRadius: '4px' }}>
                  ✔ AI Khớp BC1: {reviewRecord.faceMatchScore}%
                </span>
              )}
              <span style={{ background: '#e2e8f0', padding: '3px 9px', borderRadius: '4px', color: '#334155' }}>
                ⏱ Thời gian làm: {reviewRecord.durationSecondsUsed ? `${Math.floor(reviewRecord.durationSecondsUsed / 60)}p ${reviewRecord.durationSecondsUsed % 60}s` : '-'}
              </span>
              {reviewRecord.clientIp && (
                <span style={{ background: '#e2e8f0', padding: '3px 9px', borderRadius: '4px', color: '#334155' }}>
                  IP: {reviewRecord.clientIp}
                </span>
              )}
              {reviewRecord.deviceId && (
                <span style={{ background: '#e2e8f0', padding: '3px 9px', borderRadius: '4px', color: '#334155', fontFamily: 'Consolas, monospace' }}>
                  Thiết bị: {reviewRecord.deviceId}
                </span>
              )}
              {reviewRecord.duplicateDeviceCccds?.length > 0 && (
                <span style={{ background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', padding: '3px 9px', borderRadius: '4px' }}>
                  🚨 TRÙNG MÁY VỚI CCCD: {reviewRecord.duplicateDeviceCccds.join(', ')}
                </span>
              )}
              {reviewRecord.suspiciousFast && (
                <span style={{ background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d', padding: '3px 9px', borderRadius: '4px' }}>
                  ⚡ TỐC ĐỘ LÀM BÀI QUÁ NHANH
                </span>
              )}
            </div>
          </div>

          {reviewRecord.autoSubmittedReason && (
            <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b', padding: '8px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 700 }}>
              🚨 Lý do tự động thu bài: {reviewRecord.autoSubmittedReason}
            </div>
          )}

          {/* Side-by-Side Photos: BC1 Portrait vs Captured Camera Snapshots */}
          <div style={{ display: 'flex', gap: '14px', overflowX: 'auto', paddingBottom: '4px', alignItems: 'flex-start' }}>
            {/* Original BC1 Photo */}
            <div style={{
              background: '#ffffff',
              border: '2px solid #005090',
              borderRadius: '6px',
              padding: '6px',
              width: '126px',
              flexShrink: 0,
              textAlign: 'center'
            }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#005090', marginBottom: '4px' }}>ẢNH GỐC BC1</div>
              <div style={{ width: '110px', height: '135px', background: '#e2e8f0', overflow: 'hidden', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                {reviewRecord.photo ? (
                  <img
                    src={reviewRecord.photo}
                    alt="BC1"
                    onClick={() => onOpenImageModal && onOpenImageModal(reviewRecord.photo)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }}
                  />
                ) : (
                  <User size={38} color="#94a3b8" />
                )}
              </div>
            </div>

            {/* Captured Camera Snapshots */}
            {Array.isArray(reviewRecord.snapshots) && reviewRecord.snapshots.length > 0 ? (
              reviewRecord.snapshots.map((snap, idx) => (
                <div key={idx} style={{
                  background: '#ffffff',
                  border: snap.label?.includes('vi phạm') ? '2px solid #dc2626' : '2px solid #16a34a',
                  borderRadius: '6px',
                  padding: '6px',
                  width: '152px',
                  flexShrink: 0,
                  textAlign: 'center'
                }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 800, color: snap.label?.includes('vi phạm') ? '#dc2626' : '#15803d', marginBottom: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={snap.label}>
                    {snap.label || `Ảnh giám sát #${idx + 1}`}
                  </div>
                  <div style={{ width: '136px', height: '115px', background: '#0f172a', overflow: 'hidden', borderRadius: '4px', margin: '0 auto' }}>
                    <img
                      src={snap.photo}
                      alt={snap.label}
                      onClick={() => onOpenImageModal && onOpenImageModal(snap.photo)}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }}
                    />
                  </div>
                  <div style={{ fontSize: '10px', color: '#64748b', marginTop: '4px' }}>
                    {formatDateTime(snap.time)}
                  </div>
                </div>
              ))
            ) : (
              <div style={{ padding: '20px', color: '#64748b', fontSize: '13px', fontStyle: 'italic' }}>
                Không có ảnh camera giám sát cho bài thi này (tắt yêu cầu camera hoặc bài thi trước khi bật giám sát).
              </div>
            )}
          </div>

          {/* Violation Logs */}
          {Array.isArray(reviewRecord.violations) && reviewRecord.violations.length > 0 && (
            <div style={{ background: '#fff7ed', border: '1px solid #fdba74', borderRadius: '6px', padding: '8px 12px', fontSize: '12.5px' }}>
              <div style={{ fontWeight: 800, color: '#c2410c', marginBottom: '4px' }}>
                ⚠ Nhật ký vi phạm chuyển Tab / thoát Toàn màn hình ({reviewRecord.violations.length} lần):
              </div>
              <ul style={{ margin: 0, paddingLeft: '18px', color: '#7c2d12' }}>
                {reviewRecord.violations.map((v, i) => (
                  <li key={i}>
                    <strong>{formatDateTime(v.time)}</strong>: {v.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <ExamReview
          result={reviewRecord}
          onBackToResult={() => setReviewRecord(null)}
          onRetry={() => setReviewRecord(null)}
          onOpenImageModal={onOpenImageModal}
        />
      </div>
    );
  }

  // Count attempts per student CCCD
  const attemptsByCccd = {};
  results.forEach(r => {
    if (!r.cccd) return;
    if (!attemptsByCccd[r.cccd]) {
      attemptsByCccd[r.cccd] = { count: 0, passedCount: 0, latest: r };
    }
    attemptsByCccd[r.cccd].count++;
    if (r.passed) attemptsByCccd[r.cccd].passedCount++;
  });

  const filteredStudents = students.filter(st => {
    const q = searchQuery.trim().toLowerCase();
    const matchSearch = !q ||
      (st.cccd || '').toLowerCase().includes(q) ||
      (st.name || '').toLowerCase().includes(q) ||
      (st.course || '').toLowerCase().includes(q);
    const matchCourse = selectedCourse === 'ALL' || st.course === selectedCourse;
    const matchRank = selectedRank === 'ALL' || st.rank === selectedRank;
    return matchSearch && matchCourse && matchRank;
  });

  const filteredResults = results.filter(r => {
    const q = resSearch.trim().toLowerCase();
    const matchSearch = !q ||
      (r.cccd || '').toLowerCase().includes(q) ||
      (r.studentName || '').toLowerCase().includes(q) ||
      (r.course || '').toLowerCase().includes(q);
    const matchStatus = resStatus === 'ALL' || (resStatus === 'PASS' ? r.passed : !r.passed);
    const matchRank = resRank === 'ALL' || r.rank === resRank;
    const itemMode = r.examMode || 'exam';
    const matchMode = resMode === 'ALL' || itemMode === resMode;
    return matchSearch && matchStatus && matchRank && matchMode;
  });

  const passedTotal = results.filter(r => r.passed).length;

  // Pagination slices (46 items per page)
  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE));
  const safeStudentPage = Math.min(studentPage, totalStudentPages);
  const studentStartIdx = (safeStudentPage - 1) * STUDENTS_PER_PAGE;
  const paginatedStudents = filteredStudents.slice(studentStartIdx, studentStartIdx + STUDENTS_PER_PAGE);

  const totalResultPages = Math.max(1, Math.ceil(filteredResults.length / RESULTS_PER_PAGE));
  const safeResultPage = Math.min(resultPage, totalResultPages);
  const resultStartIdx = (safeResultPage - 1) * RESULTS_PER_PAGE;
  const paginatedResults = filteredResults.slice(resultStartIdx, resultStartIdx + RESULTS_PER_PAGE);

  const renderPaginationBar = (currentPage, totalPages, totalItems, perPage, onPageChange, scrollRef, unitLabel) => {
    if (totalPages <= 1) return null;

    const startItem = (currentPage - 1) * perPage + 1;
    const endItem = Math.min(currentPage * perPage, totalItems);

    const goTo = (p) => {
      const clamped = Math.max(1, Math.min(totalPages, p));
      onPageChange(clamped);
      if (scrollRef?.current) {
        scrollRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    // Build smart page numbers with ellipsis if needed
    const pageNumbers = [];
    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || (p >= currentPage - 2 && p <= currentPage + 2)) {
        pageNumbers.push(p);
      } else if (pageNumbers[pageNumbers.length - 1] !== '...') {
        pageNumbers.push('...');
      }
    }

    const navBtnStyle = (disabled) => ({
      padding: '6px 11px',
      borderRadius: '5px',
      border: '1px solid #cbd5e1',
      background: disabled ? '#f1f5f9' : '#ffffff',
      color: disabled ? '#94a3b8' : '#0f172a',
      fontWeight: 700,
      fontSize: '13px',
      cursor: disabled ? 'not-allowed' : 'pointer'
    });

    return (
      <div style={{
        marginTop: '16px',
        paddingTop: '14px',
        borderTop: '1px solid #e2e8f0',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#475569' }}>
          Đang xem <strong>{startItem} – {endItem}</strong> trên tổng số <strong>{totalItems}</strong> {unitLabel} (Trang <strong>{currentPage}</strong>/{totalPages})
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <button type="button" disabled={currentPage <= 1} onClick={() => goTo(1)} style={navBtnStyle(currentPage <= 1)}>
            « Đầu
          </button>
          <button type="button" disabled={currentPage <= 1} onClick={() => goTo(currentPage - 1)} style={navBtnStyle(currentPage <= 1)}>
            ‹ Trước
          </button>

          {pageNumbers.map((p, i) =>
            p === '...' ? (
              <span key={`el-${i}`} style={{ padding: '0 6px', color: '#64748b', fontWeight: 700 }}>…</span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => goTo(p)}
                style={{
                  minWidth: '34px',
                  padding: '6px 10px',
                  borderRadius: '5px',
                  border: p === currentPage ? '1px solid #005090' : '1px solid #cbd5e1',
                  background: p === currentPage ? '#005090' : '#ffffff',
                  color: p === currentPage ? '#ffffff' : '#0f172a',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                {p}
              </button>
            )
          )}

          <button type="button" disabled={currentPage >= totalPages} onClick={() => goTo(currentPage + 1)} style={navBtnStyle(currentPage >= totalPages)}>
            Sau ›
          </button>
          <button type="button" disabled={currentPage >= totalPages} onClick={() => goTo(totalPages)} style={navBtnStyle(currentPage >= totalPages)}>
            Cuối »
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="admin-container">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xml,.XML,.bc1,.txt"
        multiple
        onChange={(e) => processFiles(e.target.files)}
        style={{ display: 'none' }}
      />

      {/* Admin Top Bar */}
      <div style={{
        background: 'linear-gradient(90deg, #0f172a 0%, #1e3a5f 100%)',
        color: '#ffffff',
        borderRadius: '8px',
        padding: '16px 22px',
        marginBottom: '18px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <ShieldCheck size={28} color="#ffde59" />
          <div>
            <h2 style={{ fontSize: '18px', fontWeight: 900, margin: 0, letterSpacing: '0.4px' }}>
              TRANG QUẢN TRỊ VIÊN (ADMIN)
            </h2>
            <div style={{ fontSize: '12.5px', opacity: 0.85, marginTop: '2px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>Quản lý import file BC1, danh sách học viên &amp; theo dõi bài làm thi sát hạch</span>
              {storageStatus && (
                <span
                  title={storageStatus.error || (storageStatus.mode === 'mongodb' ? `Đang kết nối MongoDB Atlas (${storageStatus.dbName})` : 'Chưa gắn MONGODB_URI — dữ liệu đang lưu file JSON cục bộ')}
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 800,
                    padding: '2px 9px',
                    borderRadius: '12px',
                    background: storageStatus.mode === 'mongodb' ? 'rgba(22, 163, 74, 0.25)' : 'rgba(245, 158, 11, 0.25)',
                    color: storageStatus.mode === 'mongodb' ? '#86efac' : '#fde68a',
                    border: `1px solid ${storageStatus.mode === 'mongodb' ? '#4ade80' : '#fbbf24'}`
                  }}
                >
                  {storageStatus.mode === 'mongodb'
                    ? `🟢 MongoDB Atlas (${storageStatus.dbName})`
                    : storageStatus.error
                      ? '🔴 Lỗi MongoDB (Đang dùng JSON tạm)'
                      : '🟡 Lưu JSON cục bộ'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="admin-tabs">
          <button
            type="button"
            onClick={() => setSubTab('students')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: 'none',
              background: subTab === 'students' ? '#ffde59' : 'rgba(255,255,255,0.12)',
              color: subTab === 'students' ? '#0f172a' : '#ffffff',
              fontWeight: 800,
              fontSize: '13.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Users size={16} />
            <span>Import BC1 & Học Viên ({students.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('results')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: 'none',
              background: subTab === 'results' ? '#ffde59' : 'rgba(255,255,255,0.12)',
              color: subTab === 'results' ? '#0f172a' : '#ffffff',
              fontWeight: 800,
              fontSize: '13.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <ClipboardList size={16} />
            <span>Quản Lý Bài Làm ({results.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('settings')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: 'none',
              background: subTab === 'settings' ? '#ffde59' : 'rgba(255,255,255,0.12)',
              color: subTab === 'settings' ? '#0f172a' : '#ffffff',
              fontWeight: 800,
              fontSize: '13.5px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Settings size={16} />
            <span>Chống Gian Lận &amp; Mã Ca Thi</span>
          </button>

          <button
            type="button"
            onClick={onAdminLogout}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid rgba(255,255,255,0.3)',
              background: 'rgba(220, 38, 38, 0.85)',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <LogOut size={15} />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>

      {/* ================= SUB-TAB 1: IMPORT BC1 & STUDENTS ================= */}
      {subTab === 'students' && (
        <>
          <div style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '18px 22px',
            marginBottom: '18px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 900, color: '#003366', margin: 0 }}>
                  Nạp danh sách học viên từ File BC1 (.xml)
                </h3>
                <p style={{ fontSize: '13px', color: '#475569', marginTop: '3px' }}>
                  Chỉ các học viên có trong danh sách BC1 này mới có thể đăng nhập bằng số CCCD để vào phòng thi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                style={{
                  background: 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 800,
                  cursor: importing ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Upload size={17} />
                <span>{importing ? 'Đang giải mã & Import...' : 'Chọn File BC1 (.xml)'}</span>
              </button>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                processFiles(e.dataTransfer.files);
              }}
              style={{
                border: isDragging ? '2px dashed #0066cc' : '2px dashed #94a3b8',
                background: isDragging ? '#eff6ff' : '#f8fafc',
                borderRadius: '8px',
                padding: '20px 16px',
                textAlign: 'center',
                cursor: 'pointer'
              }}
            >
              <FileText size={32} color={isDragging ? '#0066cc' : '#64748b'} style={{ marginBottom: '6px' }} />
              <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#1e293b' }}>
                {importing
                  ? 'Đang đọc file BC1 và giải mã ảnh chân dung 3x4...'
                  : 'Kéo thả các file BC1 (.xml) vào đây hoặc bấm để chọn nhiều file cùng lúc'}
              </div>
            </div>

            {statusMsg && (
              <div style={{
                marginTop: '12px',
                padding: '10px 14px',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13.5px',
                fontWeight: 700,
                background: statusMsg.type === 'success' ? '#f0fdf4' : '#fef2f2',
                color: statusMsg.type === 'success' ? '#15803d' : '#b91c1c',
                border: `1px solid ${statusMsg.type === 'success' ? '#86efac' : '#fca5a5'}`
              }}>
                {statusMsg.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
                <span>{statusMsg.text}</span>
              </div>
            )}
          </div>

          {/* Per-Course Mode Toggle Panel (Thi chính thức vs Luyện tập) */}
          {courses.length > 0 && (
            <div style={{
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '16px 20px',
              marginBottom: '18px',
              boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
            }}>
              <div style={{ marginBottom: '12px' }}>
                <h3 style={{ fontSize: '15.5px', fontWeight: 900, color: '#003366', margin: 0 }}>
                  BẬT / TẮT CHẾ ĐỘ THI &amp; LUYỆN TẬP CHO TỪNG KHÓA HỌC
                </h3>
                <p style={{ fontSize: '12.5px', color: '#475569', marginTop: '3px' }}>
                  • <strong>Luyện tập:</strong> Học viên vào làm bài ngay, <strong>không cần xác thực khuôn mặt</strong>, <strong>không xuất PDF</strong>.<br />
                  • <strong>Thi chính thức:</strong> Bắt buộc <strong>xác thực khuôn mặt AI ≥ {settings.minFaceMatchScore || 70}%</strong>, áp dụng chống gian lận và cho phép Admin <strong>xuất Biên bản PDF</strong>.
                </p>
              </div>
              <div className="admin-course-grid">
                {courses.map(c => {
                  const currentMode = settings.courseModes?.[c] === 'exam' ? 'exam' : 'practice';
                  const stCount = students.filter(s => s.course === c).length;
                  const busy = togglingCourse === c;
                  return (
                    <div key={c} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      background: currentMode === 'exam' ? '#fff5f5' : '#f8fafc',
                      border: `1.5px solid ${currentMode === 'exam' ? '#fca5a5' : '#cbd5e1'}`
                    }}>
                      <div>
                        <div style={{ fontWeight: 900, fontSize: '14px', color: '#0f172a' }}>Khóa: {c}</div>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>{stCount} học viên</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', background: '#e2e8f0', borderRadius: '6px', padding: '3px', gap: '3px' }}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleCourseMode(c, 'practice')}
                            style={{
                              padding: '5px 11px',
                              borderRadius: '4px',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: busy ? 'wait' : 'pointer',
                              background: currentMode === 'practice' ? '#2563eb' : 'transparent',
                              color: currentMode === 'practice' ? '#ffffff' : '#475569'
                            }}
                          >
                            📘 Luyện tập
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleCourseMode(c, 'exam')}
                            style={{
                              padding: '5px 11px',
                              borderRadius: '4px',
                              border: 'none',
                              fontSize: '12px',
                              fontWeight: 800,
                              cursor: busy ? 'wait' : 'pointer',
                              background: currentMode === 'exam' ? '#dc2626' : 'transparent',
                              color: currentMode === 'exam' ? '#ffffff' : '#475569'
                            }}
                          >
                            📝 Thi
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCourse(c, stCount)}
                          style={{
                            background: '#fee2e2',
                            color: '#b91c1c',
                            border: '1px solid #fca5a5',
                            borderRadius: '5px',
                            padding: '5px 9px',
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                          title={`Xóa toàn bộ học viên khóa ${c}`}
                        >
                          <Trash2 size={13} />
                          <span>Xóa khóa</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Student Table */}
          <div ref={studentTableTopRef} style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '16px 20px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
                <div style={{ position: 'relative', minWidth: 'min(100%, 220px)', flex: '1 1 240px' }}>
                  <Search size={16} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm theo CCCD, họ tên, khóa..."
                    style={{ width: '100%', padding: '8px 12px 8px 34px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px' }}
                  />
                </div>
                <select
                  value={selectedCourse}
                  onChange={(e) => setSelectedCourse(e.target.value)}
                  style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px', fontWeight: 600 }}
                >
                  <option value="ALL">Tất cả khóa học ({courses.length})</option>
                  {courses.map(c => <option key={c} value={c}>Khóa: {c}</option>)}
                </select>
                <select
                  value={selectedRank}
                  onChange={(e) => setSelectedRank(e.target.value)}
                  style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px', fontWeight: 600 }}
                >
                  <option value="ALL">Tất cả hạng</option>
                  <option value="B">Hạng B</option>
                  <option value="C1">Hạng C1</option>
                  <option value="C">Hạng C</option>
                </select>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>
                  Tổng: {filteredStudents.length} / {students.length} học viên
                  {totalStudentPages > 1 && ` (Trang ${safeStudentPage}/${totalStudentPages})`}
                </span>
              </div>

              {students.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllStudents}
                  style={{
                    background: '#fef2f2', color: '#b91c1c', border: '1px solid #fca5a5',
                    borderRadius: '6px', padding: '7px 14px', fontSize: '13px', fontWeight: 700,
                    display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <Trash2 size={15} />
                  <span>Xóa tất cả</span>
                </button>
              )}
            </div>

            {filteredStudents.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b', fontWeight: 600 }}>
                Chưa có học viên nào khớp với bộ lọc.
              </div>
            ) : (
              <div className="admin-table-wrap">
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', color: '#0f172a', textAlign: 'left' }}>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1', width: '48px' }}>STT</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1', width: '64px' }}>Ảnh</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Họ và tên</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Số CCCD</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Ngày sinh</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Hạng</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Khóa</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Lịch sử thi</th>
                      <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1', textAlign: 'center' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedStudents.map((st, idx) => {
                      const stat = attemptsByCccd[st.cccd];
                      return (
                        <tr key={st.cccd} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '10px', fontWeight: 700, color: '#475569' }}>{studentStartIdx + idx + 1}</td>
                          <td style={{ padding: '6px 10px' }}>
                            <div style={{
                              width: '40px', height: '52px', background: '#e2e8f0', border: '1px solid #94a3b8',
                              borderRadius: '3px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                              {st.photo ? (
                                <img src={st.photo} alt={st.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <User size={20} color="#94a3b8" />
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '10px', fontWeight: 800, color: '#003366', textTransform: 'uppercase' }}>{st.name}</td>
                          <td style={{ padding: '10px', fontFamily: 'Consolas, monospace', fontWeight: 700 }}>{st.cccd}</td>
                          <td style={{ padding: '10px' }}>{st.dob}</td>
                          <td style={{ padding: '10px' }}><span style={rankBadgeStyle(st.rank)}>Hạng {st.rawRank || st.rank}</span></td>
                          <td style={{ padding: '10px', fontWeight: 600 }}>{st.course}</td>
                          <td style={{ padding: '10px' }}>
                            {stat ? (
                              <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a' }}>
                                {stat.count} lần ({stat.passedCount} đạt)
                              </span>
                            ) : (
                              <span style={{ fontSize: '12.5px', color: '#94a3b8' }}>Chưa thi</span>
                            )}
                          </td>
                          <td style={{ padding: '10px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setResSearch(st.cccd);
                                  setSubTab('results');
                                }}
                                style={{
                                  background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc',
                                  borderRadius: '4px', padding: '5px 9px', fontSize: '12px', fontWeight: 700,
                                  display: 'flex', alignItems: 'center', gap: '4px'
                                }}
                                title="Xem tất cả bài làm của học viên này"
                              >
                                <ClipboardList size={13} />
                                <span>Bài làm</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStudent(st.cccd, st.name)}
                                style={{
                                  background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5',
                                  borderRadius: '4px', padding: '5px 8px', display: 'flex', alignItems: 'center'
                                }}
                                title="Xóa học viên"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {renderPaginationBar(
              safeStudentPage,
              totalStudentPages,
              filteredStudents.length,
              STUDENTS_PER_PAGE,
              setStudentPage,
              studentTableTopRef,
              'học viên'
            )}
          </div>
        </>
      )}

      {/* ================= SUB-TAB 2: EXAM SUBMISSIONS MANAGEMENT ================= */}
      {subTab === 'results' && (
        <div ref={resultTableTopRef} style={{
          background: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          padding: '18px 22px',
          boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
        }}>
          {/* Summary KPI Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '18px' }}>
            <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '12px 16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>TỔNG SỐ BÀI THI</div>
              <div style={{ fontSize: '24px', fontWeight: 900, color: '#0f172a' }}>{results.length}</div>
            </div>
            <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '6px', padding: '12px 16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#15803d' }}>SỐ BÀI ĐẠT</div>
              <div style={{ fontSize: '24px', fontWeight: 900, color: '#15803d' }}>{passedTotal}</div>
            </div>
            <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '6px', padding: '12px 16px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#b91c1c' }}>SỐ BÀI KHÔNG ĐẠT</div>
              <div style={{ fontSize: '24px', fontWeight: 900, color: '#b91c1c' }}>{results.length - passedTotal}</div>
            </div>
          </div>

          {/* Filter Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
              <div style={{ position: 'relative', minWidth: 'min(100%, 220px)', flex: '1 1 240px' }}>
                <Search size={16} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="text"
                  value={resSearch}
                  onChange={(e) => setResSearch(e.target.value)}
                  placeholder="Tìm theo CCCD, họ tên, khóa..."
                  style={{ width: '100%', padding: '8px 12px 8px 34px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px' }}
                />
              </div>

              <select
                value={resMode}
                onChange={(e) => setResMode(e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px', fontWeight: 600 }}
              >
                <option value="ALL">Tất cả chế độ</option>
                <option value="exam">📝 Chỉ bài Thi chính thức</option>
                <option value="practice">📘 Chỉ bài Luyện tập</option>
              </select>

              <select
                value={resStatus}
                onChange={(e) => setResStatus(e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px', fontWeight: 600 }}
              >
                <option value="ALL">Tất cả kết quả</option>
                <option value="PASS">Chỉ bài ĐẠT</option>
                <option value="FAIL">Chỉ bài KHÔNG ĐẠT</option>
              </select>

              <select
                value={resRank}
                onChange={(e) => setResRank(e.target.value)}
                style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13.5px', fontWeight: 600 }}
              >
                <option value="ALL">Tất cả hạng</option>
                <option value="B">Hạng B</option>
                <option value="C1">Hạng C1</option>
                <option value="C">Hạng C</option>
              </select>
            </div>

            {results.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllResults}
                style={{
                  background: '#fef2f2', color: '#b91c1c', border: '1px solid #fca5a5',
                  borderRadius: '6px', padding: '7px 14px', fontSize: '13px', fontWeight: 700,
                  display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <Trash2 size={15} />
                <span>Xóa tất cả bài làm</span>
              </button>
            )}
          </div>

          {filteredResults.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b', fontWeight: 600 }}>
              Chưa có bài làm nào được ghi nhận. Khi học viên nộp bài thi, kết quả sẽ tự động lưu tại đây.
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: '#0f172a', textAlign: 'left' }}>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Thời gian nộp</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Họ và tên</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Số CCCD</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Khóa</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Chế độ</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Hạng</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Điểm</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Kết quả</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Giám sát / Cảnh báo</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1', textAlign: 'center' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedResults.map((r) => (
                    <tr key={r.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '10px', color: '#475569', whiteSpace: 'nowrap' }}>{formatDateTime(r.submittedAt)}</td>
                      <td style={{ padding: '10px', fontWeight: 800, color: '#003366', textTransform: 'uppercase' }}>{r.studentName}</td>
                      <td style={{ padding: '10px', fontFamily: 'Consolas, monospace', fontWeight: 700 }}>{r.cccd || '-'}</td>
                      <td style={{ padding: '10px', fontWeight: 600 }}>{r.course || '-'}</td>
                      <td style={{ padding: '10px' }}>
                        {(r.examMode || 'exam') === 'exam' ? (
                          <span style={{
                            display: 'inline-block', padding: '2px 8px', borderRadius: '10px',
                            background: '#fef2f2', color: '#b91c1c', border: '1px solid #fca5a5',
                            fontWeight: 800, fontSize: '11.5px', whiteSpace: 'nowrap'
                          }}>
                            📝 Thi chính thức
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-block', padding: '2px 8px', borderRadius: '10px',
                            background: '#eff6ff', color: '#1d4ed8', border: '1px solid #93c5fd',
                            fontWeight: 800, fontSize: '11.5px', whiteSpace: 'nowrap'
                          }}>
                            📘 Luyện tập
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px' }}><span style={rankBadgeStyle(r.rank)}>Hạng {r.rank}</span></td>
                      <td style={{ padding: '10px', fontWeight: 900, fontSize: '14px' }}>
                        <span style={{ color: r.passed ? '#15803d' : '#b91c1c' }}>
                          {r.correctCount}/{r.totalQuestions}
                        </span>
                      </td>
                      <td style={{ padding: '10px' }}>
                        {r.passed ? (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            background: '#dcfce7', color: '#15803d', border: '1px solid #86efac',
                            padding: '3px 10px', borderRadius: '12px', fontWeight: 800, fontSize: '12px'
                          }}>
                            <CheckCircle size={13} /> ĐẠT
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5',
                            padding: '3px 10px', borderRadius: '12px', fontWeight: 800, fontSize: '12px'
                          }}>
                            <XCircle size={13} /> {r.failedDueToCritical ? 'SAI ĐIỂM LIỆT' : 'KHÔNG ĐẠT'}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                          {typeof r.faceMatchScore === 'number' && (
                            <span style={{ fontSize: '11px', fontWeight: 800, background: '#dcfce7', color: '#15803d', border: '1px solid #86efac', padding: '1px 7px', borderRadius: '10px' }}>
                              🤖 AI Khớp BC1: {r.faceMatchScore}%
                            </span>
                          )}
                          {r.snapshotsCount > 0 && (
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0369a1', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <Camera size={12} /> {r.snapshotsCount} ảnh ({r.verifyMethod === 'phone_qr' ? 'QR ĐT' : 'Webcam'})
                            </span>
                          )}
                          {r.violationsCount > 0 && (
                            <span style={{ fontSize: '11px', fontWeight: 800, background: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74', padding: '1px 7px', borderRadius: '10px' }}>
                              ⚠ Chuyển tab: {r.violationsCount} lần
                            </span>
                          )}
                          {r.duplicateDeviceCccds?.length > 0 && (
                            <span style={{ fontSize: '11px', fontWeight: 800, background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', padding: '1px 7px', borderRadius: '10px' }} title={`Trùng máy với CCCD: ${r.duplicateDeviceCccds.join(', ')}`}>
                              🚨 Trùng máy ({r.duplicateDeviceCccds.length} CCCD khác)
                            </span>
                          )}
                          {r.suspiciousFast && (
                            <span style={{ fontSize: '11px', fontWeight: 800, background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d', padding: '1px 7px', borderRadius: '10px' }}>
                              ⚡ Làm quá nhanh
                            </span>
                          )}
                          {r.violationsCount === 0 && (!r.duplicateDeviceCccds || r.duplicateDeviceCccds.length === 0) && !r.suspiciousFast && (
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#15803d' }}>✔ Bình thường</span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleViewResultDetail(r.id)}
                            style={{
                              background: '#005090', color: '#ffffff', border: 'none',
                              borderRadius: '4px', padding: '5px 10px', fontSize: '12px', fontWeight: 700,
                              display: 'flex', alignItems: 'center', gap: '4px'
                            }}
                          >
                            <Eye size={13} />
                            <span>Xem bài</span>
                          </button>
                          {(r.examMode || 'exam') === 'exam' && (
                            <button
                              type="button"
                              onClick={() => handleExportPdf(r.id)}
                              style={{
                                background: '#16a34a', color: '#ffffff', border: 'none',
                                borderRadius: '4px', padding: '5px 10px', fontSize: '12px', fontWeight: 700,
                                display: 'flex', alignItems: 'center', gap: '4px'
                              }}
                              title="Xuất Biên bản sát hạch lý thuyết (PDF / In A4)"
                            >
                              <Printer size={13} />
                              <span>Xuất PDF</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteResult(r.id)}
                            style={{
                              background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5',
                              borderRadius: '4px', padding: '5px 8px', display: 'flex', alignItems: 'center'
                            }}
                            title="Xóa bài làm"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {renderPaginationBar(
            safeResultPage,
            totalResultPages,
            filteredResults.length,
            RESULTS_PER_PAGE,
            setResultPage,
            resultTableTopRef,
            'bài làm'
          )}
        </div>
      )}

      {/* ================= SUB-TAB 3: ANTI-CHEAT & EXAM CODE SETTINGS ================= */}
      {subTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '22px 26px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
            maxWidth: '820px'
          }}
        >
          <h3 style={{ fontSize: '17px', fontWeight: 900, color: '#003366', margin: '0 0 6px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={20} color="#005090" />
            <span>CẤU HÌNH CHỐNG GIAN LẬN &amp; MÃ CA THI</span>
          </h3>
          <p style={{ fontSize: '13px', color: '#475569', marginBottom: '20px' }}>
            Tất cả thay đổi sau khi lưu sẽ có hiệu lực ngay lập tức với toàn bộ học viên đăng nhập vào phòng thi.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Setting 1: Camera / QR Verify */}
            <div style={{ padding: '14px 16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 800, color: '#0f172a', fontSize: '14.5px' }}>
                <input
                  type="checkbox"
                  checked={settings.requireCameraVerify}
                  onChange={(e) => setSettings(prev => ({ ...prev, requireCameraVerify: e.target.checked }))}
                  style={{ width: '18px', height: '18px' }}
                />
                <span>Bắt buộc xác thực khuôn mặt (Tự động Webcam / Quét mã QR điện thoại)</span>
              </label>
              <div className="admin-setting-indent" style={{ fontSize: '12.5px', color: '#475569', marginTop: '6px' }}>
                Nếu máy tính có Webcam sẽ chụp tự động đầu giờ và định kỳ trong lúc thi. Nếu máy không có Webcam sẽ tự động hiện mã QR để học viên dùng điện thoại chụp ảnh đối chiếu với ảnh BC1.
              </div>
              {settings.requireCameraVerify && (
                <div className="admin-setting-indent" style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, color: '#003366' }}>Ngưỡng AI so khớp khuôn mặt tối thiểu (%):</span>
                    <input
                      type="number"
                      min="50"
                      max="95"
                      value={settings.minFaceMatchScore || 70}
                      onChange={(e) => setSettings(prev => ({ ...prev, minFaceMatchScore: parseInt(e.target.value) || 70 }))}
                      style={{ width: '80px', padding: '5px 8px', border: '2px solid #005090', borderRadius: '4px', fontWeight: 900, color: '#003366' }}
                    />
                    <span style={{ color: '#64748b' }}>% (Mặc định: <strong>70%</strong> — dưới ngưỡng sẽ chặn không cho vào thi)</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, color: '#334155' }}>Chu kỳ chụp ảnh giám sát Webcam (giây):</span>
                    <input
                      type="number"
                      min="30"
                      max="600"
                      value={settings.captureIntervalSec}
                      onChange={(e) => setSettings(prev => ({ ...prev, captureIntervalSec: parseInt(e.target.value) || 240 }))}
                      style={{ width: '90px', padding: '5px 8px', border: '1px solid #94a3b8', borderRadius: '4px', fontWeight: 700 }}
                    />
                    <span style={{ color: '#64748b' }}>(Mặc định: 240 giây = 4 phút/ảnh)</span>
                  </div>
                </div>
              )}
            </div>

            {/* Setting 2: Anti-cheat Tab Switch & Fullscreen */}
            <div style={{ padding: '14px 16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 800, color: '#0f172a', fontSize: '14.5px' }}>
                <input
                  type="checkbox"
                  checked={settings.antiCheatTabSwitch}
                  onChange={(e) => setSettings(prev => ({ ...prev, antiCheatTabSwitch: e.target.checked }))}
                  style={{ width: '18px', height: '18px', flexShrink: 0 }}
                />
                <span>Chống chuyển Tab, thoát Toàn màn hình &amp; chặn Copy/Chuột phải</span>
              </label>
              <div className="admin-setting-indent" style={{ fontSize: '12.5px', color: '#475569', marginTop: '6px' }}>
                Cảnh báo ngay khi thí sinh chuyển sang tab khác (Google/Zalo) hoặc thoát Fullscreen, lưu nhật ký vi phạm + chụp ảnh bằng chứng gửi về Admin.
              </div>
              {settings.antiCheatTabSwitch && (
                <div className="admin-setting-indent" style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px' }}>
                  <span style={{ fontWeight: 700, color: '#334155' }}>Tự động thu bài sau số lần vi phạm:</span>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={settings.maxViolations}
                    onChange={(e) => setSettings(prev => ({ ...prev, maxViolations: parseInt(e.target.value) || 3 }))}
                    style={{ width: '70px', padding: '5px 8px', border: '1px solid #94a3b8', borderRadius: '4px', fontWeight: 700 }}
                  />
                  <span style={{ color: '#64748b' }}>lần</span>
                </div>
              )}
            </div>

            {/* Setting 3: Exam Room Code */}
            <div style={{ padding: '14px 16px', background: '#fff5f5', border: '1px solid #fca5a5', borderRadius: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 800, color: '#991b1b', fontSize: '14.5px' }}>
                <input
                  type="checkbox"
                  checked={settings.requireExamCode}
                  onChange={(e) => setSettings(prev => ({ ...prev, requireExamCode: e.target.checked }))}
                  style={{ width: '18px', height: '18px', flexShrink: 0 }}
                />
                <span>Yêu cầu nhập Mã ca thi (Chặn học viên tự ý mở thi ngoài giờ)</span>
              </label>
              <div className="admin-setting-indent" style={{ fontSize: '12.5px', color: '#7f1d1d', marginTop: '6px' }}>
                Khi bật, màn hình đăng nhập sẽ hiện thêm ô bắt buộc nhập đúng Mã ca thi do giáo viên/giám thị phát trong ca thi đó.
              </div>
              <div className="admin-setting-indent" style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>Mã ca thi hiện tại:</span>
                <input
                  type="text"
                  value={settings.examCode}
                  onChange={(e) => setSettings(prev => ({ ...prev, examCode: e.target.value.toUpperCase() }))}
                  style={{ width: '150px', padding: '6px 10px', border: '2px solid #dc2626', borderRadius: '4px', fontWeight: 900, fontSize: '15px', color: '#991b1b', textTransform: 'uppercase' }}
                />
                <button
                  type="button"
                  onClick={generateRandomCode}
                  style={{
                    background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '4px',
                    padding: '6px 12px', fontSize: '12.5px', fontWeight: 700, color: '#0f172a',
                    display: 'inline-flex', alignItems: 'center', gap: '5px'
                  }}
                >
                  <RefreshCw size={13} />
                  <span>Tạo mã ngẫu nhiên</span>
                </button>
              </div>
            </div>

            {/* Setting 4: Max Attempts per CCCD */}
            <div style={{ padding: '14px 16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '14.5px' }}>Giới hạn số lượt thi cho mỗi số CCCD</div>
                <div style={{ fontSize: '12.5px', color: '#475569' }}>Nhập <strong>0</strong> để cho phép ôn tập không giới hạn; nhập <strong>1</strong> hoặc <strong>2</strong> cho kỳ thi kết thúc môn.</div>
              </div>
              <input
                type="number"
                min="0"
                max="20"
                value={settings.maxAttempts}
                onChange={(e) => setSettings(prev => ({ ...prev, maxAttempts: parseInt(e.target.value) || 0 }))}
                style={{ width: '90px', padding: '7px 10px', border: '1px solid #94a3b8', borderRadius: '6px', fontWeight: 800, fontSize: '15px', textAlign: 'center' }}
              />
            </div>
          </div>

          {settingsMsg && (
            <div style={{
              marginTop: '16px',
              padding: '10px 14px',
              borderRadius: '6px',
              fontWeight: 700,
              fontSize: '13.5px',
              background: settingsMsg.startsWith('✔') ? '#f0fdf4' : '#fef2f2',
              color: settingsMsg.startsWith('✔') ? '#15803d' : '#b91c1c',
              border: `1px solid ${settingsMsg.startsWith('✔') ? '#86efac' : '#fca5a5'}`
            }}>
              {settingsMsg}
            </div>
          )}

          <div style={{ marginTop: '18px' }}>
            <button
              type="submit"
              disabled={savingSettings}
              style={{
                background: 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '10px 26px',
                fontSize: '14.5px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: savingSettings ? 'wait' : 'pointer',
                boxShadow: '0 2px 6px rgba(0,68,136,0.3)'
              }}
            >
              <Save size={17} />
              <span>{savingSettings ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
