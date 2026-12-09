import React, { useState, useEffect, useRef } from 'react';
import { Camera, Smartphone, CheckCircle, XCircle, AlertTriangle, X, RefreshCw, User, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { captureVideoFrameToJpeg } from '../utils/deviceFingerprint';
import { loadFaceModels, compareFaceWithBC1 } from '../utils/faceMatcher';

export default function CameraVerifyModal({ candidateInfo, minFaceMatchScore = 70, onVerified, onCancel }) {
  const [mode, setMode] = useState('checking'); // 'checking' | 'webcam' | 'qr' | 'comparing' | 'result'
  const [webcamError, setWebcamError] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [verifyUrl, setVerifyUrl] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(30);
  const [capturedPhoto, setCapturedPhoto] = useState(null);
  const [verifyMethod, setVerifyMethod] = useState('webcam'); // 'webcam' | 'phone_qr'
  const [matchResult, setMatchResult] = useState(null); // { matched, score, error, minScore }
  const [aiStatusText, setAiStatusText] = useState('Đang tải mô hình AI nhận diện khuôn mặt...');

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const pollRef = useRef(null);
  const qrCountdownRef = useRef(null);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  const stopQrTimers = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (qrCountdownRef.current) {
      clearInterval(qrCountdownRef.current);
      qrCountdownRef.current = null;
    }
  };

  // Run AI face comparison against BC1 photo
  const runFaceComparison = async (photoDataUrl, method, tokenUsed = '') => {
    stopWebcam();
    stopQrTimers();
    setCapturedPhoto(photoDataUrl);
    setVerifyMethod(method);
    if (tokenUsed) setVerifyToken(tokenUsed);
    setMode('comparing');
    setAiStatusText('Đang dùng AI đối chiếu khuôn mặt với ảnh hồ sơ BC1...');

    try {
      const result = await compareFaceWithBC1(candidateInfo?.photo, photoDataUrl, minFaceMatchScore);
      setMatchResult(result);
      setMode('result');
    } catch (err) {
      setMatchResult({
        matched: false,
        score: 0,
        minScore: minFaceMatchScore,
        error: err.message || 'Lỗi khi chạy AI đối chiếu khuôn mặt! Vui lòng thử lại.'
      });
      setMode('result');
    }
  };

  // Start QR phone verification session (with 30s dynamic expiry to prevent Zalo screenshots)
  const startQrMode = async () => {
    stopWebcam();
    stopQrTimers();
    setMode('qr');
    setVerifyMethod('phone_qr');
    setQrSecondsLeft(30);

    try {
      const res = await fetch('/api/verify/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cccd: candidateInfo?.cccd || '',
          studentName: candidateInfo?.name || '',
          rank: candidateInfo?.rank || 'B'
        })
      });
      const data = await res.json();
      if (!data.token) throw new Error('Không tạo được phiên xác thực QR!');

      const url = `${window.location.origin}/verify/${data.token}`;
      setVerifyToken(data.token);
      setVerifyUrl(url);

      const qrImg = await QRCode.toDataURL(url, {
        width: 215,
        margin: 2,
        color: { dark: '#002b5c', light: '#ffffff' }
      });
      setQrDataUrl(qrImg);

      // 30s countdown -> auto-refresh QR so screenshots sent via Zalo expire
      let remaining = 30;
      qrCountdownRef.current = setInterval(() => {
        remaining -= 1;
        setQrSecondsLeft(remaining);
        if (remaining <= 0) {
          startQrMode();
        }
      }, 1000);

      // Poll every 1.2s until phone uploads selfie
      pollRef.current = setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/verify/session/${data.token}`);
          if (!pollRes.ok) return;
          const sess = await pollRes.json();
          if (sess.status === 'verified' && sess.photo) {
            runFaceComparison(sess.photo, 'phone_qr', data.token);
          }
        } catch {}
      }, 1200);
    } catch (err) {
      setWebcamError(err.message || 'Lỗi tạo mã QR xác thực!');
    }
  };

  // Auto-detect PC webcam on mount + preload AI models in parallel
  const initWebcam = async () => {
    setMode('checking');
    setWebcamError('');
    setMatchResult(null);
    stopQrTimers();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setWebcamError('Máy tính không có Webcam. Hãy dùng điện thoại quét mã QR bên dưới để chụp ảnh đối chiếu với ảnh BC1!');
      startQrMode();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
        audio: false
      });
      streamRef.current = stream;
      setMode('webcam');
      setVerifyMethod('webcam');
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setWebcamError('Không phát hiện Webcam trên máy tính (hoặc chưa cấp quyền camera). Hãy dùng điện thoại quét mã QR bên dưới!');
      startQrMode();
    }
  };

  useEffect(() => {
    // Preload AI models in background immediately when modal opens
    loadFaceModels().catch(() => {});
    initWebcam();
    return () => {
      stopWebcam();
      stopQrTimers();
    };
  }, []);

  const handleCaptureWebcam = () => {
    const jpeg = captureVideoFrameToJpeg(videoRef.current, 420, 0.8);
    if (!jpeg) {
      setWebcamError('Camera chưa sẵn sàng, vui lòng đợi 1 giây rồi bấm chụp lại!');
      return;
    }
    runFaceComparison(jpeg, 'webcam', '');
  };

  const handleConfirmEnter = () => {
    if (!matchResult || !matchResult.matched) return;
    stopWebcam();
    stopQrTimers();
    onVerified({
      photo: capturedPhoto,
      verifyMethod,
      verifyToken: verifyMethod === 'phone_qr' ? verifyToken : '',
      faceMatchScore: matchResult.score
    });
  };

  const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(15, 23, 42, 0.76)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: '10px'
    }}>
      <div className="camera-modal-box">
        {/* Header */}
        <div style={{
          background: 'linear-gradient(90deg, #002b5c 0%, #005090 100%)',
          color: '#ffffff',
          padding: '12px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexShrink: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '14px', lineHeight: 1.3 }}>
            <ShieldCheck size={20} color="#ffde59" style={{ flexShrink: 0 }} />
            <span>ĐỐI CHIẾU KHUÔN MẶT AI VỚI ẢNH BC1 (YÊU CẦU ≥ {minFaceMatchScore}%)</span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              stopQrTimers();
              onCancel();
            }}
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex', flexShrink: 0 }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="camera-modal-body">
          {/* Candidate Mini Bar */}
          <div style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            marginBottom: '14px'
          }}>
            <div style={{
              width: '46px',
              height: '58px',
              borderRadius: '4px',
              border: '1px solid #94a3b8',
              overflow: 'hidden',
              background: '#e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              {candidateInfo?.photo ? (
                <img src={candidateInfo.photo} alt={candidateInfo.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <User size={24} color="#64748b" />
              )}
            </div>
            <div style={{ fontSize: '13.5px', lineHeight: 1.5 }}>
              <div style={{ fontWeight: 900, color: '#003366', textTransform: 'uppercase' }}>{candidateInfo?.name}</div>
              <div style={{ color: '#475569' }}>
                CCCD: <strong>{candidateInfo?.cccd}</strong> &nbsp;|&nbsp; Hạng: <strong style={{ color: '#cc0000' }}>{candidateInfo?.rank}</strong>
              </div>
            </div>
          </div>

          {webcamError && mode === 'qr' && (
            <div style={{
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              color: '#92400e',
              padding: '8px 12px',
              borderRadius: '6px',
              fontSize: '12.5px',
              fontWeight: 600,
              marginBottom: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{webcamError}</span>
            </div>
          )}

          {/* MODE: CHECKING */}
          {mode === 'checking' && (
            <div style={{ textAlign: 'center', padding: '40px 10px', color: '#475569', fontWeight: 600 }}>
              Đang kiểm tra Webcam và chuẩn bị AI đối chiếu khuôn mặt...
            </div>
          )}

          {/* MODE: WEBCAM */}
          {mode === 'webcam' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '100%',
                maxWidth: '410px',
                aspectRatio: '4 / 3',
                background: '#0f172a',
                borderRadius: '8px',
                overflow: 'hidden',
                position: 'relative',
                border: '2px solid #005090'
              }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                />
                <div style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: '150px',
                  height: '195px',
                  border: '2px dashed rgba(255, 222, 89, 0.9)',
                  borderRadius: '50%',
                  pointerEvents: 'none'
                }} />
              </div>

              <div style={{ fontSize: '13px', color: '#334155', textAlign: 'center' }}>
                Nhìn thẳng camera, đủ ánh sáng, không đeo khẩu trang rồi bấm chụp để AI đối chiếu với ảnh BC1.
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={handleCaptureWebcam}
                  style={{
                    background: 'linear-gradient(180deg, #16a34a 0%, #15803d 100%)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '10px 24px',
                    fontSize: '14px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px'
                  }}
                >
                  <Camera size={17} />
                  <span>Chụp ảnh &amp; Đối chiếu AI</span>
                </button>

                <button
                  type="button"
                  onClick={startQrMode}
                  style={{
                    background: '#f1f5f9',
                    color: '#0f172a',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    padding: '10px 16px',
                    fontSize: '13px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <Smartphone size={16} />
                  <span>Dùng điện thoại quét QR</span>
                </button>
              </div>
            </div>
          )}

          {/* MODE: QR PHONE VERIFICATION */}
          {mode === 'qr' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', textAlign: 'center' }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#003366' }}>
                Quét mã QR bằng điện thoại để chụp ảnh đối chiếu BC1
              </div>

              <div style={{
                background: '#ffffff',
                border: '2px solid #005090',
                borderRadius: '10px',
                padding: '10px',
                display: 'inline-block',
                boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
              }}>
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR xác thực" style={{ width: '205px', height: '205px', display: 'block' }} />
                ) : (
                  <div style={{ width: '205px', height: '205px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
                    Đang tạo mã QR...
                  </div>
                )}
              </div>

              <div style={{
                fontSize: '12.5px',
                fontWeight: 800,
                color: qrSecondsLeft <= 8 ? '#dc2626' : '#0369a1',
                background: qrSecondsLeft <= 8 ? '#fef2f2' : '#e0f2fe',
                padding: '4px 12px',
                borderRadius: '12px'
              }}>
                Mã QR tự động đổi mới sau: {qrSecondsLeft} giây (chống chụp màn hình gửi người khác)
              </div>

              <div style={{ fontSize: '13px', color: '#334155', maxWidth: '460px', lineHeight: 1.5 }}>
                Quét QR trên điện thoại → chụp rõ khuôn mặt → AI sẽ tự động so khớp với ảnh BC1 (phải đạt từ <strong>{minFaceMatchScore}%</strong> trở lên mới được vào thi).
              </div>

              {isLocalhost && verifyUrl && (
                <div style={{
                  background: '#eff6ff',
                  border: '1px solid #93c5fd',
                  borderRadius: '6px',
                  padding: '7px 12px',
                  fontSize: '12px',
                  color: '#1e40af',
                  maxWidth: '500px'
                }}>
                  <strong>Chạy thử trên máy cá nhân (localhost):</strong>{' '}
                  <a href={verifyUrl} target="_blank" rel="noreferrer" style={{ color: '#005090', fontWeight: 800, textDecoration: 'underline' }}>
                    Mở trang chụp ảnh xác thực tại đây
                  </a>.
                </div>
              )}

              <button
                type="button"
                onClick={initWebcam}
                style={{
                  background: '#f1f5f9',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  padding: '7px 14px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  marginTop: '2px'
                }}
              >
                Thử mở lại Webcam máy tính
              </button>
            </div>
          )}

          {/* MODE: COMPARING WITH AI */}
          {mode === 'comparing' && (
            <div style={{ textAlign: 'center', padding: '32px 16px' }}>
              <RefreshCw size={44} color="#005090" style={{ marginBottom: '14px' }} />
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#003366', marginBottom: '6px' }}>
                {aiStatusText}
              </div>
              <div style={{ fontSize: '13px', color: '#64748b' }}>
                Lần đầu tiên tải mô hình AI có thể mất 2–4 giây, các lần sau chỉ mất chưa tới 1 giây.
              </div>
            </div>
          )}

          {/* MODE: AI COMPARISON RESULT */}
          {mode === 'result' && matchResult && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', textAlign: 'center' }}>
              {/* Big Pass / Fail Banner */}
              {matchResult.matched ? (
                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#dcfce7',
                  color: '#15803d',
                  border: '2px solid #16a34a',
                  padding: '8px 14px',
                  borderRadius: '16px',
                  fontWeight: 900,
                  fontSize: '13.5px',
                  maxWidth: '100%',
                  lineHeight: 1.35
                }}>
                  <CheckCircle size={20} style={{ flexShrink: 0 }} />
                  <span>XÁC THỰC THÀNH CÔNG — ĐỘ KHỚP: {matchResult.score}% (ĐẠT ≥ {matchResult.minScore}%)</span>
                </div>
              ) : (
                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#fee2e2',
                  color: '#b91c1c',
                  border: '2px solid #dc2626',
                  padding: '8px 14px',
                  borderRadius: '16px',
                  fontWeight: 900,
                  fontSize: '13.5px',
                  maxWidth: '100%',
                  lineHeight: 1.35
                }}>
                  <XCircle size={20} style={{ flexShrink: 0 }} />
                  <span>KHÔNG ĐƯỢC VÀO THI — ĐỘ KHỚP: {matchResult.score}% (YÊU CẦU ≥ {matchResult.minScore}%)</span>
                </div>
              )}

              {/* Similarity Progress Bar */}
              <div style={{ width: '100%', maxWidth: '400px' }}>
                <div style={{ height: '14px', background: '#e2e8f0', borderRadius: '8px', overflow: 'hidden', position: 'relative' }}>
                  <div style={{
                    width: `${matchResult.score}%`,
                    height: '100%',
                    background: matchResult.matched
                      ? 'linear-gradient(90deg, #16a34a, #22c55e)'
                      : 'linear-gradient(90deg, #dc2626, #ef4444)',
                    transition: 'width 0.4s ease'
                  }} />
                  {/* 70% threshold marker line */}
                  <div style={{
                    position: 'absolute',
                    left: `${matchResult.minScore}%`,
                    top: 0,
                    bottom: 0,
                    width: '2px',
                    background: '#0f172a'
                  }} title={`Ngưỡng đạt: ${matchResult.minScore}%`} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: '#475569', marginTop: '4px', fontWeight: 700 }}>
                  <span>0%</span>
                  <span>Ngưỡng cho vào thi: {matchResult.minScore}%</span>
                  <span>100%</span>
                </div>
              </div>

              {/* Side-by-side comparison: BC1 vs Captured */}
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#005090', marginBottom: '5px' }}>Ảnh hồ sơ gốc BC1</div>
                  <div style={{ width: '104px', height: '132px', border: '2px solid #005090', borderRadius: '6px', overflow: 'hidden', background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' }}>
                    {candidateInfo?.photo ? (
                      <img src={candidateInfo.photo} alt="BC1" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <User size={40} color="#94a3b8" />
                    )}
                  </div>
                </div>

                <div style={{ fontSize: '24px', fontWeight: 900, color: matchResult.matched ? '#16a34a' : '#dc2626' }}>
                  {matchResult.matched ? '✔' : '✖'}
                </div>

                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: matchResult.matched ? '#15803d' : '#dc2626', marginBottom: '5px' }}>
                    {verifyMethod === 'phone_qr' ? 'Ảnh chụp từ Điện thoại' : 'Ảnh chụp từ Webcam'}
                  </div>
                  <div style={{
                    width: '128px',
                    height: '132px',
                    border: `2px solid ${matchResult.matched ? '#16a34a' : '#dc2626'}`,
                    borderRadius: '6px',
                    overflow: 'hidden',
                    background: '#0f172a',
                    margin: '0 auto'
                  }}>
                    <img src={capturedPhoto} alt="Xác thực" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                </div>
              </div>

              {/* Error explanation if rejected */}
              {!matchResult.matched && matchResult.error && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fca5a5',
                  color: '#991b1b',
                  padding: '10px 14px',
                  borderRadius: '6px',
                  fontSize: '13px',
                  fontWeight: 700,
                  maxWidth: '500px'
                }}>
                  ⚠ {matchResult.error}
                </div>
              )}

              {/* Actions */}
              <div style={{ display: 'flex', gap: '10px', marginTop: '4px', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
                <button
                  type="button"
                  onClick={() => {
                    setCapturedPhoto(null);
                    setMatchResult(null);
                    if (verifyMethod === 'phone_qr') startQrMode();
                    else initWebcam();
                  }}
                  style={{
                    background: matchResult.matched ? '#f1f5f9' : 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                    color: matchResult.matched ? '#334155' : '#ffffff',
                    border: matchResult.matched ? '1px solid #cbd5e1' : 'none',
                    borderRadius: '6px',
                    padding: '10px 20px',
                    fontSize: '13.5px',
                    fontWeight: 800
                  }}
                >
                  Chụp lại
                </button>

                {matchResult.matched ? (
                  <button
                    type="button"
                    onClick={handleConfirmEnter}
                    style={{
                      background: 'linear-gradient(180deg, #16a34a 0%, #15803d 100%)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '10px 26px',
                      fontSize: '14.5px',
                      fontWeight: 800,
                      boxShadow: '0 3px 8px rgba(22, 163, 74, 0.35)'
                    }}
                  >
                    Vào Phòng Thi Ngay →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      stopWebcam();
                      stopQrTimers();
                      onCancel();
                    }}
                    style={{
                      background: '#f1f5f9',
                      color: '#334155',
                      border: '1px solid #cbd5e1',
                      borderRadius: '6px',
                      padding: '10px 20px',
                      fontSize: '13.5px',
                      fontWeight: 700
                    }}
                  >
                    Đóng
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
