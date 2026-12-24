// تجهيز الصورة والصوت قبل إرسالهم للسيرفر.
import { AppError } from "./errors";
import type { AttachedImage, MediaPayload } from "../types";

/* ================= الصورة ================= */

const MAX_IMAGE_SIDE = 1280; // نصغّر الصورة الكبيرة عشان ترسل بسرعة وما تستهلك كثير

// ياخذ ملف صورة، ويرجع { mime, data (base64), preview (للعرض) }
export async function prepareImage(file: File): Promise<AttachedImage> {
  if (!file.type.startsWith("image/")) throw new AppError("Please choose an image file.");
  if (file.size > 15 * 1024 * 1024) throw new AppError("That image is too large (max 15 MB).");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AppError("Couldn't open that image. Please try a different one.");
  }

  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new AppError("Couldn't process that image. Please try a different one.");
  ctx.fillStyle = "#fff"; // خلفية بيضاء للصور الشفافة (PNG)
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  const preview = canvas.toDataURL("image/jpeg", 0.85);
  return { mime: "image/jpeg", data: preview.split(",")[1], preview };
}

/* ================= الصوت ================= */

// التسجيل الجاري: stop يوقفه، و done يرجع الصوت جاهز للإرسال
export interface Recording {
  stop: () => void;
  done: Promise<MediaPayload>;
}

// يبدأ التسجيل. يرجع { stop, done }:
//   stop()  → يوقف التسجيل
//   done    → وعد (Promise) يكتمل لما يوقف التسجيل، ويرجع { mime: "audio/wav", data }
export async function startRecording(maxSeconds = 60): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new AppError("Voice recording isn't supported in this browser.");
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    throw new AppError("Couldn't access the microphone. Please allow it in your browser settings.");
  }

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); // نطفي الميكروفون
      resolve(new Blob(chunks, { type: recorder.mimeType }));
    };
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    if (recorder.state === "recording") recorder.stop();
  };

  recorder.start();
  timer = setTimeout(stop, maxSeconds * 1000); // حد أقصى للتسجيل

  return { stop, done: stopped.then(blobToWav) };
}

// المتصفحات تسجل بصيغ مختلفة (webm/mp4)، فنحوّلها لـ WAV (16 كيلوهرتز، قناة وحدة)
// لأنها صيغة يدعمها Gemini رسمياً وحجمها صغير.
async function blobToWav(blob: Blob): Promise<MediaPayload> {
  try {
    // سفاري القديم اسمه webkitAudioContext (مو موجود في أنواع TypeScript، فنعرّفه بنفسنا)
    const AudioCtx =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    ctx.close();

    if (decoded.duration < 0.5) throw new AppError("That was too short. Please try again.");

    const rate = 16000;
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();

    const samples = (await offline.startRendering()).getChannelData(0);
    return { mime: "audio/wav", data: encodeWav(samples, rate) };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Couldn't process the recording. Please try again.");
  }
}

// يكتب ملف WAV (هيدر 44 بايت + العينات) ويرجعه كنص base64
function encodeWav(samples: Float32Array, rate: number): string {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (offset: number, text: string) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));

  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true); // حجم قطعة fmt
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // قناة وحدة
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); // 16 بت
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  const bytes = new Uint8Array(view.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}