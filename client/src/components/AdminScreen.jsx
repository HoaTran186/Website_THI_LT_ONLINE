import React, { useState, useEffect, useRef } from 'react';
import {
  Upload, Users, Trash2, Search, CheckCircle, AlertCircle,
  FileText, User, ClipboardList, Eye, LogOut, ShieldCheck, XCircle, Printer
} from 'lucide-react';
import { parseBC1Xml } from '../utils/bc1Parser';
import { exportExamReportPdf } from '../utils/exportExamPdf';
import ExamReview from './ExamReview';

export default function AdminScreen({ adminToken, onAdminLogout, onOpenImageModal }) {
  const [subTab, setSubTab] = useState('students'); // 'students' | 'results'
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [results, setResults] = useState([]);

  // Filters for students
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('ALL');
  const [selectedRank, setSelectedRank] = useState('ALL');

  // Filters for results
  const [resSearch, setResSearch] = useState('');
  const [resStatus, setResStatus] = useState('ALL'); // 'ALL' | 'PASS' | 'FAIL'
  const [resRank, setResRank] = useState('ALL');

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
      const [stRes, histRes] = await Promise.all([
        fetch('/api/students', { headers: authHeaders }),
        fetch('/api/admin/results', { headers: authHeaders })
      ]);

      if (stRes.status === 401 || histRes.status === 401) {
        onAdminLogout();
        return;
      }

      const stData = await stRes.json();
      const histData = await histRes.json();
      setStudents(stData.students || []);
      setCourses(stData.courses || []);
      setResults(histData.results || []);
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Lỗi tải dữ liệu từ máy chủ!' });
    }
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
      let failedFiles = [];

      for (const file of files) {
        try {
          const text = await file.text();
          const { students: stList, courseName } = parseBC1Xml(text);
          if (stList.length > 0) {
            allParsed = allParsed.concat(stList);
            if (courseName) parsedCourses.push(courseName);
          } else {
            failedFiles.push(`${file.name} (không có học viên)`);
          }
        } catch {
          failedFiles.push(`${file.name} (lỗi định dạng XML)`);
        }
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
      const warnText = failedFiles.length > 0 ? ` (Bỏ qua: ${failedFiles.join(', ')})` : '';
      setStatusMsg({
        type: 'success',
        text: `Import thành công ${data.importedCount} học viên từ ${files.length} file BC1${courseText}! Tổng hệ thống: ${data.totalCount} học viên.${warnText}`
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
          padding: '8px 20px',
          fontSize: '13px',
          fontWeight: 700,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <span>
            📋 ĐANG XEM BÀI LÀM CỦA: {reviewRecord.studentName} — CCCD: {reviewRecord.cccd || '-'} — Nộp lúc: {formatDateTime(reviewRecord.submittedAt)}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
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
    return matchSearch && matchStatus && matchRank;
  });

  const passedTotal = results.filter(r => r.passed).length;

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '20px', width: '100%' }}>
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
            <div style={{ fontSize: '12.5px', opacity: 0.85, marginTop: '2px' }}>
              Quản lý import file BC1, danh sách học viên & theo dõi bài làm thi sát hạch
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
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

          {/* Student Table */}
          <div style={{
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '16px 20px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
                <div style={{ position: 'relative', minWidth: '240px', flex: '0 1 280px' }}>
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
                  Hiển thị: {filteredStudents.length} / {students.length}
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
              <div style={{ overflowX: 'auto' }}>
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
                    {filteredStudents.map((st, idx) => {
                      const stat = attemptsByCccd[st.cccd];
                      return (
                        <tr key={st.cccd} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '10px', fontWeight: 700, color: '#475569' }}>{idx + 1}</td>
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
          </div>
        </>
      )}

      {/* ================= SUB-TAB 2: EXAM SUBMISSIONS MANAGEMENT ================= */}
      {subTab === 'results' && (
        <div style={{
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
              <div style={{ position: 'relative', minWidth: '250px', flex: '0 1 300px' }}>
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
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: '#0f172a', textAlign: 'left' }}>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Thời gian nộp</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Họ và tên</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Số CCCD</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Khóa</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Hạng</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Điểm</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1' }}>Kết quả</th>
                    <th style={{ padding: '10px', borderBottom: '2px solid #cbd5e1', textAlign: 'center' }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResults.map((r) => (
                    <tr key={r.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '10px', color: '#475569', whiteSpace: 'nowrap' }}>{formatDateTime(r.submittedAt)}</td>
                      <td style={{ padding: '10px', fontWeight: 800, color: '#003366', textTransform: 'uppercase' }}>{r.studentName}</td>
                      <td style={{ padding: '10px', fontFamily: 'Consolas, monospace', fontWeight: 700 }}>{r.cccd || '-'}</td>
                      <td style={{ padding: '10px', fontWeight: 600 }}>{r.course || '-'}</td>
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
        </div>
      )}
    </div>
  );
}
