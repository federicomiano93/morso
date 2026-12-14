// Barcode numbers and the live camera scanner. Frames are read in memory and thrown away: no picture is
// ever saved or sent. Safari has no BarcodeDetector, so reading is done by the vendored ZXing library.

const LIB = 'vendor/zxing/index.min.js';

/** Digits of a valid product barcode (EAN-13, EAN-8, UPC-A), or null. The last digit is a checksum. */
export function parseBarcode(text) {
  const digits = String(text ?? '').replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(digits)) return null;
  const sum = [...digits.slice(0, -1)].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1)) ? digits : null;
}

/** A 12-digit UPC-A is the same product as the 13-digit code with a leading zero. */
const normal = (code) => String(code || '').padStart(13, '0');

/** A food already saved with this barcode, so the user's own corrections win and it works offline. */
export const findByBarcode = (foods, code) => (foods || []).find((f) => f && !f.deleted && f.barcode && normal(f.barcode) === normal(code)) || null;

export function createReader(ZXing) {
  const { BarcodeFormat, DecodeHintType, MultiFormatOneDReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } = ZXing;
  const hints = new Map([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  // The one-dimensional reader directly: the general one logs a warning for every frame without a code.
  const reader = new MultiFormatOneDReader(hints);
  /** Read one greyscale frame (one byte per pixel). Returns the digits or null. */
  return (grey, width, height) => {
    try {
      const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, width, height)));
      return parseBarcode(reader.decode(bitmap, hints).getText());
    } catch {
      return null; // nothing readable in this frame: normal, the next one is tried
    }
  };
}

/** RGBA canvas pixels to greyscale. */
export function toGrey(rgba) {
  const grey = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return grey;
}

/** Accept a code only when two reads in a row agree: one bad frame must not pick the wrong product. */
export function createConfirmer() {
  let last = null;
  return (code) => {
    if (!code) return null;
    const same = code === last;
    last = code;
    return same ? code : null;
  };
}

let libPromise = null;
function loadLib() {
  libPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = () => resolve(window.ZXing);
    s.onerror = () => {
      libPromise = null; // allow another try
      s.remove();
      reject(new Error('The scanner could not be loaded. Type the number instead.'));
    };
    document.head.append(s);
  });
  return libPromise;
}

function cameraMessage(err) {
  const name = err && err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Morso is not allowed to use the camera. Allow it in the iPhone settings for this app, or type the number instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Type the number instead.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy in another app. Close it and try again, or type the number instead.';
  return (err && err.message) || 'The camera did not start. Type the number instead.';
}

/**
 * Start reading from the back camera into `video`; `onCode(digits)` is called once, then the camera stops.
 * Returns a stop function that can be called at any time, also before the camera has started.
 */
export function startScanner(video, { onCode, onError, onReady = () => {} }) {
  let stopped = false;
  let stream = null;
  let timer = 0;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    if (!stream) return;
    stream.getTracks().forEach((t) => t.stop());
    if (video.srcObject === stream) video.srcObject = null; // a newer scan may already own the element
    stream = null;
  };

  (async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use the camera here. Type the number instead.');
    const [ZXing, media] = await Promise.all([
      loadLib(),
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } })
        .then((m) => { stream = m; if (stopped) stop(); return m; }),
    ]);
    if (stopped) return;
    video.srcObject = media;
    await video.play();
    if (stopped) return;
    onReady();
    const read = createReader(ZXing);
    const confirm = createConfirmer();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (stopped) return;
      const { videoWidth: vw, videoHeight: vh } = video;
      if (vw && vh) {
        // Only the middle of the picture, where the on-screen frame is, and never wider than 800 px.
        const sw = Math.round(vw * 0.9);
        const sh = Math.round(vh * 0.5);
        const scale = Math.min(1, 800 / sw);
        canvas.width = Math.round(sw * scale);
        canvas.height = Math.round(sh * scale);
        ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = confirm(read(toGrey(data), canvas.width, canvas.height));
        if (code) {
          stop();
          onCode(code);
          return;
        }
      }
      timer = setTimeout(tick, 120);
    };
    tick();
  })().catch((err) => {
    const wasStopped = stopped;
    stop();
    if (!wasStopped) onError(cameraMessage(err));
  });

  return stop;
}
