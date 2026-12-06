import React, { useState, useEffect, useRef } from 'react';
import { Camera, CheckCircle, AlertCircle, Upload } from 'lucide-react';
import { captureVideoFrameToJpeg, compressImageFileToJpeg } from '../utils/deviceFingerprint';

export default function PhoneVerifyScreen({ token }) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [verified, setVerified] = useState(false);
  const [snapshotsSent, setSnapshotsSent] = useState(0);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const monitorTimerRef = useRef(null);

  useEffect(() => {
    fetch(`/api/verify/session/${encodeURIComponent(token)}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Phiên xác thực không hợp lệ!');
        setSession(data);
        if (data.status === 'verified') {
          setVerified(true);
          setPreviewPhoto(data.photo);
        }
      })
      .catch(err => setError(err.message));

    // Try opening front camera automatically (works on HTTPS like Render)
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 } },
        audio: false
      }).then(stream => {
        streamRef.current = stream;
        setCameraReady(true);
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        }, 100);
      }).catch(() => {
        setCameraReady(false);
      });
    }

    return () => {
      if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
      if (monitorTimerRef.current) clearInterval(monitorTimerRef.current);
    };
  }, [token]);

  const handleCaptureFromLive = () => {
    const jpeg = captureVideoFrameToJpeg(videoRef.current, 360, 0.72);
    if (jpeg) setPreviewPhoto(jpeg);
  };

  const handleFileCapture = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const jpeg = await compressImageFileToJpeg(file, 360, 0.72);
      setPreviewPhoto(jpeg);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmitPhoto = async () => {
    if (!previewPhoto) return;
    setUploading(true);
    setError('');
    try {
      const res = await fetch(`/api/verify/session/${encodeURIComponent(token)}/photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo: previewPhoto, isSnapshot: false })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gửi ảnh thất bại!');

      setVerified(true);
      setSnapshotsSent(data.snapshotsCount || 1);

      // If live camera is still running, keep taking 1 periodic snapshot every 3 minutes as phone monitor
      if (cameraReady && videoRef.current) {
        monitorTimerRef.current = setInterval(async () => {
          const snap = captureVideoFrameToJpeg(videoRef.current, 320, 0.65);
          if (!snap) return;
          try {
            const r = await fetch(`/api/verify/session/${encodeURIComponent(token)}/photo`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ photo: snap, isSnapshot: true, label: 'Ảnh giám sát điện thoại' })
            });
            if (r.ok) {
              const d = await r.json();
              setSnapshotsSent(d.snapshotsCount || 1);
            } else {
              // Session closed/exam finished -> stop monitoring
              clearInterval(monitorTimerRef.current);
              if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
            }
          } catch {}
        }, 180 * 1000);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(180deg, #002b5c 0%, #0f172a 100%)',
      padding: '20px 14px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      fontFamily: "'Segoe UI', Roboto, sans-serif"
    }}>
      {/* Native phone camera fallback input (works even on HTTP!) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={handleFileCapture}
        style={{ display: 'none' }}
      />

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', color: '#fff' }}>
        <img src="/logo-songtien.png" alt="Logo" style={{ width: '40px', height: '40px', background: '#fff', borderRadius: '50%', padding: '2px' }} />
        <div>
          <div style={{ fontSize: '12px', fontWeight: 700, opacity: 0.9 }}>TRUNG TÂM SÁT HẠCH LÁI XE SÔNG TIỀN</div>
          <div style={{ fontSize: '15px', fontWeight: 900, color: '#ffde59' }}>XÁC THỰC KHUÔN MẶT QUA ĐIỆN THOẠI</div>
        </div>
      </div>

      <div style={{
        width: '100%',
        maxWidth: '420px',
        background: '#ffffff',
        borderRadius: '12px',
        padding: '20px',
        boxShadow: '0 12px 32px rgba(0,0,0,0.35)'
      }}>
        {error && (
          <div style={{
            background: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c',
            padding: '10px 12px', borderRadius: '8px', fontSize: '13.5px', fontWeight: 700,
            display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px'
          }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {session && (
          <div style={{
            background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px',
            padding: '10px 14px', marginBottom: '16px', textAlign: 'center'
          }}>
            <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 700 }}>THÍ SINH XÁC THỰC</div>
            <div style={{ fontSize: '17px', fontWeight: 900, color: '#003366', textTransform: 'uppercase' }}>{session.studentName}</div>
            <div style={{ fontSize: '13px', color: '#334155', marginTop: '2px' }}>
              CCCD: <strong>{session.cccd}</strong> — Hạng <strong style={{ color: '#cc0000' }}>{session.rank}</strong>
            </div>
          </div>
        )}

        {verified ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <CheckCircle size={54} color="#16a34a" style={{ marginBottom: '10px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: '#15803d', marginBottom: '8px' }}>
              XÁC THỰC THÀNH CÔNG!
            </h3>
            <p style={{ fontSize: '14px', color: '#334155', lineHeight: 1.5, marginBottom: '14px' }}>
              Màn hình máy tính của bạn đã được <strong>mở khóa vào thi</strong>. Bạn có thể đặt điện thoại ở trước mặt để tiếp tục giám sát trong suốt quá trình làm bài ({snapshotsSent} ảnh đã ghi nhận).
            </p>
            {previewPhoto && (
              <img src={previewPhoto} alt="Đã xác thực" style={{ width: '160px', height: '160px', objectFit: 'cover', borderRadius: '8px', border: '2px solid #16a34a' }} />
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
            {previewPhoto ? (
              <img src={previewPhoto} alt="Xem trước" style={{ width: '100%', maxWidth: '300px', borderRadius: '10px', border: '2px solid #005090' }} />
            ) : cameraReady ? (
              <div style={{ width: '100%', aspectRatio: '3 / 4', maxHeight: '340px', background: '#0f172a', borderRadius: '10px', overflow: 'hidden', position: 'relative' }}>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                />
                <div style={{
                  position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                  width: '160px', height: '210px', border: '2px dashed #ffde59', borderRadius: '50%', pointerEvents: 'none'
                }} />
              </div>
            ) : (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: '#475569', fontSize: '14px' }}>
                Bấm nút bên dưới để mở camera trước của điện thoại và chụp ảnh khuôn mặt của bạn.
              </div>
            )}

            {!previewPhoto ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
                {cameraReady && (
                  <button
                    type="button"
                    onClick={handleCaptureFromLive}
                    style={{
                      width: '100%', padding: '12px', borderRadius: '8px', border: 'none',
                      background: 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                      color: '#fff', fontWeight: 800, fontSize: '15px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                    }}
                  >
                    <Camera size={19} />
                    <span>Chụp ảnh khuôn mặt</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    width: '100%', padding: '12px', borderRadius: '8px',
                    border: cameraReady ? '1px solid #cbd5e1' : 'none',
                    background: cameraReady ? '#f1f5f9' : 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                    color: cameraReady ? '#334155' : '#fff',
                    fontWeight: 800, fontSize: '14.5px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                  }}
                >
                  <Upload size={18} />
                  <span>{cameraReady ? 'Hoặc mở Camera mặc định điện thoại' : 'Mở Camera điện thoại chụp ảnh'}</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(null)}
                  disabled={uploading}
                  style={{
                    flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                    background: '#f1f5f9', color: '#334155', fontWeight: 700, fontSize: '14px'
                  }}
                >
                  Chụp lại
                </button>
                <button
                  type="button"
                  onClick={handleSubmitPhoto}
                  disabled={uploading}
                  style={{
                    flex: 2, padding: '12px', borderRadius: '8px', border: 'none',
                    background: 'linear-gradient(180deg, #16a34a 0%, #15803d 100%)',
                    color: '#fff', fontWeight: 800, fontSize: '15px'
                  }}
                >
                  {uploading ? 'Đang gửi...' : '✔ Gửi xác thực'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
