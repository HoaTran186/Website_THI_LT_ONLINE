import React, { useState, useEffect, useRef } from 'react';
import { Camera, Smartphone, CheckCircle, AlertTriangle, X, RefreshCw, User } from 'lucide-react';
import QRCode from 'qrcode';
import { captureVideoFrameToJpeg } from '../utils/deviceFingerprint';

export default function CameraVerifyModal({ candidateInfo, onVerified, onCancel }) {
  const [mode, setMode] = useState('checking'); // 'checking' | 'webcam' | 'qr' | 'verified'
  const [webcamError, setWebcamError] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [verifyUrl, setVerifyUrl] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [capturedPhoto, setCapturedPhoto] = useState(null);
  const [verifyMethod, setVerifyMethod] = useState('webcam'); // 'webcam' | 'phone_qr'

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const pollRef = useRef(null);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  // Start QR phone verification session
  const startQrMode = async () => {
    stopWebcam();
    setMode('qr');
    setVerifyMethod('phone_qr');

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
        width: 220,
        margin: 2,
        color: { dark: '#002b5c', light: '#ffffff' }
      });
      setQrDataUrl(qrImg);

      // Poll every 1.5s until phone uploads selfie
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/verify/session/${data.token}`);
          if (!pollRes.ok) return;
          const sess = await pollRes.json();
          if (sess.status === 'verified' && sess.photo) {
            clearInterval(pollRef.current);
            setCapturedPhoto(sess.photo);
            setMode('verified');
          }
        } catch {}
      }, 1500);
    } catch (err) {
      setWebcamError(err.message || 'Lỗi tạo mã QR xác thực!');
    }
  };

  // Auto-detect PC webcam on mount
  const initWebcam = async () => {
    setMode('checking');
    setWebcamError('');
    if (pollRef.current) clearInterval(pollRef.current);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setWebcamError('Máy tính này không hỗ trợ hoặc không có Webcam. Đang chuyển sang chế độ quét mã QR bằng điện thoại...');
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
    } catch (err) {
      setWebcamError('Không phát hiện Webcam trên máy tính (hoặc trình duyệt chưa được cấp quyền camera). Hãy dùng điện thoại quét mã QR bên dưới để xác thực!');
      startQrMode();
    }
  };

  useEffect(() => {
    initWebcam();
    return () => {
      stopWebcam();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const handleCaptureWebcam = () => {
    const jpeg = captureVideoFrameToJpeg(videoRef.current, 360, 0.75);
    if (!jpeg) {
      setWebcamError('Camera chưa sẵn sàng, vui lòng đợi 1 giây rồi bấm chụp lại!');
      return;
    }
    setCapturedPhoto(jpeg);
    stopWebcam();
    setMode('verified');
  };

  const handleConfirmEnter = () => {
    stopWebcam();
    if (pollRef.current) clearInterval(pollRef.current);
    onVerified({
      photo: capturedPhoto,
      verifyMethod,
      verifyToken: verifyMethod === 'phone_qr' ? verifyToken : ''
    });
  };

  const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(15, 23, 42, 0.72)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: '16px'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '640px',
        background: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 24px 60px rgba(0,0,0,0.4)',
        overflow: 'hidden',
        border: '1px solid #cbd5e1'
      }}>
        {/* Header */}
        <div style={{
          background: 'linear-gradient(90deg, #002b5c 0%, #005090 100%)',
          color: '#ffffff',
          padding: '14px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 800, fontSize: '15px' }}>
            {mode === 'qr' ? <Smartphone size={20} color="#ffde59" /> : <Camera size={20} color="#ffde59" />}
            <span>XÁC THỰC KHUÔN MẶT THÍ SINH TRƯỚC KHI VÀO THI</span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              if (pollRef.current) clearInterval(pollRef.current);
              onCancel();
            }}
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex' }}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '20px 24px' }}>
          {/* Candidate Mini Bar */}
          <div style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            marginBottom: '16px'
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
              marginBottom: '14px',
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
              Đang kiểm tra Webcam trên máy tính...
            </div>
          )}

          {/* MODE: WEBCAM */}
          {mode === 'webcam' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
              <div style={{
                width: '100%',
                maxWidth: '420px',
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
                {/* Face Guide Oval */}
                <div style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: '150px',
                  height: '195px',
                  border: '2px dashed rgba(255, 222, 89, 0.85)',
                  borderRadius: '50%',
                  pointerEvents: 'none'
                }} />
              </div>

              <div style={{ fontSize: '13px', color: '#334155', textAlign: 'center' }}>
                Vui lòng nhìn thẳng vào camera, giữ khuôn mặt trong khung nét đứt rồi bấm nút chụp ảnh.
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
                  <span>Chụp ảnh xác thực</span>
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
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', textAlign: 'center' }}>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#003366' }}>
                Quét mã QR bằng điện thoại để chụp ảnh xác thực khuôn mặt
              </div>

              <div style={{
                background: '#ffffff',
                border: '2px solid #005090',
                borderRadius: '10px',
                padding: '12px',
                display: 'inline-block',
                boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
              }}>
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR xác thực khuôn mặt" style={{ width: '210px', height: '210px', display: 'block' }} />
                ) : (
                  <div style={{ width: '210px', height: '210px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
                    Đang tạo mã QR...
                  </div>
                )}
              </div>

              <div style={{ fontSize: '13px', color: '#334155', maxWidth: '460px', lineHeight: 1.5 }}>
                1. Mở <strong>Camera điện thoại</strong> (hoặc Zalo) quét mã QR trên.<br />
                2. Chụp ảnh khuôn mặt của bạn trên điện thoại và bấm <strong>Gửi xác thực</strong>.<br />
                3. Màn hình máy tính sẽ <strong>tự động mở khóa</strong> ngay khi nhận được ảnh!
              </div>

              {isLocalhost && verifyUrl && (
                <div style={{
                  background: '#eff6ff',
                  border: '1px solid #93c5fd',
                  borderRadius: '6px',
                  padding: '8px 12px',
                  fontSize: '12px',
                  color: '#1e40af',
                  maxWidth: '500px'
                }}>
                  <strong>Lưu ý khi chạy thử trên máy cá nhân (localhost):</strong> Điện thoại chỉ quét trực tiếp được khi web đã lên mạng (Render) hoặc dùng IP mạng LAN. Để test ngay trên máy này, bạn có thể{' '}
                  <a href={verifyUrl} target="_blank" rel="noreferrer" style={{ color: '#005090', fontWeight: 800, textDecoration: 'underline' }}>
                    mở liên kết xác thực tại đây
                  </a>.
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#0369a1', fontSize: '13px', fontWeight: 700, marginTop: '4px' }}>
                <RefreshCw size={15} className="spin" />
                <span>Đang chờ ảnh xác thực từ điện thoại...</span>
              </div>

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
                  marginTop: '4px'
                }}
              >
                Thử mở lại Webcam máy tính
              </button>
            </div>
          )}

          {/* MODE: VERIFIED */}
          {mode === 'verified' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', textAlign: 'center' }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#dcfce7',
                color: '#15803d',
                border: '1px solid #86efac',
                padding: '6px 16px',
                borderRadius: '20px',
                fontWeight: 800,
                fontSize: '14px'
              }}>
                <CheckCircle size={18} />
                <span>Đã ghi nhận ảnh xác thực khuôn mặt!</span>
              </div>

              {/* Side by side preview: BC1 vs Captured */}
              <div style={{ display: 'flex', gap: '20px', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', marginBottom: '6px' }}>Ảnh hồ sơ BC1</div>
                  <div style={{ width: '120px', height: '155px', border: '2px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', background: '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {candidateInfo?.photo ? (
                      <img src={candidateInfo.photo} alt="BC1" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <User size={44} color="#94a3b8" />
                    )}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#15803d', marginBottom: '6px' }}>
                    {verifyMethod === 'phone_qr' ? 'Ảnh chụp từ Điện thoại' : 'Ảnh chụp từ Webcam'}
                  </div>
                  <div style={{ width: '155px', height: '155px', border: '2px solid #16a34a', borderRadius: '6px', overflow: 'hidden', background: '#0f172a' }}>
                    <img src={capturedPhoto} alt="Xác thực" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                </div>
              </div>

              <div style={{ fontSize: '12.5px', color: '#475569' }}>
                Ảnh này sẽ được lưu kèm hồ sơ bài thi để Hội đồng sát hạch đối chiếu với ảnh BC1.
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setCapturedPhoto(null);
                    if (verifyMethod === 'phone_qr') startQrMode();
                    else initWebcam();
                  }}
                  style={{
                    background: '#f1f5f9',
                    color: '#334155',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    padding: '10px 18px',
                    fontSize: '13.5px',
                    fontWeight: 700
                  }}
                >
                  Chụp lại
                </button>
                <button
                  type="button"
                  onClick={handleConfirmEnter}
                  style={{
                    background: 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '10px 26px',
                    fontSize: '14.5px',
                    fontWeight: 800,
                    boxShadow: '0 3px 8px rgba(0, 68, 136, 0.3)'
                  }}
                >
                  Vào Phòng Thi Ngay →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
