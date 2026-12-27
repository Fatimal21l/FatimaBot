import { AppError } from "../utils/errors";
import type { ChatItem, MediaPayload, User } from "../types";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
        res = await fetch("/api" + path, {
            ...options,
            headers: { "Content-Type": "application/json" },
        });
    } catch {
        throw new AppError("Can't reach the server. Please check your connection and try again.");
    }

    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
        // الجلسة انتهت (وما هي صفحة الدخول نفسها): نخلي التطبيق يرجّع المستخدم لصفحة الدخول
        if (res.status === 401 && !path.startsWith("/auth/")) {
            window.dispatchEvent(new Event("auth-expired"));
        }
        throw new AppError(data.error || "Something went wrong. Please try again.");
    }
    return data;
}

/* ------- الحساب ------- */

export function getMe() {
    return request<{ user: User | null }>("/auth/me");
}

export function signup(name: string, email: string, password: string) {
    return request<{ user: User }>("/auth/signup", {
        method: "POST",
        body: JSON.stringify({ name, email, password }),
    });
}

export function login(email: string, password: string) {
    return request<{ user: User }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
    });
}

export function logout() {
    return request<{ ok: boolean }>("/auth/logout", { method: "POST", body: "{}" });
}

/* ------- المحادثات ------- */

async function runChat(prompt: string, image?: MediaPayload | null) {
    const body = { prompt, image: image ? { mime: image.mime, data: image.data } : undefined };
    return request<{ id: number; response: string }>("/chat", { method: "POST", body: JSON.stringify(body) });
}

// يرجع المحادثات المحفوظة [{ id, prompt, response, hasImage }]
export function getHistory() {
    return request<ChatItem[]>("/history");
}

// يحوّل تسجيل صوتي { mime, data } إلى نص: يرجع { text }
export function transcribe(audio: MediaPayload) {
    return request<{ text: string }>("/transcribe", { method: "POST", body: JSON.stringify({ audio }) });
}

export const historyImageUrl = (id: number) => `/api/history/${id}/image`;

export default runChat;