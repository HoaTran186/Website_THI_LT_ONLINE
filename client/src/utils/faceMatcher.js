import * as faceapi from '@vladmandic/face-api';

let modelsLoadPromise = null;

// Load SSD MobileNet v1 + 68 Landmarks + ResNet-34 Face Recognition models from /models
export function loadFaceModels() {
  if (!modelsLoadPromise) {
    modelsLoadPromise = Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models')
    ]).catch((err) => {
      modelsLoadPromise = null;
      throw err;
    });
  }
  return modelsLoadPromise;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải dữ liệu hình ảnh để so khớp!'));
    img.src = src;
  });
}

/**
 * Calibrated Euclidean distance -> Similarity Percentage (0..100%)
 * ResNet-34 128-D descriptors:
 *  - d = 0.00 -> 100%
 *  - d = 0.35 -> 87% (same person, clear lighting)
 *  - d = 0.50 -> 75% (same person, ID photo vs webcam)
 *  - d = 0.55 -> 70% (exact 70% pass cutoff)
 *  - d = 0.60 -> 65% (different person -> FAIL)
 *  - d = 0.75 -> 46% (different person -> FAIL)
 */
export function distanceToSimilarityPercent(distance) {
  const ratio = distance / 1.05;
  const raw = (1 - Math.pow(ratio, 1.85)) * 100;
  return Math.round(Math.max(0, Math.min(100, raw)));
}

/**
 * Compare captured selfie (from PC webcam or Phone QR) against BC1 portrait photo.
 * Passes ONLY if similarity >= minScore (default 70%).
 */
export async function compareFaceWithBC1(bc1PhotoDataUrl, capturedPhotoDataUrl, minScore = 70) {
  if (!bc1PhotoDataUrl) {
    return {
      matched: false,
      score: 0,
      minScore,
      error: 'Hồ sơ BC1 của học viên này không có ảnh chân dung để đối chiếu!'
    };
  }
  if (!capturedPhotoDataUrl) {
    return {
      matched: false,
      score: 0,
      minScore,
      error: 'Chưa có ảnh chụp khuôn mặt thí sinh!'
    };
  }

  await loadFaceModels();

  const [bc1Img, capturedImg] = await Promise.all([
    loadImageElement(bc1PhotoDataUrl),
    loadImageElement(capturedPhotoDataUrl)
  ]);

  const detectorOpts = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 });

  // Detect all faces in captured photo (reject 0 faces or >= 2 faces)
  const capDetections = await faceapi
    .detectAllFaces(capturedImg, detectorOpts)
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (!capDetections || capDetections.length === 0) {
    return {
      matched: false,
      score: 0,
      minScore,
      error: 'Không phát hiện khuôn mặt trong ảnh vừa chụp! Hãy nhìn thẳng camera ở nơi đủ ánh sáng và chụp lại.'
    };
  }

  if (capDetections.length > 1) {
    return {
      matched: false,
      score: 0,
      minScore,
      error: `Phát hiện ${capDetections.length} khuôn mặt trong khung hình! Chỉ được phép có 1 thí sinh khi xác thực.`
    };
  }

  // Detect face in original BC1 3x4 portrait
  const bc1Detection = await faceapi
    .detectSingleFace(bc1Img, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!bc1Detection) {
    return {
      matched: false,
      score: 0,
      minScore,
      error: 'Không nhận diện được khuôn mặt trên ảnh gốc trong file BC1! Vui lòng liên hệ quản trị viên.'
    };
  }

  const distance = faceapi.euclideanDistance(bc1Detection.descriptor, capDetections[0].descriptor);
  const score = distanceToSimilarityPercent(distance);
  const matched = score >= minScore;

  return {
    matched,
    score,
    distance: Number(distance.toFixed(3)),
    minScore,
    error: matched
      ? ''
      : `Khuôn mặt không khớp với ảnh BC1 (Độ khớp: ${score}% — Yêu cầu tối thiểu ${minScore}%). Không được phép vào thi!`
  };
}
