// أي خطأ نتعمد نعرضه للمستخدم نرميه كـ AppError (رسالته مكتوبة بشكل مهذب).
// أي خطأ ثاني غير متوقع يطلع للمستخدم رسالة عامة بدل التفاصيل التقنية.
export class AppError extends Error {}

export const friendlyMessage = (err) =>
  err instanceof AppError ? err.message : "Something went wrong. Please try again.";
