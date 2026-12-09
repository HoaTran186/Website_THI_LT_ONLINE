import React from 'react';
import { Monitor, BookOpen, AlertTriangle, HelpCircle, Maximize2, Minimize2 } from 'lucide-react';

export default function Header({ 
  currentTab, 
  setCurrentTab, 
  rank, 
  sbd,
  onOpenLogin,
  isFullscreen, 
  toggleFullscreen 
}) {
  return (
    <header>
      {/* Official Top Banner */}
      <div className="gov-banner">
        <div className="gov-banner-title">
          <div className="gov-logo-wrap">
            <img 
              src="/logo-songtien.png" 
              alt="Logo Sông Tiền" 
              style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '50%' }} 
            />
          </div>
          <div className="gov-text">
            <h1>TRUNG TÂM GDNN ĐÀO TẠO VÀ SÁT HẠCH LÁI XE SÔNG TIỀN</h1>
            <h2>Phần Mềm Ôn Thi Sát Hạch Lý Thuyết</h2>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {/* Fullscreen toggle button */}
          <button 
            onClick={toggleFullscreen} 
            title={isFullscreen ? 'Thu nhỏ cửa sổ' : 'Phóng to toàn màn hình như máy thi thật (F11)'}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              border: '1px solid rgba(255,255,255,0.3)',
              color: '#ffffff',
              padding: '6px 10px',
              borderRadius: '4px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13px',
              fontWeight: 600
            }}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span className="fullscreen-btn-label">{isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</span>
          </button>
        </div>
      </div>

      {/* Tabs navigation */}
      <nav className="app-nav">
        <button 
          className={`nav-tab ${currentTab === 'exam' ? 'active' : ''}`}
          onClick={() => setCurrentTab('exam')}
        >
          <Monitor size={18} style={{ flexShrink: 0 }} />
          <span className="nav-label-full">Phòng Thi Sát Hạch (Chuẩn Cục Đường Bộ)</span>
          <span className="nav-label-short">Phòng thi</span>
        </button>

        <button 
          className={`nav-tab ${currentTab === 'study' ? 'active' : ''}`}
          onClick={() => setCurrentTab('study')}
        >
          <BookOpen size={18} style={{ flexShrink: 0 }} />
          <span className="nav-label-full">Ôn Tập 600 Câu Theo 6 Chương</span>
          <span className="nav-label-short">Ôn 600 câu</span>
        </button>

        <button 
          className={`nav-tab ${currentTab === 'critical' ? 'active' : ''}`}
          onClick={() => setCurrentTab('critical')}
        >
          <AlertTriangle size={18} color="#ef4444" style={{ flexShrink: 0 }} />
          <span className="nav-label-full">60 Câu Điểm Liệt (Sai là Trượt)</span>
          <span className="nav-label-short">Điểm liệt</span>
        </button>

        <button 
          className={`nav-tab ${currentTab === 'help' ? 'active' : ''}`}
          onClick={() => setCurrentTab('help')}
        >
          <HelpCircle size={18} style={{ flexShrink: 0 }} />
          <span className="nav-label-full">Hướng Dẫn Phím Tắt Thao Tác</span>
          <span className="nav-label-short">Hướng dẫn</span>
        </button>
      </nav>
    </header>
  );
}
