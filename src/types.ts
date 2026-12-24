// الأنواع المشتركة بين الواجهة والـ API

// المستخدم المسجل دخول (السيرفر يرجع الاسم والإيميل فقط)
export interface User {
  name: string
  email: string
}

// محادثة محفوظة (سؤال + رد)
export interface ChatItem {
  id: number
  prompt: string
  response: string
  hasImage: boolean
}

// صورة أو صوت جاهز للإرسال للسيرفر (data = base64)
export interface MediaPayload {
  mime: string
  data: string
}

// صورة مرفقة قبل الإرسال: نفس الشي + رابط معاينة للعرض
export interface AttachedImage extends MediaPayload {
  preview: string
}