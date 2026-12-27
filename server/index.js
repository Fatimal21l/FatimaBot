// السيرفر: يحفظ المحادثات في SQLite ويكلم Gemini.
// المفتاح موجود هنا فقط (في ملف .env) وما يوصل للمتصفح أبداً.

import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || "127.0.0.1";
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_URL = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";

const MSG_GENERIC = "Something went wrong. Please try again.";
const MSG_BUSY = "The service is busy right now. Please try again in a moment.";
const MSG_BLOCKED = "Sorry, I can't help with that request.";
const MSG_BAD_MEDIA = "That file isn't supported. Please try a different one.";
const MSG_TOO_BIG = "That file is too large. Please try a smaller one.";
const MSG_NO_SPEECH = "I couldn't hear anything clear. Please try again.";
const MSG_LOGIN_REQUIRED = "Please log in to continue.";
const MSG_BAD_LOGIN = "Incorrect email or password.";
const MSG_EMAIL_TAKEN = "An account with this email already exists.";
const MSG_BAD_EMAIL = "Please enter a valid email address.";
const MSG_BAD_NAME = "Please enter your name.";
const MSG_BAD_PASSWORD = "Password must be at least 8 characters.";
const MSG_TOO_MANY_TRIES = "Too many attempts. Please wait a few minutes and try again.";
const MSG_TOO_FAST = "You're sending messages too fast. Please wait a moment.";

// الحدود
const MAX_BODY_TEXT = 100_000; // طلب نصي عادي
const MAX_BODY_MEDIA = 8_000_000; // طلب فيه صورة أو صوت
const MAX_IMAGE_BYTES = 5_000_000;
const MAX_AUDIO_BYTES = 3_000_000;
const SESSION_DAYS = 30;
// عدد البروكسيات الي قدام السيرفر (0 = ما فيه). خلف بروكسي واحد: TRUST_PROXY=1
const TRUST_PROXY_HOPS = Number(process.env.TRUST_PROXY) || 0;
const TRUST_PROXY = TRUST_PROXY_HOPS > 0;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AUDIO_TYPES = ["audio/wav", "audio/mp3", "audio/mpeg", "audio/ogg", "audio/aac", "audio/flac"];

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ============ الداتا بيس ============ */

const dbFile = process.env.DB_PATH || join(ROOT, "data", "chat.db");
mkdirSync(dirname(dbFile), { recursive: true });
const db = new DatabaseSync(dbFile);

db.exec(`
  CREATE TABLE IF NOT EXISTS history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL,
    prompt     TEXT NOT NULL,
    response   TEXT NOT NULL,
    image      BLOB,
    image_mime TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_history_user ON history (user_id, id);
`);

// ترقية (migration): لو عندك داتا بيس قديمة من النسخة السابقة وما فيها أعمدة الصورة،
// نضيفها بدون ما نمسح أي بيانات.
const columns = db.prepare("PRAGMA table_info(history)").all().map((c) => c.name);
if (!columns.includes("image")) db.exec("ALTER TABLE history ADD COLUMN image BLOB");
if (!columns.includes("image_mime")) db.exec("ALTER TABLE history ADD COLUMN image_mime TEXT");

/* ---- الحسابات والجلسات ---- */
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
`);
db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());

const insertUser = db.prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)");
const selectUserByEmail = db.prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?");
const insertSession = db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)");
const deleteSession = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
const selectSessionUser = db.prepare(
  `SELECT u.id, u.name, u.email, s.expires_at FROM sessions s
   JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
);
// نقل محادثات المتصفح القديمة (قبل وجود الحسابات) لحساب جديد
const claimHistory = db.prepare("UPDATE history SET user_id = ? WHERE user_id = ?");

// آخر 50 محادثة لهذا الشخص، الأحدث أول. الصورة نفسها ما نرجعها هنا (ثقيلة)، بس نقول هل فيه صورة.
const selectHistory = db.prepare(
  `SELECT id, prompt, response, image_mime IS NOT NULL AS has_image
   FROM history WHERE user_id = ? ORDER BY id DESC LIMIT 50`
);
// الصورة تنجاب لحالها، ولنفس الشخص فقط
const selectImage = db.prepare("SELECT image, image_mime FROM history WHERE id = ? AND user_id = ?");
const insertHistory = db.prepare(
  "INSERT INTO history (user_id, prompt, response, image, image_mime) VALUES (?, ?, ?, ?, ?)"
);

/* ============ Gemini ============ */

const generationConfig = { temperature: 1, topP: 0.95, topK: 64, maxOutputTokens: 8192 };

