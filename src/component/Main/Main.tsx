import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import './Main.css'
import assets from '../../assets/assets'
import { useAppContext } from '../../context/AppContext'
import { transcribe } from '../../config/gemini'
import { friendlyMessage } from '../../utils/errors'
import { prepareImage, startRecording } from '../../utils/media'
import type { Recording } from '../../utils/media'

type VoiceState = 'idle' | 'recording' | 'transcribing'

const Main = () => {
  const {
    onSent,
    recentPrompt,
    showResult,
    loading,
    resultData,
    setInput,
    input,
    image,
    setImage,
    resultImage,
    user,
    logout,
  } = useAppContext()

  const fileRef = useRef<HTMLInputElement>(null) // خانة اختيار الملف المخفية
  const recorder = useRef<Recording | null>(null) // التسجيل الجاري
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [voice, setVoice] = useState<VoiceState>('idle')
  const [notice, setNotice] = useState('') // رسالة صغيرة فوق خانة الكتابة
  const [menuOpen, setMenuOpen] = useState(false) // قائمة الحساب (اسمك + تسجيل الخروج)

  const showNotice = (text: string) => {
    setNotice(text)
    clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(''), 5000)
  }

  // اختيار صورة
  const onPickImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // عشان تقدر تختار نفس الصورة مرة ثانية
    if (!file) return
    try {
      setImage(await prepareImage(file))
    } catch (err) {
      showNotice(friendlyMessage(err))
    }
  }

  // الميكروفون: ضغطة تبدأ التسجيل، وضغطة ثانية توقفه ويتحول الكلام لنص في الخانة
  const onMic = async () => {
    if (voice === 'transcribing') return
    if (voice === 'recording') {
      recorder.current?.stop()
      return
    }
    try {
      const rec = await startRecording()
      recorder.current = rec
      setVoice('recording')
      const audio = await rec.done // يكتمل لما توقف التسجيل
      setVoice('transcribing')
      const { text } = await transcribe(audio)
      setInput((prev) => (prev ? prev + ' ' : '') + text)
    } catch (err) {
      showNotice(friendlyMessage(err))
    }
    recorder.current = null
    setVoice('idle')
  }

  const placeholder =
    voice === 'recording'
      ? 'Listening... tap the mic to stop'
      : voice === 'transcribing'
        ? 'Transcribing...'
        : 'Enter a prompt here.'

  // App يعرض هذا الملف فقط لو فيه مستخدم، بس TypeScript ما يعرف، فنتأكد هنا
  if (!user) return null

  return (
    <div className="main">
      <div className="nav">
        <p>Gemini</p>
        <div className="account">
          <img src={ assets.chatBot} alt="Account" onClick={() => setMenuOpen((v) => !v)} />
          {menuOpen && (
            <div className="account-menu">
              <p className="account-name">{user.name}</p>
              <p className="account-email">{user.email}</p>
              <button type="button" onClick={logout}>Log out</button>
            </div>
          )}
        </div>
      </div>

      <div className="main-container">
        {!showResult ? (
          <>
            <div className="greet">
              <p>
                <span>Hello, {user.name}.</span>
              </p>
              <p>How can I help you today?</p>
            </div>

            <div className="cards">
              <div className="card">
                <p>Suggest beautiful places to see on an upcoming road trip</p>
                <img src={assets.compass_icon} alt="Compass" />
              </div>

              <div className="card">
                <p>Briefly summarize this concept: urban planning</p>
                <img src={assets.bulb_icon} alt="Bulb" />
              </div>

              <div className="card">
                <p>
                  Brainstorm team bonding activities for our work retreat
                </p>
                <img src={assets.message_icon} alt="Message" />
              </div>

              <div className="card">
                <p>Improve the readability of the following code</p>
                <img src={assets.code_icon} alt="Code" />
              </div>
            </div>
          </>
        ) : (
          <div className="result">
            <div className="result-title">
              <img src={assets.chatBot} alt="User" />
              <p>{recentPrompt}</p>
            </div>

            {resultImage && (
              <img className="result-image" src={resultImage} alt="Attached" />
            )}

            <div className="result-data">
              <img src={assets.gemini_icon} alt="Gemini" />

              {loading ? (
                <div className="loader">
                  <hr />
                  <hr />
                  <hr />
                </div>
              ) : (
                <p dangerouslySetInnerHTML={{ __html: resultData }}></p>
              )}
            </div>
          </div>
        )}

        <div className="main-bottom">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={onPickImage}
          />

          {image && (
            <div className="attach-preview">
              <img src={image.preview} alt="Attached" />
              <button type="button" aria-label="Remove image" onClick={() => setImage(null)}>
                ×
              </button>
            </div>
          )}

          {notice && <p className="notice">{notice}</p>}

          <div className="search-box">
            <input
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && voice === 'idle' && onSent(input)}
              value={input}
              disabled={voice === 'transcribing'}
              type="text"
              placeholder={placeholder}
            />

            <div className="search-icons">
              <img
                onClick={() => fileRef.current?.click()}
                src={assets.gallery_icon}
                alt="Gallery"
                title="Attach an image"
              />
              <img
                onClick={onMic}
                className={voice === 'idle' ? undefined : voice}
                src={assets.mic_icon}
                alt="Mic"
                title="Voice input"
              />

              <img
                onClick={() => voice === 'idle' && onSent(input)}
                src={assets.send_icon}
                alt="Send"
              />
            </div>
          </div>

          <p className="bottom-info">
            Gemini may display inaccurate info, including false news and images.
          </p>
        </div>
      </div>
    </div>
  )
}

export default Main