import { createContext, useContext } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { AttachedImage, ChatItem, User } from "../types";

// كل الي يشاركه التطبيق بين الصفحات: شكل "الصندوق المشترك" (Context)
export interface ContextValue {
  user: User | null;
  authReady: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  prevPrompts: ChatItem[];
  onSent: (prompt?: string) => Promise<void>;
  showSaved: (item: ChatItem) => void;
  recentPrompt: string;
  showResult: boolean;
  loading: boolean;
  resultData: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  newChat: () => void;
  image: AttachedImage | null;
  setImage: Dispatch<SetStateAction<AttachedImage | null>>;
  resultImage: string | null;
}

// القيمة الابتدائية null: ما فيه قيمة إلا داخل ContextProvider
export const Context = createContext<ContextValue | null>(null);

// بدل useContext(Context) في كل ملف: هذي الدالة تتأكد إننا داخل الـ Provider
// وترجع النوع كامل (بدون null)، فما نحتاج نفحص كل مرة.
export function useAppContext(): ContextValue {
  const value = useContext(Context);
  if (!value) throw new Error("useAppContext must be used inside <ContextProvider>");
  return value;
}