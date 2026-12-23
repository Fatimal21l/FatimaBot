// الواجهة ما تكلم Gemini مباشرة. تكلم السيرفر حقنا (server/index.js)
// وهو اللي عنده المفتاح ويحفظ المحادثات في الداتا بيس.
// الدخول يتم بكوكي (session) يحطه السيرفر ويرسله المتصفح تلقائياً مع كل طلب.
import { AppError } from "../utils/errors";

async function request(path, options = {}) {
    let res;
    try {
        res = await fetch("/api" + path, {
            ...options,
            headers: { "Content-Type": "application/json" },
        });
    } catch {
        throw new AppError("Can't reach the server. Please check your connection and try again.");
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        // الجلسة انتهت (وما هي صفحة الدخول نفسها): نخلي التطبيق يرجّع المستخدم لصفحة الدخول
        if (res.status === 401 && !path.startsWith("/auth/")) {
            window.dispatchEvent(new Event("auth-expired"));
        }
        throw new AppError(data.error || "Something went wrong. Please try again.");
    }
    return data;
}

/* ---------- الحساب ---------- */

// رقم المتصفح القديم (من النسخة قبل الحسابات): نرسله مرة وحدة عشان تنتقل محادثاتك القديمة لحسابك
function oldBrowserId() {
    try {
        return localStorage.getItem("userId") || undefined;
    } catch {
        return undefined;
    }
}
function forgetOldBrowserId() {
    try {
        localStorage.removeItem("userId");
    } catch {
        /* لا شيء */
    }
}

// مين مسجل دخول؟ يرجع { user: { name, email } } أو { user: null }
export function getMe() {
    return request("/auth/me");
}

export async function signup(name, email, password) {
    const data = await request("/auth/signup", {
        method: "POST",
        body: JSON.stringify({ name, email, password, claimId: oldBrowserId() }),
    });
    forgetOldBrowserId();
    return data;
}

export async function login(email, password) {
    const data = await request("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, claimId: oldBrowserId() }),
    });
    forgetOldBrowserId();
    return data;
}

export function logout() {
    return request("/auth/logout", { method: "POST", body: "{}" });
}

/* ---------- المحادثات ---------- */

// يرسل السؤال (ومعه صورة اختيارياً) ويرجع { id, response }
async function runChat(prompt, image) {
    const body = { prompt, image: image ? { mime: image.mime, data: image.data } : undefined };
    return request("/chat", { method: "POST", body: JSON.stringify(body) });
}

// يرجع المحادثات المحفوظة [{ id, prompt, response, hasImage }]
export function getHistory() {
    return request("/history");
}

// يحوّل تسجيل صوتي { mime, data } إلى نص: يرجع { text }
export function transcribe(audio) {
    return request("/transcribe", { method: "POST", body: JSON.stringify({ audio }) });
}

// رابط صورة محادثة محفوظة. المتصفح يرسل كوكي الدخول مع الصورة، فما أحد يشوف صورك غيرك.
export const historyImageUrl = (id) => `/api/history/${id}/image`;

export default runChat;
