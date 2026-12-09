import React from 'react';
import { X, ZoomIn } from 'lucide-react';

export default function ImageLightboxModal({ imageUrl, onClose }) {
  if (!imageUrl) return null;

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 3000, cursor: 'zoom-out' }}>
      <div 
        style={{
          position: 'relative',
          maxWidth: '94vw',
          maxHeight: '92dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          animation: 'modal-pop 0.15s ease-out'
        }}
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          style={{
            alignSelf: 'flex-end',
            marginBottom: '8px',
            background: 'rgba(255,255,255,0.22)',
            border: '1px solid rgba(255,255,255,0.35)',
            color: '#fff',
            padding: '6px 14px',
            borderRadius: '6px',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '14px'
          }}
        >
          Đóng ✕
        </button>

        <img 
          src={imageUrl} 
          alt="Phóng to hình ảnh sa hình / biển báo"
          style={{
            maxWidth: '100%',
            maxHeight: '78dvh',
            objectFit: 'contain',
            borderRadius: '8px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
            background: '#ffffff',
            padding: '6px'
          }}
        />
        <div style={{ color: '#cbd5e1', fontSize: '12.5px', marginTop: '8px', textAlign: 'center' }}>
          Chạm ra ngoài hoặc bấm Đóng để quay lại
        </div>
      </div>
    </div>
  );
}
