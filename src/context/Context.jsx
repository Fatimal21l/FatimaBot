import { createContext, useEffect, useRef, useState } from "react";
import runChat, { getHistory, getMe, historyImageUrl, login as apiLogin, logout as apiLogout, signup as apiSignup } from "../config/gemini";
import { friendlyMessage } from "../utils/errors";

export const Context = createContext();

// نمنع أي كود HTML يجي داخل الرد من التنفيذ (حماية)
const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// نفس طريقتك: ** تصير خط عريض، و * تصير سطر جديد
const formatResponse = (response) => {
  let responseArray = escapeHtml(response).split("**");
  let newResponse = "";

  for (let i = 0; i < responseArray.length; i++) {
    if (i === 0 || i % 2 !== 1) {
      newResponse += responseArray[i];
    } else {
      newResponse += "<b>" + responseArray[i] + "</b>";
    }
  }

  return newResponse.split("*").join("</br>");
};

const ContextProvider = (props) => {
  const [user, setUser] = useState(null); // { name, email } أو null لو ما سجلت دخول
  const [authReady, setAuthReady] = useState(false); // خلصنا نسأل السيرفر "مين أنت؟"
  const [input, setInput] = useState("");
  const [recentPrompt, setRecentPrompt] = useState("");
  const [prevPrompts, setPrevPrompts] = useState([]);
  const [showResult, setShowResult] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resultData, setResultData] = useState("");
  const [image, setImage] = useState(null); // الصورة المرفقة قبل الإرسال { mime, data, preview }
  const [resultImage, setResultImage] = useState(null); // الصورة المعروضة مع السؤال

  const timers = useRef([]); // مؤقتات الكتابة التدريجية
  const lastRequest = useRef(0); // عشان نتجاهل الردود القديمة

  // أول ما تفتح الصفحة: نسأل السيرفر هل أنت مسجل دخول (الكوكي)
  useEffect(() => {
    getMe()
      .then((data) => setUser(data.user))
      .catch(() => {})
      .finally(() => setAuthReady(true));
  }, []);

  // الجلسة انتهت أثناء الاستخدام → نرجع لصفحة الدخول
  useEffect(() => {
    const expired = () => setUser(null);
    window.addEventListener("auth-expired", expired);
    return () => window.removeEventListener("auth-expired", expired);
  }, []);

  // كل ما تغيّر المستخدم: نجيب محادثاته من الداتا بيس (أو نفرّغ القائمة لو خرج)
  useEffect(() => {
    stopTyping();
    setPrevPrompts([]);
    setShowResult(false);
    setResultImage(null);
    setLoading(false);
    setInput("");
    setImage(null);
    if (!user) return;
    getHistory()
      .then(setPrevPrompts)
      .catch(() => {}); // لو فشل تبقى القائمة فاضية بدون إزعاج المستخدم
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const login = async (email, password) => {
    const data = await apiLogin(email, password);
    setUser(data.user);
  };
  const signup = async (name, email, password) => {
    const data = await apiSignup(name, email, password);
    setUser(data.user);
  };
  const logout = async () => {
    try {
      await apiLogout();
    } catch {
      /* حتى لو فشل، نخرجه من الواجهة */
    }
    setUser(null);
  };

  const stopTyping = () => {
    lastRequest.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const delayPara = (index, nextWord) => {
    const id = setTimeout(function () {
      setResultData((prev) => prev + nextWord);
    }, 75 * index);
    timers.current.push(id);
  };

  const newChat = () => {
    stopTyping();
    setLoading(false);
    setShowResult(false);
    setResultImage(null);
  };

  // لما تضغط على محادثة قديمة من القائمة: نعرضها من الداتا بيس بدون ما نرسل لـ Gemini
  const showSaved = (item) => {
    stopTyping();

    setRecentPrompt(item.prompt);
    setResultData(formatResponse(item.response));
    // الصورة تنجاب من السيرفر مباشرة (الكوكي يثبت إنها لك)
    setResultImage(item.hasImage ? historyImageUrl(item.id) : null);
    setLoading(false);
    setShowResult(true);
  };

  const onSent = async (prompt) => {
    const sentImage = image;
    // لو أرسلت صورة بدون كتابة، نسأل عنها سؤال عام
    const currentPrompt = (prompt || input).trim() || (sentImage ? "Describe this image." : "");
    if (!currentPrompt) return;

    stopTyping();
    const myRequest = lastRequest.current;

    setResultData("");
    setResultImage(sentImage ? sentImage.preview : null);
    setLoading(true);
    setShowResult(true);
    setRecentPrompt(currentPrompt);

    try {
      // السيرفر يرسل السؤال لـ Gemini ويحفظه في الداتا بيس
      const saved = await runChat(currentPrompt, sentImage);
      if (myRequest !== lastRequest.current) return; // المستخدم راح لمحادثة ثانية

      setPrevPrompts((prev) => [
        { id: saved.id, prompt: currentPrompt, response: saved.response, hasImage: !!sentImage },
        ...prev,
      ]);

      // نجح الإرسال: نفرّغ الخانة والصورة المرفقة
      setInput("");
      setImage(null);

      let newResponseArray = formatResponse(saved.response).split(" ");

      for (let i = 0; i < newResponseArray.length; i++) {
        const nextWord = newResponseArray[i];
        delayPara(i, nextWord + " ");
      }
    } catch (error) {
      if (myRequest !== lastRequest.current) return;
      // فشل الإرسال: نعرض رسالة مهذبة، ونخلي كتابتك وصورتك موجودين عشان تعيد المحاولة
      setResultData(escapeHtml(friendlyMessage(error)));
    }

    setLoading(false);
  };

  const contextValue = {
    user,
    authReady,
    login,
    signup,
    logout,
    prevPrompts,
    setPrevPrompts,
    onSent,
    showSaved,
    setRecentPrompt,
    recentPrompt,
    showResult,
    loading,
    resultData,
    input,
    setInput,
    newChat,
    image,
    setImage,
    resultImage,
  };

  return (
    <Context.Provider value={contextValue}>
      {props.children}
    </Context.Provider>
  );
};

export default ContextProvider;
