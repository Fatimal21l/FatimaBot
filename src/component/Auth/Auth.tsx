import { useState } from 'react'
import type { FormEvent } from 'react'
import './Auth.css'
import { useAppContext } from '../../context/AppContext'
import { friendlyMessage } from '../../utils/errors'

// صفحة الدخول وإنشاء الحساب (نفس الصفحة، زر يبدّل بينهم)
const Auth = () => {
  const { login, signup } = useAppContext()

  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const isSignup = mode === 'signup'

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (isSignup) await signup(name, email, password)
      else await login(email, password)
    } catch (err) {
      setError(friendlyMessage(err))
      setBusy(false)
    }
    // لو نجح: التطبيق يبدّل الصفحة تلقائياً، فما نحتاج نسوي شي هنا
  }

  const switchMode = () => {
    setMode(isSignup ? 'login' : 'signup')
    setError('')
    setPassword('')
  }

  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <p className="auth-brand">FatemaBot</p>
        <h1 className="auth-title">
          <span>{isSignup ? 'Create your account' : 'Welcome back'}</span>
        </h1>
        <p className="auth-sub">
          {isSignup ? 'Sign up to save your chats.' : 'Log in to continue.'}
        </p>

        {isSignup && (
          <input
            type="text"
            placeholder="Name"
            autoComplete="name"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        <input
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          type="password"
          placeholder="Password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {error && <p className="auth-error">{error}</p>}

        <button type="submit" disabled={busy}>
          {busy ? 'Please wait...' : isSignup ? 'Sign up' : 'Log in'}
        </button>

        <p className="auth-switch">
          {isSignup ? 'Already have an account?' : "Don't have an account?"}{' '}
          <span onClick={switchMode}>{isSignup ? 'Log in' : 'Sign up'}</span>
        </p>
      </form>
    </div>
  )
}

export default Auth