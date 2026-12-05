import React, { useState, useEffect, useRef } from 'react';
import { Upload, Users, Trash2, Search, CheckCircle, AlertCircle, FileText, User } from 'lucide-react';
import { parseBC1Xml } from '../utils/bc1Parser';

export default function BC1ManagerScreen({ onSelectStudentToExam }) {
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('ALL');
  const [selectedRank, setSelectedRank] = useState('ALL');
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null); // { type: 'success' | 'error', text }
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  const loadStudents = async () => {
    try {
      const res = await fetch('/api/students');
      const data = await res.json();
      setStudents(data.students || []);
      setCourses(data.courses || []);
    } catch (err) {
      // Fallback to localStorage
      try {
        const cached = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
        const list = Object.values(cached);
        setStudents(list);
        setCourses([...new Set(list.map(s => s.course).filter(Boolean))]);
      } catch {}
    }
  };

  useEffect(() => {
    loadStudents();
  }, []);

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
        } catch (e) {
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

      // Save to localStorage backup
      try {
        const existing = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
        allParsed.forEach(st => {
          existing[st.cccd] = st;
        });
        localStorage.setItem('bc1_students_map', JSON.stringify(existing));
      } catch {}

      // Upload to server
      const res = await fetch('/api/bc1/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ students: allParsed })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu dữ liệu lên máy chủ');

      await loadStudents();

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

  const handleDeleteOne = async (cccd, name) => {
    if (!window.confirm(`Xóa học viên "${name}" (CCCD: ${cccd}) khỏi danh sách?`)) return;
    try {
      await fetch(`/api/students/${encodeURIComponent(cccd)}`, { method: 'DELETE' });
      try {
        const cached = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
        delete cached[cccd];
        localStorage.setItem('bc1_students_map', JSON.stringify(cached));
      } catch {}
      await loadStudents();
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Lỗi khi xóa học viên!' });
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm(`Bạn có chắc muốn xóa TẤT CẢ ${students.length} học viên đã import?`)) return;
    try {
      await fetch('/api/students', { method: 'DELETE' });
      try {
        localStorage.removeItem('bc1_students_map');
      } catch {}
      await loadStudents();
      setStatusMsg({ type: 'success', text: 'Đã xóa toàn bộ danh sách học viên BC1.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Lỗi khi xóa danh sách!' });
    }
  };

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

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '20px', width: '100%' }}>
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xml,.XML,.bc1,.txt"
        multiple
        onChange={(e) => processFiles(e.target.files)}
        style={{ display: 'none' }}
      />

      {/* Page Header + Upload Dropzone */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        padding: '20px 24px',
        marginBottom: '20px',
        boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h2 style={{ fontSize: '20px', fontWeight: 900, color: '#003366', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              <Users size={22} color="#005090" />
              <span>QUẢN LÝ & IMPORT DANH SÁCH HỌC VIÊN (FILE BC1)</span>
            </h2>
            <p style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>
              Import một hoặc nhiều file BC1 (<code>.xml</code>) để học viên tự động đăng nhập bằng <strong>Số CCCD</strong>, hiển thị đúng <strong>Ảnh chân dung 3x4</strong>, <strong>Họ tên</strong> và <strong>Hạng GPLX</strong>.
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
              gap: '8px',
              boxShadow: '0 2px 6px rgba(0, 68, 136, 0.3)'
            }}
          >
            <Upload size={17} />
            <span>{importing ? 'Đang giải mã & Import...' : 'Chọn File BC1 (.xml)'}</span>
          </button>
        </div>

        {/* Drag & Drop Area */}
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
            padding: '24px 16px',
            textAlign: 'center',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          <FileText size={36} color={isDragging ? '#0066cc' : '#64748b'} style={{ marginBottom: '8px' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
            {importing
              ? 'Đang đọc file BC1 và giải mã ảnh chân dung JPEG 2000...'
              : 'Kéo thả các file BC1 (.xml) vào đây hoặc bấm để chọn nhiều file cùng lúc'}
          </div>
          <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '4px' }}>
            Hỗ trợ tự động đọc thông tin Khóa học, Số CCCD, Họ tên, Ngày sinh, Địa chỉ, Hạng GPLX và Ảnh chân dung 3x4
          </div>
        </div>

        {/* Status Notification */}
        {statusMsg && (
          <div style={{
            marginTop: '14px',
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

      {/* Filter Bar & Student Table */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        padding: '16px 20px',
        boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
            {/* Search input */}
            <div style={{ position: 'relative', minWidth: '250px', flex: '0 1 300px' }}>
              <Search size={16} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo CCCD, họ tên, khóa..."
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 34px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  fontSize: '13.5px',
                  outline: 'none'
                }}
              />
            </div>

            {/* Course filter */}
            <select
              value={selectedCourse}
              onChange={(e) => setSelectedCourse(e.target.value)}
              style={{
                padding: '8px 12px',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '13.5px',
                fontWeight: 600,
                background: '#fff'
              }}
            >
              <option value="ALL">Tất cả khóa học ({courses.length})</option>
              {courses.map(c => (
                <option key={c} value={c}>Khóa: {c}</option>
              ))}
            </select>

            {/* Rank filter */}
            <select
              value={selectedRank}
              onChange={(e) => setSelectedRank(e.target.value)}
              style={{
                padding: '8px 12px',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '13.5px',
                fontWeight: 600,
                background: '#fff'
              }}
            >
              <option value="ALL">Tất cả hạng</option>
              <option value="B">Hạng B</option>
              <option value="C1">Hạng C1</option>
              <option value="C">Hạng C</option>
              <option value="A1">Hạng A1</option>
              <option value="A">Hạng A</option>
            </select>

            <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>
              Hiển thị: {filteredStudents.length} / {students.length} học viên
            </span>
          </div>

          {students.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              style={{
                background: '#fef2f2',
                color: '#b91c1c',
                border: '1px solid #fca5a5',
                borderRadius: '6px',
                padding: '7px 14px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Trash2 size={15} />
              <span>Xóa tất cả</span>
            </button>
          )}
        </div>

        {/* Table */}
        {filteredStudents.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#64748b' }}>
            <Users size={40} color="#cbd5e1" style={{ marginBottom: '8px' }} />
            <div style={{ fontSize: '15px', fontWeight: 600 }}>
              {students.length === 0
                ? 'Chưa có học viên nào được import. Hãy bấm nút "Chọn File BC1 (.xml)" ở trên để nạp danh sách!'
                : 'Không tìm thấy học viên nào khớp với bộ lọc.'}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', color: '#0f172a', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1', width: '50px' }}>STT</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1', width: '70px' }}>Ảnh 3x4</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Họ và tên</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Số CCCD</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Ngày sinh</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Hạng</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Khóa học</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1' }}>Địa chỉ</th>
                  <th style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1', textAlign: 'center', width: '150px' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((st, idx) => (
                  <tr key={st.cccd} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: '#475569' }}>{idx + 1}</td>
                    <td style={{ padding: '8px 12px' }}>
                      <div style={{
                        width: '42px',
                        height: '54px',
                        background: '#e2e8f0',
                        border: '1px solid #94a3b8',
                        borderRadius: '3px',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                        {st.photo ? (
                          <img src={st.photo} alt={st.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <User size={22} color="#94a3b8" />
                        )}
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 800, color: '#003366', textTransform: 'uppercase' }}>
                      {st.name}
                    </td>
                    <td style={{ padding: '10px 12px', fontFamily: 'Consolas, monospace', fontWeight: 700, color: '#0f172a' }}>
                      {st.cccd}
                    </td>
                    <td style={{ padding: '10px 12px', color: '#334155' }}>{st.dob}</td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={rankBadgeStyle(st.rank)}>Hạng {st.rawRank || st.rank}</span>
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 600, color: '#334155' }}>{st.course}</td>
                    <td style={{ padding: '10px 12px', color: '#475569', maxWidth: '220px' }}>{st.address || '-'}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button
                          type="button"
                          onClick={() => onSelectStudentToExam && onSelectStudentToExam(st)}
                          style={{
                            background: '#005090',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '4px',
                            padding: '5px 10px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                          title="Vào thi ngay với học viên này"
                        >
                          Vào thi
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(st.cccd, st.name)}
                          style={{
                            background: '#fee2e2',
                            color: '#b91c1c',
                            border: '1px solid #fca5a5',
                            borderRadius: '4px',
                            padding: '5px 8px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center'
                          }}
                          title="Xóa học viên"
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
    </div>
  );
}
