// Lightweight persistent device identifier for detecting multiple CCCDs submitted from the same PC
export function getDeviceId() {
  const STORAGE_KEY = 'gplx_device_fp_v1';
  try {
    let existing = localStorage.getItem(STORAGE_KEY);
    if (existing && existing.length >= 12) return existing;

    const raw = [
      navigator.userAgent || '',
      navigator.language || '',
      screen.width + 'x' + screen.height,
      Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      Math.random().toString(36).slice(2, 10),
      Date.now().toString(36)
    ].join('|');

    // Simple FNV-1a style hash + random suffix
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      hash ^= raw.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const id = 'DEV-' + (hash >>> 0).toString(16).toUpperCase().padStart(8, '0') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    localStorage.setItem(STORAGE_KEY, id);
    return id;
  } catch {
    return 'DEV-UNKNOWN';
  }
}

// Helper to compress a video frame or File image into a small JPEG Data URL (~25-45KB)
export function captureVideoFrameToJpeg(videoEl, maxWidth = 360, quality = 0.72) {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return null;
  const scale = Math.min(1, maxWidth / videoEl.videoWidth);
  const w = Math.round(videoEl.videoWidth * scale);
  const h = Math.round(videoEl.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export function compressImageFileToJpeg(file, maxWidth = 360, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Không thể đọc ảnh đã chụp!'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Lỗi đọc file ảnh!'));
    reader.readAsDataURL(file);
  });
}
