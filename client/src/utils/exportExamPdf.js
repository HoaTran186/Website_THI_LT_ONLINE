// Export official A4 PDF report ("BIÊN BẢN SÁT HẠCH LÝ THUYẾT") - Admin only

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateOnly(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatDateTimeFull(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Compute symbol for question q at option number optNum (1..4):
// X: Ý trả lời đúng (student selected this option AND it is the correct answer)
// S: Ý trả lời sai (student selected this option AND it is wrong)
// Đ: Đáp án đúng (student did NOT get this question right, and this option is the correct answer)
function getCellSymbol(q, optNum) {
  const userAns = Array.isArray(q.user_answer)
    ? q.user_answer
    : (q.user_answer !== undefined && q.user_answer !== null ? [q.user_answer] : []);

  const isSelected = userAns.includes(optNum);
  const isCorrectOption = q.correct_option === optNum;

  if (q.is_correct && isCorrectOption) {
    return 'X';
  }
  if (isSelected && !isCorrectOption) {
    return 'S';
  }
  if (isSelected && isCorrectOption && !q.is_correct) {
    // Edge case: student selected both correct option AND a wrong option
    return 'X';
  }
  if (!q.is_correct && isCorrectOption) {
    return 'Đ';
  }
  return '';
}

function buildMatrixTableHtml(items) {
  if (!items || items.length === 0) return '';

  const headerCells = items
    .map(q => `<th class="q-num">${q.index}</th>`)
    .join('');

  let rowsHtml = '';
  for (let optNum = 1; optNum <= 4; optNum++) {
    const labelCell = optNum === 1
      ? `<td class="lbl-traloi" rowspan="4">Trả lời</td>`
      : '';
    const optNumCell = `<td class="opt-num">${optNum}</td>`;
    const dataCells = items
      .map(q => `<td class="ans-cell">${getCellSymbol(q, optNum)}</td>`)
      .join('');

    rowsHtml += `<tr>${labelCell}${optNumCell}${dataCells}</tr>`;
  }

  return `
    <table class="matrix-table">
      <thead>
        <tr>
          <th colspan="2" class="lbl-cauhoi">Câu hỏi</th>
          ${headerCells}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

export function exportExamReportPdf(record) {
  if (!record || !Array.isArray(record.details)) {
    alert('Không có dữ liệu chi tiết bài làm để xuất PDF!');
    return;
  }

  const details = record.details;
  const totalQ = details.length;
  // Split into 2 tables evenly (e.g. 30 -> 15+15, 35 -> 17+18, 40 -> 20+20)
  const splitIdx = totalQ === 35 ? 17 : Math.ceil(totalQ / 2);
  const table1Items = details.slice(0, splitIdx);
  const table2Items = details.slice(splitIdx);

  const examDate = formatDateOnly(record.submittedAt || record.startedAt);
  const startTimeStr = formatDateTimeFull(record.startedAt || record.submittedAt);
  const endTimeStr = formatDateTimeFull(record.submittedAt || record.startedAt);
  const attemptNo = record.attemptNumber || 1;
  const courseDisplay = record.course || 'THI KẾT THÚC MÔN LÝ THUYẾT';

  const photoHtml = record.photo
    ? `<img src="${record.photo}" alt="Ảnh chân dung" class="portrait-img" />`
    : `<div class="portrait-placeholder">Ảnh 3x4</div>`;

  const fileTitle = `Bien_Ban_Sat_Hach_${(record.cccd || record.sbd || 'HV')}_${(record.studentName || '').replace(/\s+/g, '_')}`;

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(fileTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 14mm 15mm 14mm 15mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      font-family: "Times New Roman", Times, serif;
      color: #000000;
      margin: 0;
      padding: 0;
      font-size: 13pt;
      line-height: 1.35;
      background: #ffffff;
    }
    .page-wrap {
      width: 100%;
      max-width: 185mm;
      margin: 0 auto;
    }
    .top-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 14px;
    }
    .header-left, .header-right {
      text-align: center;
    }
    .header-left {
      width: 48%;
    }
    .header-right {
      width: 52%;
    }
    .org-name {
      font-size: 11.5pt;
      font-weight: bold;
      text-transform: uppercase;
    }
    .council-name {
      font-size: 11.5pt;
      font-weight: bold;
      text-transform: uppercase;
      margin-top: 2px;
      display: inline-block;
      border-bottom: 1px solid #000;
      padding-bottom: 2px;
    }
    .nation-title {
      font-size: 11.5pt;
      font-weight: bold;
      text-transform: uppercase;
    }
    .nation-motto {
      font-size: 12pt;
      font-weight: bold;
      margin-top: 2px;
      display: inline-block;
      border-bottom: 1px solid #000;
      padding-bottom: 2px;
    }
    .doc-title {
      text-align: center;
      font-size: 17pt;
      font-weight: bold;
      text-transform: uppercase;
      margin: 18px 0 18px 0;
      letter-spacing: 0.4px;
    }
    .info-section {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 14px;
      font-size: 11.5pt;
    }
    .info-col-left {
      width: 36%;
    }
    .info-col-mid {
      width: 42%;
    }
    .info-col-photo {
      width: 22%;
      display: flex;
      justify-content: flex-end;
    }
    .info-row {
      display: flex;
      margin-bottom: 5px;
      align-items: baseline;
    }
    .info-lbl {
      white-space: nowrap;
      margin-right: 6px;
    }
    .info-col-left .info-lbl {
      min-width: 92px;
    }
    .info-col-mid .info-lbl {
      min-width: 115px;
    }
    .info-val {
      font-weight: bold;
    }
    .portrait-box {
      width: 30mm;
      height: 38mm;
      border: 1px solid #000;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f5f5f5;
    }
    .portrait-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .portrait-placeholder {
      font-size: 10pt;
      color: #666;
    }
    .legend-line {
      font-size: 11pt;
      margin: 10px 0 8px 0;
    }
    .legend-line b {
      font-weight: bold;
    }
    .legend-item {
      margin-left: 16px;
    }
    .matrix-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      table-layout: fixed;
      font-size: 10.5pt;
    }
    .matrix-table th, .matrix-table td {
      border: 1px solid #000000;
      text-align: center;
      vertical-align: middle;
      height: 24px;
      padding: 2px 1px;
    }
    .matrix-table .lbl-cauhoi {
      width: 68px;
      font-weight: bold;
      font-size: 10.5pt;
    }
    .matrix-table .lbl-traloi {
      width: 44px;
      font-weight: bold;
      font-size: 10pt;
    }
    .matrix-table .opt-num {
      width: 24px;
      font-weight: bold;
    }
    .matrix-table .q-num {
      font-weight: bold;
      font-size: 10.5pt;
    }
    .matrix-table .ans-cell {
      font-weight: normal;
      font-size: 11pt;
    }
    .conclusion-section {
      margin-top: 14px;
      font-size: 12pt;
    }
    .conclusion-title {
      font-weight: bold;
      margin-bottom: 8px;
    }
    .score-line {
      margin-bottom: 10px;
    }
    .score-val {
      font-weight: bold;
      margin-left: 28px;
    }
    .pass-line {
      display: flex;
      align-items: center;
      gap: 36px;
      margin-bottom: 18px;
    }
    .check-group {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: bold;
    }
    .check-box {
      display: inline-flex;
      width: 22px;
      height: 22px;
      border: 1px solid #000;
      align-items: center;
      justify-content: center;
      font-weight: bold;
      font-size: 12pt;
    }
    .signatures {
      display: flex;
      justify-content: space-between;
      margin-top: 14px;
      padding: 0 24px;
    }
    .sig-col {
      text-align: center;
      width: 45%;
    }
    .sig-title {
      font-weight: bold;
      font-size: 12pt;
    }
    .sig-space {
      height: 75px;
    }
    .print-toolbar {
      position: fixed;
      top: 10px;
      right: 14px;
      display: flex;
      gap: 8px;
      z-index: 999;
    }
    .print-toolbar button {
      padding: 8px 16px;
      font-family: "Segoe UI", sans-serif;
      font-size: 13px;
      font-weight: 700;
      border-radius: 5px;
      border: none;
      cursor: pointer;
    }
    .btn-print {
      background: #005090;
      color: #fff;
    }
    .btn-close {
      background: #e2e8f0;
      color: #0f172a;
    }
    @media print {
      .print-toolbar {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <button class="btn-print" onclick="window.print()">🖨️ In / Lưu PDF</button>
    <button class="btn-close" onclick="window.close()">Đóng</button>
  </div>

  <div class="page-wrap">
    <!-- Top Official Header -->
    <div class="top-header">
      <div class="header-left">
        <div class="org-name">TRUNG TÂM GDNN ĐT &amp; SH LÁI XE SÔNG TIỀN</div>
        <div class="council-name">HỘI ĐỒNG SÁT HẠCH</div>
      </div>
      <div class="header-right">
        <div class="nation-title">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
        <div class="nation-motto">Độc lập - Tự do - Hạnh phúc</div>
      </div>
    </div>

    <!-- Main Title -->
    <div class="doc-title">BIÊN BẢN SÁT HẠCH LÝ THUYẾT</div>

    <!-- Candidate Info & 3x4 Portrait -->
    <div class="info-section">
      <div class="info-col-left">
        <div class="info-row">
          <span class="info-lbl">Họ và tên:</span>
          <span class="info-val" style="text-transform: uppercase;">${escapeHtml(record.studentName)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Ngày sinh:</span>
          <span class="info-val">${escapeHtml(record.dob || '-')}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Số định danh:</span>
          <span class="info-val">${escapeHtml(record.cccd || '-')}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Hạng:</span>
          <span class="info-val">${escapeHtml(record.rank)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Số báo danh:</span>
          <span class="info-val">${escapeHtml(record.sbd)}</span>
        </div>
      </div>

      <div class="info-col-mid">
        <div class="info-row">
          <span class="info-lbl">Khóa sát hạch:</span>
          <span class="info-val" style="text-transform: uppercase;">${escapeHtml(courseDisplay)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Ngày sát hạch:</span>
          <span class="info-val">${escapeHtml(examDate)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Thời điểm bắt đầu:</span>
          <span class="info-val">${escapeHtml(startTimeStr)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Thời điểm kết thúc:</span>
          <span class="info-val">${escapeHtml(endTimeStr)}</span>
        </div>
        <div class="info-row">
          <span class="info-lbl">Lần thi:</span>
          <span class="info-val">${attemptNo}</span>
        </div>
      </div>

      <div class="info-col-photo">
        <div class="portrait-box">${photoHtml}</div>
      </div>
    </div>

    <!-- Legend -->
    <div class="legend-line">
      <b>GHI CHÚ:</b>
      <span class="legend-item"><b>Đ:</b> Đáp án đúng.</span>
      <span class="legend-item"><b>X:</b> Ý trả lời đúng.</span>
      <span class="legend-item"><b>S:</b> Ý trả lời sai.</span>
    </div>

    <!-- Answer Matrices -->
    ${buildMatrixTableHtml(table1Items)}
    ${buildMatrixTableHtml(table2Items)}

    <!-- Conclusion -->
    <div class="conclusion-section">
      <div class="conclusion-title">Kết luận:</div>
      <div class="score-line">
        Số điểm đạt được:
        <span class="score-val">${record.correctCount} điểm</span>
        ${record.failedDueToCritical ? '<span style="margin-left:14px; font-style:italic; font-size:11pt;">(Sai câu điểm liệt)</span>' : ''}
      </div>
      <div class="pass-line">
        <span class="check-group">
          Đạt <span class="check-box">${record.passed ? 'X' : ''}</span>
        </span>
        <span class="check-group">
          Không đạt <span class="check-box">${!record.passed ? 'X' : ''}</span>
        </span>
      </div>
    </div>

    <!-- Signatures -->
    <div class="signatures">
      <div class="sig-col">
        <div class="sig-title">Sát hạch viên ký xác nhận</div>
        <div class="sig-space"></div>
      </div>
      <div class="sig-col">
        <div class="sig-title">Học viên ký xác nhận kết quả</div>
        <div class="sig-space"></div>
      </div>
    </div>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 300);
    };
  </script>
</body>
</html>`;

  const printWin = window.open('', '_blank', 'width=900,height=1000');
  if (!printWin) {
    alert('Trình duyệt đang chặn cửa sổ bật lên (Pop-up). Vui lòng cho phép mở pop-up để xuất PDF!');
    return;
  }
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}
