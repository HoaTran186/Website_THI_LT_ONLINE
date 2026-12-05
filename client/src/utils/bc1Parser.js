import { JpxImage } from 'jpeg2000';

// Normalize rank from BC1 XML (e.g. B, B1, B2 -> B; C1 -> C1; C -> C; A1 -> A1; A -> A)
export function normalizeRank(rawRank) {
  const r = String(rawRank || '').trim().toUpperCase();
  if (r === 'C1') return 'C1';
  if (r === 'C') return 'C';
  if (r === 'A1') return 'A1';
  if (r === 'A' || r === 'A2') return 'A';
  if (r.startsWith('B')) return 'B';
  return 'B';
}

// Format YYYYMMDD (e.g. 19781221) -> DD/MM/YYYY (21/12/1978)
export function formatDob(rawDob) {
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

// Decode portrait base64 from BC1 XML (supports JPEG, PNG, and JPEG 2000 / JP2)
export function decodePortraitBase64(rawBase64) {
  const clean = String(rawBase64 || '').replace(/\s+/g, '');
  if (!clean) return null;
  if (clean.startsWith('/9j/')) return `data:image/jpeg;base64,${clean}`;
  if (clean.startsWith('iVBOR')) return `data:image/png;base64,${clean}`;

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

// Parse BC1 XML string into array of student objects
export function parseBC1Xml(xmlText) {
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