const safetySettings = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
].map((category) => ({ category, threshold: "BLOCK_MEDIUM_AND_ABOVE" }));

// parts = قائمة أجزاء الرسالة: نص، وممكن صورة أو صوت قبله
async function askGemini(parts, emptyMessage = MSG_GENERIC) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("❌ GEMINI_API_KEY is missing. Add it to the .env file and restart the server.");
    throw new UserError(503, MSG_GENERIC);
  }

  let res;
  try {
    res = await fetch(`${GEMINI_URL}/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig,
        safetySettings,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    console.error("❌ Could not reach Gemini:", err.message);
    throw new UserError(502, MSG_GENERIC);
  }

  if (!res.ok) {
    console.error(`❌ Gemini returned ${res.status}:`, (await res.text()).slice(0, 500));
    throw new UserError(res.status === 429 ? 429 : 502, res.status === 429 ? MSG_BUSY : MSG_GENERIC);
  }

  const data = await res.json();
  const answerParts = data.candidates?.[0]?.content?.parts ?? [];
  const text = answerParts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");

  if (!text.trim()) {
    const blocked = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason === "SAFETY";
    console.error("⚠️ Gemini returned no text:", JSON.stringify(data).slice(0, 300));
    throw new UserError(blocked ? 422 : 502, blocked ? MSG_BLOCKED : emptyMessage);
  }
  return text;
}

/* ============ مساعدات صغيرة ============ */

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

// نقرأ الجسم (JSON) بحد أقصى معيّن
async function readJson(req, limit = MAX_BODY_TEXT) {
  if (Number(req.headers["content-length"]) > limit) throw new UserError(413, MSG_TOO_BIG);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new UserError(413, MSG_TOO_BIG);
    chunks.push(chunk);
  }
  try {
    // ندمج القطع أول، وبعدين نحوّلها لنص مرة وحدة (عشان الحروف العربية ما تنقطع بنص)
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new UserError(400, MSG_GENERIC);
  }
}

// نتأكد إن الصورة/الصوت المرسل سليم: النوع مسموح، base64 صحيح، والحجم مناسب
function readMedia(media, allowedTypes, maxBytes) {
  if (media == null) return null;
  if (
    typeof media !== "object" ||
    !allowedTypes.includes(media.mime) ||
    typeof media.data !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(media.data)
  ) {
    throw new UserError(400, MSG_BAD_MEDIA);
  }
  const bytes = Buffer.from(media.data, "base64");
  if (bytes.length === 0) throw new UserError(400, MSG_BAD_MEDIA);
  if (bytes.length > maxBytes) throw new UserError(413, MSG_TOO_BIG);
  if (!hasRightSignature(media.mime, bytes)) throw new UserError(400, MSG_BAD_MEDIA);
  return { mime: media.mime, data: media.data, bytes };
}

// كل صورة تبدأ بـ "توقيع" معروف. نتأكد إن الملف فعلاً صورة من النوع اللي قاله المتصفح
// (عشان ما أحد يخزّن ملف غريب ويسميه صورة). الصوت يتحقق منه Gemini نفسه.
function hasRightSignature(mime, b) {
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === "image/png") return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/webp") return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  return true;
}

/* ============ تسجيل الدخول ============ */

// كلمة المرور ما نحفظها أبداً. نحفظ "بصمة" لها: salt عشوائي + scrypt (بطيء عمداً عشان يصعب التخمين).
async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return salt.toString("hex") + ":" + hash.toString("hex");
}

async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(":");
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

// نستخدمها لما الإيميل غير موجود، عشان الوقت يكون نفسه ولا أحد يعرف أي الإيميلات مسجلة
const DUMMY_HASH = await hashPassword("not-a-real-password");

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

function readCookie(req, name) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function isHttps(req) {
  return !!req.socket.encrypted || (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https");
}

function cookieHeader(req, value, maxAgeSeconds) {
  // HttpOnly: كود الصفحة (JavaScript) ما يقدر يقرأ الكوكي، فيصعب سرقته
  return `session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}` + (isHttps(req) ? "; Secure" : "");
}

// ننشئ جلسة: التوكن الحقيقي يروح للمتصفح، وفي الداتا بيس نحفظ بصمته فقط
function startSession(req, res, userId) {
  const token = randomBytes(32).toString("hex");
  insertSession.run(sha256(token), userId, Date.now() + SESSION_DAYS * 86_400_000);
  const cookie = cookieHeader(req, token, SESSION_DAYS * 86_400);
  res.setHeader("Set-Cookie", cookie);
}

// مين صاحب هذا الطلب؟ يرجع { id, name, email } أو null
function currentUser(req) {
  const token = readCookie(req, "session");
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = selectSessionUser.get(sha256(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    deleteSession.run(sha256(token));
    return null;
  }
  return { id: row.id, name: row.name, email: row.email };
}

function requireUser(req) {
  const user = currentUser(req);
  if (!user) throw new UserError(401, MSG_LOGIN_REQUIRED);
  return user;
}

// المحادثات تنحفظ باسم "acct:رقم_الحساب" في نفس عمود user_id
const ownerKey = (user) => "acct:" + user.id;

// حد للمحاولات (في الذاكرة): يحمي من تخمين كلمات المرور ومن الإرسال المفرط
const attempts = new Map();
function limit(key, max, windowMs, message) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.reset < now) {
    attempts.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  if (++entry.count > max) throw new UserError(429, message);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
}, 60_000).unref();

function clientIp(req) {
  if (TRUST_PROXY) {
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string") {
      const parts = forwarded.split(",").map((x) => x.trim()).filter(Boolean);
      const ip = parts[parts.length - TRUST_PROXY_HOPS];
      if (ip) return ip;
    }
  }
  return req.socket.remoteAddress || "unknown";
}

// الإرسال JSON فقط (يمنع فخاخ المواقع الأخرى اللي ترسل نماذج عادية باسمك)
function requireJson(req) {
  if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
    throw new UserError(415, MSG_GENERIC);
  }
}

function checkCredentials(body, { withName }) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (withName && (!name || name.length > 40)) throw new UserError(400, MSG_BAD_NAME);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError(400, MSG_BAD_EMAIL);
  if (withName && (password.length < 8 || password.length > 128)) throw new UserError(400, MSG_BAD_PASSWORD);
  if (!withName && (!password || password.length > 128)) throw new UserError(401, MSG_BAD_LOGIN);
  return { email, password, name };
}

// لو المتصفح عنده محادثات قديمة (من قبل الحسابات) ننقلها لهذا الحساب
function claimOldHistory(claimId, user) {
  if (typeof claimId === "string" && /^[a-zA-Z0-9-]{16,64}$/.test(claimId)) {
    claimHistory.run(ownerKey(user), claimId);
  }
}

/* ============ الواجهة (للتشغيل النهائي بعد npm run build) ============ */

const DIST = join(ROOT, "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon",
  ".json": "application/json", ".woff2": "font/woff2",
};

function serveFrontend(res, pathname) {
  if (!existsSync(DIST)) return send(res, 404, { error: "Not found." });
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return send(res, 400, { error: MSG_GENERIC });
  }
  let file = normalize(join(DIST, decoded));
  if (file !== DIST && !file.startsWith(DIST + sep)) file = join(DIST, "index.html"); // منع الخروج من المجلد
  if (!existsSync(file) || !statSync(file).isFile()) {
    if (extname(decoded)) return send(res, 404, { error: "Not found." }); // ملف ناقص
    file = join(DIST, "index.html"); // صفحة عادية
  }
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
}

/* ============ المسارات ============ */

const TRANSCRIBE_PROMPT =
  "Transcribe the speech in this audio exactly as spoken, in the same language(s) the speaker used. " +
  "Reply with the transcript only, with no quotes, labels or extra words. " +
  "If there is no clear speech, reply with nothing.";

const server = createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  if (isHttps(req)) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  try {
    const { pathname } = new URL(req.url, "http://localhost");

    if (req.method === "POST") requireJson(req);

    // POST /api/auth/signup  → حساب جديد
    if (pathname === "/api/auth/signup" && req.method === "POST") {
      limit("signup:" + clientIp(req), 10, 3_600_000, MSG_TOO_MANY_TRIES);
      const body = await readJson(req);
      const { name, email, password } = checkCredentials(body, { withName: true });
      if (selectUserByEmail.get(email)) throw new UserError(409, MSG_EMAIL_TAKEN);
      let user;
      try {
        const { lastInsertRowid } = insertUser.run(name, email, await hashPassword(password));
        user = { id: Number(lastInsertRowid), name, email };
      } catch {
        throw new UserError(409, MSG_EMAIL_TAKEN); // أحد سجل بنفس اللحظة
      }
      claimOldHistory(body.claimId, user);
      startSession(req, res, user.id);
      return send(res, 200, { user: { name, email } });
    }

    // POST /api/auth/login  → دخول
    if (pathname === "/api/auth/login" && req.method === "POST") {
      const body = await readJson(req);
      const { email, password } = checkCredentials(body, { withName: false });
      limit(`login:${clientIp(req)}:${email}`, 8, 600_000, MSG_TOO_MANY_TRIES);
      const row = selectUserByEmail.get(email);
      const ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
      if (!row || !ok) throw new UserError(401, MSG_BAD_LOGIN); // نفس الرسالة في الحالتين
      claimOldHistory(body.claimId, row);
      startSession(req, res, row.id);
      return send(res, 200, { user: { name: row.name, email: row.email } });
    }

    // POST /api/auth/logout  → خروج
    if (pathname === "/api/auth/logout" && req.method === "POST") {
      const token = readCookie(req, "session");
      if (token) deleteSession.run(sha256(token));
      res.setHeader("Set-Cookie", cookieHeader(req, "", 0));
      return send(res, 200, { ok: true });
    }

    // GET /api/auth/me  → مين مسجل دخول الحين؟
    if (pathname === "/api/auth/me" && req.method === "GET") {
      const user = currentUser(req);
      res.setHeader("Cache-Control", "no-store");
      return send(res, 200, { user: user ? { name: user.name, email: user.email } : null });
    }

    // GET /api/history  → محادثاتي المحفوظة
    if (pathname === "/api/history" && req.method === "GET") {
      res.setHeader("Cache-Control", "no-store");
      const rows = selectHistory.all(ownerKey(requireUser(req)));
      return send(res, 200, rows.map((r) => ({ id: r.id, prompt: r.prompt, response: r.response, hasImage: !!r.has_image })));
    }

    // GET /api/history/5/image  → صورة المحادثة رقم 5 (لصاحبها فقط)
    const imageRoute = pathname.match(/^\/api\/history\/(\d+)\/image$/);
    if (imageRoute && req.method === "GET") {
      const row = selectImage.get(Number(imageRoute[1]), ownerKey(requireUser(req)));
      if (!row?.image) throw new UserError(404, "Not found.");
      res.writeHead(200, {
        "Content-Type": row.image_mime,
        "Cache-Control": "private, max-age=86400",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      });
      return res.end(row.image);
    }

    // POST /api/chat  → أرسل سؤال (ومعه صورة اختيارياً)، احفظه، وارجع الرد
    if (pathname === "/api/chat" && req.method === "POST") {
      const user = requireUser(req);
      limit("chat:" + user.id, 30, 60_000, MSG_TOO_FAST);
      const body = await readJson(req, MAX_BODY_MEDIA);
      const image = readMedia(body.image, IMAGE_TYPES, MAX_IMAGE_BYTES);

      let prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      if (!prompt && image) prompt = "Describe this image."; // صورة بدون كتابة
      if (!prompt || prompt.length > 4000) throw new UserError(400, MSG_GENERIC);

      const parts = image
        ? [{ inlineData: { mimeType: image.mime, data: image.data } }, { text: prompt }]
        : [{ text: prompt }];
      const response = await askGemini(parts);

      const { lastInsertRowid } = insertHistory.run(
        ownerKey(user), prompt, response, image ? image.bytes : null, image ? image.mime : null
      );
      return send(res, 200, { id: Number(lastInsertRowid), response });
    }

    // POST /api/transcribe  → حوّل تسجيل صوتي إلى نص (ما نحفظه في الداتا بيس)
    if (pathname === "/api/transcribe" && req.method === "POST") {
      const user = requireUser(req);
      limit("chat:" + user.id, 30, 60_000, MSG_TOO_FAST);
      const body = await readJson(req, MAX_BODY_MEDIA);
      const audio = readMedia(body.audio, AUDIO_TYPES, MAX_AUDIO_BYTES);
      if (!audio) throw new UserError(400, MSG_BAD_MEDIA);

      const text = await askGemini(
        [{ inlineData: { mimeType: audio.mime, data: audio.data } }, { text: TRANSCRIBE_PROMPT }],
        MSG_NO_SPEECH
      );
      return send(res, 200, { text: text.trim() });
    }

    if (pathname.startsWith("/api/")) return send(res, 404, { error: "Not found." });
    return serveFrontend(res, pathname);
  } catch (err) {
    if (err instanceof UserError) return send(res, err.status, { error: err.message });
    console.error("❌ Unexpected error:", err);
    return send(res, 500, { error: MSG_GENERIC });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Server ready on http://${HOST}:${PORT}`);
  if (!process.env.GEMINI_API_KEY) console.warn("⚠️  GEMINI_API_KEY is not set. Add it to .env, then restart.");
});
