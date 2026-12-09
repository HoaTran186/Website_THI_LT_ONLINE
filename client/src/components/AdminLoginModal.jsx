import React, { useState } from 'react';
import { ShieldCheck, Lock, User, X } from 'lucide-react';

export default function AdminLoginModal({ onClose, onLoginSuccess, standalone = false }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Đăng nhập thất bại!');
        return;
      }
      onLoginSuccess(data.token, data.username);
    } catch (err) {
      setError('Không thể kết nối máy chủ!');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      position: standalone ? 'relative' : 'fixed',
      inset: standalone ? undefined : 0,
      minHeight: standalone ? '100vh' : undefined,
      background: standalone
        ? 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 100%)'
        : 'rgba(15, 23, 42, 0.65)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: '16px'
    }}>
      {standalone && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', marginBottom: '20px', color: '#ffffff', maxWidth: '420px', width: '100%' }}>
          <img
            src="/logo-songtien.png"
            alt="Logo Sông Tiền"
            style={{ width: '44px', height: '44px', background: '#fff', borderRadius: '50%', padding: '2px', objectFit: 'contain', flexShrink: 0 }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 700, opacity: 0.9, lineHeight: 1.3 }}>TRUNG TÂM GDNN ĐÀO TẠO &amp; SÁT HẠCH LÁI XE SÔNG TIỀN</div>
            <div style={{ fontSize: '16px', fontWeight: 900, color: '#ffde59', lineHeight: 1.3 }}>CỔNG QUẢN TRỊ HỆ THỐNG</div>
          </div>
        </div>
      )}
      <div style={{
        width: '100%',
        maxWidth: '400px',
        background: '#ffffff',
        borderRadius: '10px',
        boxShadow: '0 20px 45px rgba(0,0,0,0.35)',
        overflow: 'hidden',
        border: '1px solid #cbd5e1'
      }}>
        {/* Header */}
        <div style={{
          background: 'linear-gradient(90deg, #002b5c 0%, #004d99 100%)',
          color: '#ffffff',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 800, fontSize: '15px' }}>
            <ShieldCheck size={20} color="#ffde59" />
            <span>ĐĂNG NHẬP QUẢN TRỊ (ADMIN)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
              Tài khoản Admin
            </label>
            <div style={{ position: 'relative' }}>
              <User size={16} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '9px 12px 9px 34px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  fontSize: '14px',
                  outline: 'none'
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
              Mật khẩu
            </label>
            <div style={{ position: 'relative' }}>
              <Lock size={16} color="#64748b" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu quản trị..."
                required
                autoFocus
                style={{
                  width: '100%',
                  padding: '9px 12px 9px 34px',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  fontSize: '14px',
                  outline: 'none'
                }}
              />
            </div>
          </div>

          {error && (
            <div style={{
              background: '#fef2f2',
              border: '1px solid #fca5a5',
              color: '#b91c1c',
              padding: '8px 12px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: 600
            }}>
              ⚠ {error}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '9px 16px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#334155',
                fontWeight: 700,
                fontSize: '13.5px'
              }}
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: '6px',
                border: 'none',
                background: 'linear-gradient(180deg, #0066cc 0%, #004488 100%)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '13.5px',
                cursor: loading ? 'wait' : 'pointer'
              }}
            >
              {loading ? 'Đang xác thực...' : 'Đăng nhập'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
