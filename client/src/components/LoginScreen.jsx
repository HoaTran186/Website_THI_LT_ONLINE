import React, { useState, useEffect } from 'react';
import { User, KeyRound } from 'lucide-react';
import CameraVerifyModal from './CameraVerifyModal';

export default function LoginScreen({ onStartExam, onReviewLastExam, hasPreviousResult }) {
  const [cccdInput, setCccdInput] = useState('');
  const [examCodeInput, setExamCodeInput] = useState('');
  const [checkedInfo, setCheckedInfo] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);
  const [publicSettings, setPublicSettings] = useState({
    requireExamCode: false,
    requireCameraVerify: true,
    minFaceMatchScore: 70,
    antiCheatTabSwitch: true,
    maxViolations: 3,
    maxAttempts: 0,
    captureIntervalSec: 240
  });
  const [showCameraModal, setShowCameraModal] = useState(false);

  useEffect(() => {
    fetch('/api/exam/settings/public')
      .then(res => res.json())
      .then(data => {
        if (data && typeof data === 'object') {
          setPublicSettings(prev => ({ ...prev, ...data }));
        }
      })
      .catch(() => {});
  }, []);

  // Handle "Kiểm tra thông tin thí sinh" (Chỉ cho phép học viên có trong danh sách BC1)
  const handleCheckInfo = async () => {
    const query = String(cccdInput || '').replace(/\s+/g, '').trim();
    if (!query) {
      setErrorMsg('Vui lòng nhập số CCCD / CMT của học viên!');
      setCheckedInfo(null);
      return;
    }

    setErrorMsg('');
    setChecking(true);

    try {
      const res = await fetch(`/api/students/cccd/${encodeURIComponent(query)}`);
      if (res.ok) {
        const st = await res.json();
        const eff = st.effectiveSettings || {
          courseMode: st.courseMode || 'practice',
          requireExamCode: false,
          requireCameraVerify: false,
          minFaceMatchScore: publicSettings.minFaceMatchScore || 70,
          antiCheatTabSwitch: false,
          maxViolations: publicSettings.maxViolations || 3,
          maxAttempts: 0,
          captureIntervalSec: publicSettings.captureIntervalSec || 240
        };
        setCheckedInfo({
          sbd: st.sbd || st.cccd,
          rank: st.rank,
          rankLabel: `Hạng ${st.rawRank || st.rank}`,
          name: st.name,
          dob: st.dob,
          cccd: st.cccd,
          address: st.address || 'Trung tâm GDNN Đào tạo & Sát hạch lái xe Sông Tiền',
          course: st.course || 'TỰ LUYỆN LÝ THUYẾT',
          courseMode: st.courseMode || 'practice',
          effectiveSettings: eff,
          photo: st.photo || null
        });
        return;
      }

      setCheckedInfo(null);
      setErrorMsg(`Không tìm thấy học viên có số CCCD "${query}" trong danh sách BC1 của trung tâm!`);
    } catch (err) {
      setCheckedInfo(null);
      setErrorMsg('Không thể kết nối máy chủ để kiểm tra thông tin thí sinh!');
    } finally {
      setChecking(false);
    }
  };

  // Bước 3: Vào thi (kiểm tra mã ca thi / lượt thi -> xác thực Camera/QR nếu bật -> vào thi)
  const handleEnterExam = async () => {
    if (!checkedInfo) {
      setErrorMsg('Vui lòng nhấn "Kiểm tra thông tin thí sinh" trước khi vào thi!');
      return;
    }

    setErrorMsg('');

    const effSettings = checkedInfo.effectiveSettings || publicSettings;

    // Validate exam code & attempt limits on server (only enforced when course is in 'exam' mode)
    try {
      const res = await fetch('/api/exam/validate-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cccd: checkedInfo.cccd,
          examCode: examCodeInput.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không đủ điều kiện vào thi!');
        return;
      }
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ khi kiểm tra điều kiện vào thi!');
      return;
    }

    // Only require Face Verification (Webcam / Phone QR + AI >= 70%) when this course is in OFFICIAL EXAM mode
    if (effSettings.requireCameraVerify) {
      setShowCameraModal(true);
      return;
    }

    onStartExam(checkedInfo.sbd, checkedInfo.rank, checkedInfo, {
      examCode: examCodeInput.trim(),
      verifyPhoto: null,
      verifyMethod: 'none',
      verifyToken: '',
      antiCheatSettings: effSettings
    });
  };

  const handleCameraVerified = ({ photo, verifyMethod, verifyToken, faceMatchScore }) => {
    setShowCameraModal(false);
    const effSettings = checkedInfo?.effectiveSettings || publicSettings;
    onStartExam(checkedInfo.sbd, checkedInfo.rank, checkedInfo, {
      examCode: examCodeInput.trim(),
      verifyPhoto: photo,
      verifyMethod,
      verifyToken,
      faceMatchScore,
      antiCheatSettings: effSettings
    });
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
          <div
            onClick={() => {
              setCccdInput('');
              setCheckedInfo(null);
              setErrorMsg('');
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
            title="Xóa trắng"
          >
            ✕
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
            {/* Row 1: Đơn vị */}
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

            {/* Nút "Kiểm tra thông tin thí sinh" */}
            <button
              type="button"
              onClick={handleCheckInfo}
              disabled={checking}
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
                cursor: checking ? 'wait' : 'pointer',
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
              <span>{checking ? 'Đang kiểm tra...' : 'Kiểm tra'}</span>
              {!checking && <span>thông tin thí sinh</span>}
            </button>

            {/* Row 3: Số CCCD */}
            <label style={{ fontWeight: 800, color: '#000080' }}>
              Số CCCD:
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <input
                type="text"
                value={cccdInput}
                onChange={(e) => {
                  setCccdInput(e.target.value);
                  setCheckedInfo(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCheckInfo();
                  }
                }}
                placeholder="Nhập số CCCD..."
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

            {/* Optional Row 4: Mã ca thi (only shown when this student's course is in OFFICIAL EXAM mode AND Admin enabled requireExamCode) */}
            {checkedInfo?.effectiveSettings?.requireExamCode && (
              <>
                <label style={{ fontWeight: 800, color: '#991b1b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <KeyRound size={14} />
                  <span>Mã ca thi:</span>
                </label>
                <div style={{ gridColumn: '2 / 4', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <input
                    type="text"
                    value={examCodeInput}
                    onChange={(e) => {
                      setExamCodeInput(e.target.value.toUpperCase());
                      setErrorMsg('');
                    }}
                    placeholder="Nhập mã ca thi do giám thị cung cấp..."
                    style={{
                      width: '260px',
                      padding: '6px 12px',
                      fontSize: '14px',
                      fontWeight: 800,
                      color: '#991b1b',
                      border: '2px solid #dc2626',
                      borderRadius: '2px',
                      background: '#fff5f5',
                      outline: 'none',
                      textTransform: 'uppercase'
                    }}
                  />
                  <span style={{ fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>
                    (Bắt buộc)
                  </span>
                </div>
              </>
            )}
          </div>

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

          {/* Candidate Details */}
          <div style={{
            display: 'flex',
            gap: '26px',
            alignItems: 'center'
          }}>
            {/* 3x4 Portrait frame */}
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
                <span style={{ width: '110px', fontWeight: 800, color: '#000080' }}>Loại GPLX:</span>
                <strong style={{
                  color: checkedInfo ? '#cc0000' : '#000080',
                  fontSize: '15px',
                  fontWeight: 800
                }}>
                  {checkedInfo ? checkedInfo.rankLabel : '-'}
                </strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '110px', fontWeight: 800, color: '#000080' }}>Họ tên:</span>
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
                <span style={{ width: '110px', fontWeight: 800, color: '#000080' }}>Ngày sinh:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.dob : '-'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '110px', fontWeight: 800, color: '#000080' }}>Số CMT/CCCD:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.cccd : '-'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: '110px', fontWeight: 800, color: '#000080' }}>Địa chỉ:</span>
                <span style={{ color: '#000000', fontWeight: 600 }}>
                  {checkedInfo ? checkedInfo.address : '-'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Action Buttons Bar */}
        <div style={{
          background: '#f0f0e0',
          padding: '14px 20px',
          borderTop: '1px solid #d4d4c4',
          display: 'flex',
          justifyContent: 'center',
          gap: '14px'
        }}>
          {/* Nút 1: Vào tập luyện - Khóa khi chưa kiểm tra thông tin */}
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
            <span>{checkedInfo?.courseMode === 'exam' ? 'Vào thi chính thức' : 'Vào tập luyện'}</span>
          </button>

          {/* Nút 2: Xem lại bài thi */}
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
              setCccdInput('');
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

      {/* Camera / Phone QR Verification Modal */}
      {showCameraModal && checkedInfo && (
        <CameraVerifyModal
          candidateInfo={checkedInfo}
          minFaceMatchScore={checkedInfo.effectiveSettings?.minFaceMatchScore || publicSettings.minFaceMatchScore || 70}
          onVerified={handleCameraVerified}
          onCancel={() => setShowCameraModal(false)}
        />
      )}
    </div>
  );
}
