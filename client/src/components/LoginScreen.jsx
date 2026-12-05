import React, { useState, useEffect, useRef } from 'react';
import { User, Upload } from 'lucide-react';
import { JpxImage } from 'jpeg2000';

// Decode portrait base64 from BC1 XML (supports JPEG, PNG, and JPEG 2000 / JP2)
function decodePortraitBase64(rawBase64) {
  const clean = String(rawBase64 || '').replace(/\s+/g, '');
  if (!clean) return null;
  if (clean.startsWith('/9j/')) return `data:image/jpeg;base64,${clean}`;
  if (clean.startsWith('iVBOR')) return `data:image/png;base64,${clean}`;

  // Decode JPEG 2000 (JP2 / J2K) using JpxImage -> Canvas -> standard JPEG Data URL
  try {
    const binaryStr = atob(clean);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    // Shim Node Buffer read methods expected by jpeg2000's core-utils.js in browser
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    bytes.readInt8 = (offset) => view.getInt8(offset);
    bytes.readUInt16BE = (offset) => view.getUint16(offset, false);
    bytes.readUInt32BE = (offset) => view.getUint32(offset, false);

    const jpx = new JpxImage();
    jpx.parse(bytes);

    const width = jpx.width;
    const height = jpx.height;
    const components = jpx.componentsCount;
    if (!width || !height || !jpx.tiles || jpx.tiles.length === 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(width, height);
    const rgba = imgData.data;

    for (const tile of jpx.tiles) {
      const src = tile.items;
      const tWidth = tile.width;
      const tHeight = tile.height;
      const tLeft = tile.left;
      const tTop = tile.top;

      for (let y = 0; y < tHeight; y++) {
        for (let x = 0; x < tWidth; x++) {
          const srcIdx = (y * tWidth + x) * components;
          const dstIdx = ((tTop + y) * width + (tLeft + x)) * 4;
          if (components === 1) {
            const v = src[srcIdx];
            rgba[dstIdx] = v;
            rgba[dstIdx + 1] = v;
            rgba[dstIdx + 2] = v;
            rgba[dstIdx + 3] = 255;
          } else if (components === 3) {
            rgba[dstIdx] = src[srcIdx];
            rgba[dstIdx + 1] = src[srcIdx + 1];
            rgba[dstIdx + 2] = src[srcIdx + 2];
            rgba[dstIdx + 3] = 255;
          } else if (components >= 4) {
            rgba[dstIdx] = src[srcIdx];
            rgba[dstIdx + 1] = src[srcIdx + 1];
            rgba[dstIdx + 2] = src[srcIdx + 2];
            rgba[dstIdx + 3] = src[srcIdx + 3];
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch (err) {
    console.warn('Could not decode JP2 portrait:', err);
    return null;
  }
}

// Normalize rank from BC1 XML (e.g. B, B1, B2 -> B; C1 -> C1; C -> C; A1 -> A1; A -> A)
function normalizeRank(rawRank) {
  const r = String(rawRank || '').trim().toUpperCase();
  if (r === 'C1') return 'C1';
  if (r === 'C') return 'C';
  if (r === 'A1') return 'A1';
  if (r === 'A' || r === 'A2') return 'A';
  if (r.startsWith('B')) return 'B';
  return 'B';
}

// Format YYYYMMDD (e.g. 19781221) -> DD/MM/YYYY (21/12/1978)
function formatDob(rawDob) {
  const clean = String(rawDob || '').trim();
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(6, 8)}/${clean.slice(4, 6)}/${clean.slice(0, 4)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
  }
  return clean || '-';
}

// Extract text of first matching tag inside a parent XML element
function getTagText(parent, tagName) {
  const el = parent.getElementsByTagName(tagName)[0];
  return el ? (el.textContent || '').trim() : '';
}

// Parse BC1 XML string into array of student objects
function parseBC1Xml(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error('File XML không hợp lệ hoặc bị lỗi định dạng.');
  }

  const khoaHocEl = doc.getElementsByTagName('KHOA_HOC')[0];
  const courseName = khoaHocEl ? (getTagText(khoaHocEl, 'TEN_KHOA_HOC') || getTagText(khoaHocEl, 'MA_KHOA_HOC')) : '';
  const courseRank = khoaHocEl ? (getTagText(khoaHocEl, 'HANG_GPLX') || getTagText(khoaHocEl, 'MA_HANG_DAO_TAO')) : '';
  const centerName = khoaHocEl ? getTagText(khoaHocEl, 'TEN_CSDT') : '';

  const nguoiLxNodes = doc.getElementsByTagName('NGUOI_LX');
  const students = [];

  for (let i = 0; i < nguoiLxNodes.length; i++) {
    const node = nguoiLxNodes[i];
    const cccd = getTagText(node, 'SO_CMT');
    if (!cccd) continue;

    const hoSoEl = node.getElementsByTagName('HO_SO')[0];
    const hoVaTen = getTagText(node, 'HO_VA_TEN') || getTagText(node, 'HO_VA_TEN_IN') ||
      `${getTagText(node, 'HO_TEN_DEM')} ${getTagText(node, 'TEN')}`.trim();
    const rawDob = getTagText(node, 'NGAY_SINH');
    const address = getTagText(node, 'NOI_CT') || getTagText(node, 'NOI_TT') || '';
    const sbd = getTagText(node, 'SO_TT') || (hoSoEl ? getTagText(hoSoEl, 'SO_HO_SO') : '') || cccd;

    const rawRank = (hoSoEl && (getTagText(hoSoEl, 'HANG_GPLX') || getTagText(hoSoEl, 'HANG_DAOTAO'))) || courseRank || 'B';
    const rank = normalizeRank(rawRank);

    // Decode portrait base64 (supports JPEG, PNG, and BC1 JPEG 2000 / JP2)
    let photo = null;
    if (hoSoEl) {
      const rawPhoto = getTagText(hoSoEl, 'ANH_CHAN_DUNG');
      if (rawPhoto) {
        photo = decodePortraitBase64(rawPhoto);
      }
    }

    students.push({
      cccd,
      sbd,
      name: hoVaTen,
      dob: formatDob(rawDob),
      address,
      rank,
      rawRank,
      course: courseName || 'TỰ LUYỆN LÝ THUYẾT',
      centerName,
      photo
    });
  }

  return { students, courseName };
}

export default function LoginScreen({ onStartExam, onReviewLastExam, hasPreviousResult }) {
  const [inputVal, setInputVal] = useState('');
  const [checkedInfo, setCheckedInfo] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [importedCount, setImportedCount] = useState(0);
  const fileInputRef = useRef(null);

  // Load current imported student count on mount
  useEffect(() => {
    fetch('/api/students')
      .then(res => res.json())
      .then(data => {
        if (typeof data.total === 'number') {
          setImportedCount(data.total);
        }
      })
      .catch(() => {
        // Fallback to localStorage count
        try {
          const cached = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
          setImportedCount(Object.keys(cached).length);
        } catch {}
      });
  }, []);

  // Handle BC1 XML file import
  const handleFileImport = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setErrorMsg('');
    setImportMsg('Đang đọc file BC1...');

    try {
      let allParsed = [];
      let courses = [];

      for (const file of files) {
        const text = await file.text();
        const { students, courseName } = parseBC1Xml(text);
        allParsed = allParsed.concat(students);
        if (courseName) courses.push(courseName);
      }

      if (allParsed.length === 0) {
        setErrorMsg('Không tìm thấy dữ liệu học viên (NGUOI_LX) trong file BC1!');
        setImportMsg('');
        return;
      }

      // Save to localStorage as backup
      try {
        const existing = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
        allParsed.forEach(st => {
          existing[st.cccd] = st;
        });
        localStorage.setItem('bc1_students_map', JSON.stringify(existing));
      } catch {}

      // Send to backend API
      const res = await fetch('/api/bc1/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ students: allParsed })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Lỗi lưu dữ liệu BC1 lên máy chủ');
      }

      setImportedCount(data.totalCount);
      const courseText = courses.length > 0 ? ` (Khóa: ${[...new Set(courses)].join(', ')})` : '';
      setImportMsg(`Đã import thành công ${data.importedCount} học viên${courseText}. Tổng: ${data.totalCount} học viên.`);
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi khi đọc file BC1!');
      setImportMsg('');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Handle "Kiểm tra thông tin thí sinh" (Bước 2)
  const handleCheckInfo = async () => {
    const query = String(inputVal || '').replace(/\s+/g, '').trim();
    if (!query) {
      setErrorMsg('Vui lòng nhập số CCCD hoặc số báo danh!');
      setCheckedInfo(null);
      return;
    }

    setErrorMsg('');

    // 1. Try looking up by CCCD from backend BC1 database
    try {
      const res = await fetch(`/api/students/cccd/${encodeURIComponent(query)}`);
      if (res.ok) {
        const st = await res.json();
        setCheckedInfo({
          sbd: st.sbd || st.cccd,
          rank: st.rank,
          rankLabel: `Hạng ${st.rawRank || st.rank}`,
          name: st.name,
          dob: st.dob,
          cccd: st.cccd,
          address: st.address || 'Trung tâm GDNN Đào tạo & Sát hạch lái xe Sông Tiền',
          course: st.course || 'TỰ LUYỆN LÝ THUYẾT',
          photo: st.photo || null
        });
        return;
      }
    } catch {}

    // 2. Fallback: check localStorage cache of BC1 students
    try {
      const cached = JSON.parse(localStorage.getItem('bc1_students_map') || '{}');
      if (cached[query]) {
        const st = cached[query];
        setCheckedInfo({
          sbd: st.sbd || st.cccd,
          rank: st.rank,
          rankLabel: `Hạng ${st.rawRank || st.rank}`,
          name: st.name,
          dob: st.dob,
          cccd: st.cccd,
          address: st.address || 'Trung tâm GDNN Đào tạo & Sát hạch lái xe Sông Tiền',
          course: st.course || 'TỰ LUYỆN LÝ THUYẾT',
          photo: st.photo || null
        });
        return;
      }
    } catch {}

    // 3. If input looks like a CCCD (>= 9 digits) and not found in BC1
    if (query.length >= 9) {
      setErrorMsg(`Không tìm thấy học viên có số CCCD "${query}" trong danh sách BC1 đã import!`);
      setCheckedInfo(null);
      return;
    }

    // 4. Backward compatibility: SBD 1 - 200
    const sbdNum = parseInt(query, 10);
    if (isNaN(sbdNum) || sbdNum <= 0) {
      setErrorMsg('Vui lòng nhập số CCCD hợp lệ hoặc SBD (1 - 200)!');
      setCheckedInfo(null);
      return;
    }

    let rank = 'B';
    let rankLabel = 'Hạng B';
    if (sbdNum >= 101 && sbdNum <= 150) {
      rank = 'C1';
      rankLabel = 'Hạng C1';
    } else if (sbdNum >= 151 && sbdNum <= 200) {
      rank = 'C';
      rankLabel = 'Hạng C';
    }

    setCheckedInfo({
      sbd: sbdNum,
      rank,
      rankLabel,
      name: `THÍ SINH SỐ ${sbdNum}`,
      dob: `15/08/${1990 + (sbdNum % 12)}`,
      cccd: `079200${sbdNum.toString().padStart(6, '0')}`,
      address: 'Trung tâm GDNN Đào tạo & Sát hạch lái xe Sông Tiền',
      course: 'TỰ LUYỆN LÝ THUYẾT',
      photo: null
    });
  };

  // Bước 3: Vào thi (chỉ cho phép khi đã nhấn kiểm tra thông tin thí sinh)
  const handleEnterExam = () => {
    if (!checkedInfo) {
      setErrorMsg('Vui lòng nhấn "Kiểm tra thông tin thí sinh" trước khi vào thi!');
      return;
    }

    onStartExam(checkedInfo.sbd, checkedInfo.rank, checkedInfo);
  };

  return (
    <div style={{
      minHeight: '88vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
      background: '#9ec4e4', /* Authentic Windows desktop backdrop */
      fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif"
    }}>
      {/* Hidden file input for BC1 XML */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xml,.XML,.bc1,.txt"
        multiple
        onChange={handleFileImport}
        style={{ display: 'none' }}
      />

      {/* Windows Dialog Window */}
      <div style={{
        maxWidth: '700px',
        width: '100%',
        background: '#ffffff',
        border: '1px solid #5a7b9c',
        borderRadius: '6px',
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.35)',
        overflow: 'hidden'
      }}>
        {/* Windows Titlebar */}
        <div style={{
          height: '32px',
          background: 'linear-gradient(180deg, #ffffff 0%, #e6eff7 100%)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '0 10px',
          borderBottom: '1px solid #c2d5e6',
          fontSize: '13px',
          fontWeight: 700,
          color: '#1a3b5c',
          userSelect: 'none'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <img src="/logo-songtien.png" alt="Logo Sông Tiền" style={{ width: '20px', height: '20px', objectFit: 'contain' }} />
            <span>PHẦN MỀM TỰ LUYỆN SÁT HẠCH LÝ THUYẾT</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                background: '#005090',
                color: '#ffffff',
                border: 'none',
                borderRadius: '3px',
                padding: '3px 9px',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
              title="Nhập danh sách học viên từ file BC1 (.xml)"
            >
              <Upload size={12} />
              <span>Import BC1 ({importedCount})</span>
            </button>
            <div
              onClick={() => {
                setInputVal('');
                setCheckedInfo(null);
              }}
              style={{
                width: '24px',
                height: '22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                fontSize: '13px',
                color: '#555',
                borderRadius: '2px'
              }}
              title="Đóng"
            >
              ✕
            </div>
          </div>
        </div>

        {/* High-Tech Banner Graphic */}
        <div style={{
          background: 'linear-gradient(90deg, #021a38 0%, #06396e 35%, #086144 80%, #03482a 100%)',
          padding: '14px 20px',
          position: 'relative',
          overflow: 'hidden',
          borderBottom: '3px solid #ff6666'
        }}>
          {/* Angular tab design on banner */}
          <div style={{
            position: 'absolute',
            top: 0,
            left: '20px',
            width: '140px',
            height: '10px',
            background: '#042852',
            clipPath: 'polygon(0 0, 100% 0, 85% 100%, 0 100%)'
          }} />

          <h1 style={{
            fontSize: '21px',
            fontWeight: 900,
            color: '#ffffff',
            textAlign: 'center',
            letterSpacing: '0.6px',
            textShadow: '0 2px 4px rgba(0,0,0,0.6)',
            margin: '4px 0 0 0',
            textTransform: 'uppercase'
          }}>
            TỰ LUYỆN SÁT HẠCH LÝ THUYẾT 600 CÂU
          </h1>
        </div>

        {/* Form Body - Light Cream / Ivory Container */}
        <div style={{
          background: '#fcfbee',
          padding: '22px 28px 18px 28px',
          fontSize: '14px',
          color: '#000080'
        }}>
          {/* Grid Layout: Controls + Nút Kiểm Tra */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '115px 1fr 180px',
            gap: '12px 14px',
            alignItems: 'center'
          }}>
            {/* Row 1: Đơn vị (Spans columns 2 & 3 - no wrapping) */}
            <label style={{ fontWeight: 800, color: '#000080' }}>
              Đơn vị:
            </label>
            <div style={{
              gridColumn: '2 / 4',
              background: '#ffffff',
              border: '1px solid #7f9db9',
              borderRadius: '2px',
              padding: '6px 12px',
              fontSize: '12.5px',
              fontWeight: 800,
              color: '#000000',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.06)'
            }}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                TRUNG TÂM GDNN ĐÀO TẠO VÀ SÁT HẠCH LÁI XE SÔNG TIỀN
              </span>
              <span style={{ fontSize: '10px', color: '#555', marginLeft: '8px', flexShrink: 0 }}>▼</span>
            </div>

            {/* Row 2: Khóa */}
            <label style={{ fontWeight: 800, color: '#000080' }}>
              Khóa:
            </label>
            <div style={{
              background: '#ffffff',
              border: '1px solid #7f9db9',
              borderRadius: '2px',
              padding: '6px 12px',
              fontSize: '13px',
              fontWeight: 700,
              color: '#000000',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.06)'
            }}>
              <span>{checkedInfo ? checkedInfo.course : 'TỰ LUYỆN LÝ THUYẾT'}</span>
              <span style={{ fontSize: '10px', color: '#555' }}>▼</span>
            </div>

            {/* Nút "Kiểm tra thông tin thí sinh" spanning Row 2 and Row 3 on the right */}
            <button
              type="button"
              onClick={handleCheckInfo}
              style={{
                gridColumn: '3 / 4',
                gridRow: '2 / 4',
                height: '100%',
                minHeight: '74px',
                padding: '8px 12px',
                background: 'linear-gradient(180deg, #fff3e6 0%, #fbd5b5 100%)',
                border: '1px solid #d99b66',
                borderRadius: '3px',
                color: '#000080',
                fontWeight: 800,
                fontSize: '13.5px',
                lineHeight: 1.35,
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8), 0 2px 4px rgba(0,0,0,0.12)',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'linear-gradient(180deg, #ffe8d2 0%, #f7c399 100%)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'linear-gradient(180deg, #fff3e6 0%, #fbd5b5 100%)';
              }}
            >
              <span>Kiểm tra</span>
              <span>thông tin thí sinh</span>
            </button>

            {/* Row 3: Số CCCD / SBD */}
            <label style={{ fontWeight: 800, color: '#000080' }}>
              Số CCCD / SBD:
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <input
                type="text"
                value={inputVal}
                onChange={(e) => {
                  setInputVal(e.target.value);
                  setCheckedInfo(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCheckInfo();
                  }
                }}
                placeholder="Nhập số CCCD hoặc SBD..."
                style={{
                  width: '100%',
                  padding: '6px 12px',
                  fontSize: '15px',
                  fontWeight: 900,
                  color: '#004080',
                  border: '2px solid #005090',
                  borderRadius: '2px',
                  background: '#ffffff',
                  outline: 'none',
                  boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.1)'
                }}
                autoFocus
              />
            </div>
          </div>

          {/* Import Success Message */}
          {importMsg && (
            <div style={{
              margin: '10px 0 0 129px',
              color: '#15803d',
              fontSize: '12px',
              fontWeight: 700
            }}>
              ✔ {importMsg}
            </div>
          )}

          {/* Error Message Notice */}
          {errorMsg && (
            <div style={{
              margin: '10px 0 0 129px',
              color: '#d32f2f',
              fontSize: '12px',
              fontWeight: 700
            }}>
              ⚠ {errorMsg}
            </div>
          )}

          {/* Clean Separator Line */}
          <div style={{
            borderTop: '1px dashed #cfcdc1',
            margin: '16px 0 18px 0'
          }} />

          {/* Candidate Details (Loại GPLX, Họ tên, Ngày sinh, Số CMT, Địa chỉ) */}
          <div style={{
            display: 'flex',
            gap: '26px',
            alignItems: 'center'
          }}>
            {/* 3x4 Portrait silhouette or imported photo */}
            <div style={{
              width: '108px',
              height: '140px',
              background: '#f8f8f8',
              border: '1px solid #b5b5b5',
              padding: '4px',
              boxShadow: '2px 3px 8px rgba(0,0,0,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <div style={{
                width: '100%',
                height: '100%',
                background: '#e9ecef',
                border: '1px solid #d0d0d0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden'
              }}>
                {checkedInfo?.photo ? (
                  <img
                    src={checkedInfo.photo}
                    alt={checkedInfo.name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <User size={62} color="#88929b" />
                )}
              </div>
            </div>

            {/* Information fields */}
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
              fontSize: '14px',
              color: '#000080',
              fontWeight: 600
            }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '105px', fontWeight: 800, color: '#000080' }}>Loại GPLX:</span>
                <strong style={{
                  color: checkedInfo ? '#cc0000' : '#000080',
                  fontSize: '15px',
                  fontWeight: 800
                }}>
                  {checkedInfo ? checkedInfo.rankLabel : '-'}
                </strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '105px', fontWeight: 800, color: '#000080' }}>Họ tên:</span>
                <strong style={{
                  color: checkedInfo ? '#003366' : '#000080',
                  textTransform: 'uppercase',
                  fontSize: '15px',
                  fontWeight: 800
                }}>
                  {checkedInfo ? checkedInfo.name : '-'}
                </strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '105px', fontWeight: 800, color: '#000080' }}>Ngày sinh:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.dob : '-'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '105px', fontWeight: 800, color: '#000080' }}>Số CMT/CCCD:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.cccd : '-'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '105px', fontWeight: 800, color: '#000080' }}>Địa chỉ:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.address : '-'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Action Buttons Bar (BƯỚC 3) */}
        <div style={{
          background: '#f0f0e0',
          padding: '14px 20px',
          borderTop: '1px solid #d4d4c4',
          display: 'flex',
          justifyContent: 'center',
          gap: '14px'
        }}>
          {/* Nút 1: Vào tập luyện (VÀO THI) - Khóa khi chưa kiểm tra thông tin */}
          <button
            type="button"
            onClick={handleEnterExam}
            disabled={!checkedInfo}
            style={{
              padding: '9px 28px',
              background: checkedInfo
                ? 'linear-gradient(180deg, #fff3e6 0%, #fbd5b5 100%)'
                : 'linear-gradient(180deg, #e4e4e4 0%, #d0d0d0 100%)',
              border: checkedInfo ? '1px solid #d99b66' : '1px solid #ababab',
              borderRadius: '3px',
              color: checkedInfo ? '#662200' : '#888888',
              fontWeight: 800,
              fontSize: '14px',
              cursor: checkedInfo ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: checkedInfo ? 'inset 0 1px 0 rgba(255,255,255,0.8), 0 2px 4px rgba(0,0,0,0.12)' : 'none',
              opacity: checkedInfo ? 1 : 0.6,
              transition: 'all 0.2s ease'
            }}
            title={checkedInfo ? 'Nhấn để vào làm bài thi' : 'Vui lòng nhấn "Kiểm tra thông tin thí sinh" trước khi vào thi'}
          >
            <span style={{
              width: '12px',
              height: '12px',
              background: checkedInfo ? '#ffffff' : '#ccc',
              border: '1px solid #999',
              display: 'inline-block'
            }} />
            <span>Vào tập luyện</span>
          </button>

          {/* Nút 2: Xem lại bài thi (nếu có bài thi trước) */}
          <button
            type="button"
            onClick={onReviewLastExam}
            disabled={!hasPreviousResult}
            style={{
              padding: '9px 22px',
              background: 'linear-gradient(180deg, #ffffff 0%, #ececec 100%)',
              border: '1px solid #b0b0b0',
              borderRadius: '3px',
              color: hasPreviousResult ? '#000080' : '#888',
              fontWeight: 700,
              fontSize: '14px',
              cursor: hasPreviousResult ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              opacity: hasPreviousResult ? 1 : 0.6,
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)'
            }}
          >
            <span style={{ color: '#16a34a', fontWeight: 900 }}>✔</span>
            <span>Xem lại bài thi</span>
          </button>

          {/* Nút 3: Hủy bỏ */}
          <button
            type="button"
            onClick={() => {
              setInputVal('');
              setCheckedInfo(null);
              setErrorMsg('');
            }}
            style={{
              padding: '9px 22px',
              background: 'linear-gradient(180deg, #ffffff 0%, #ececec 100%)',
              border: '1px solid #b0b0b0',
              borderRadius: '3px',
              color: '#000080',
              fontWeight: 700,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)'
            }}
          >
            <span style={{
              width: '16px',
              height: '16px',
              background: '#cc0000',
              borderRadius: '3px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontSize: '10px'
            }}>
              ⏻
            </span>
            <span>Hủy bỏ</span>
          </button>
        </div>
      </div>
    </div>
  );
}
