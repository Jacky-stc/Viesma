import {
  authApiPath,
  csrfHeader,
  isValidAccountPassword,
  normalizeAccountHandle,
  type AccountInput,
  type AccountView,
  type AuthError,
  type AuthSessionView,
  type CsrfView,
} from '@viesma/protocol'
import { useEffect, useState, type FormEvent } from 'react'
import './account.css'

const messages: Record<AuthError['error'], string> = {
  invalid_request: '無法處理這項請求，請重試。',
  invalid_username: '帳號須為 3–24 個英文字母、數字或底線。',
  invalid_password: '密碼須為 12–128 個 Unicode 字元。',
  username_taken: '這個帳號名稱已被使用。',
  invalid_credentials: '帳號或密碼不正確。',
  forbidden: '安全驗證已失效，請重試。',
  unsupported_media_type: '無法處理這項請求，請重試。',
  payload_too_large: '輸入內容過長。',
  rate_limited: '嘗試次數過多，請稍後重試。',
  auth_busy: '帳號服務忙碌中，請稍後重試。',
  auth_unavailable: '帳號服務目前無法使用，請稍後重試。',
}

type Operation = 'register' | 'login' | 'logout'
class AuthRequestError extends Error {}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${authApiPath}/${path}`, { ...options, credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as AuthError | null
    const code = body?.error
    throw new AuthRequestError(code && Object.hasOwn(messages, code) ? messages[code] : messages.auth_unavailable)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

async function mutate<T>(operation: Operation, input?: AccountInput) {
  const { csrfToken } = await request<CsrfView>('csrf')
  return request<T>(operation, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [csrfHeader]: csrfToken },
    body: JSON.stringify(input ?? {}),
  })
}

export function Account() {
  const [account, setAccount] = useState<AccountView | null>(null)
  const [restore, setRestore] = useState<'loading' | 'done' | 'failed'>('loading')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [mode, setMode] = useState<'register' | 'login'>('login')
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void request<AuthSessionView>('session', { signal: controller.signal })
      .then((session) => {
        if (controller.signal.aborted) return
        setAccount(session.account)
        setRestore('done')
      })
      .catch(() => {
        if (!controller.signal.aborted) setRestore('failed')
      })
    return () => controller.abort()
  }, [restoreAttempt])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    const input = { username: String(form.get('username') ?? ''), password: String(form.get('password') ?? '') }
    if (!normalizeAccountHandle(input.username)) return setError(messages.invalid_username)
    if (!isValidAccountPassword(input.password)) return setError(messages.invalid_password)
    if (mode === 'register' && input.password !== form.get('confirmation')) return setError('兩次輸入的密碼不一致。')

    setPending(true)
    try {
      if (mode === 'register') {
        const created = await mutate<AccountView>('register', input)
        setUsername(created.username)
        setMode('login')
        setNotice('帳號已建立，請登入。')
      } else {
        const session = await mutate<AuthSessionView>('login', input)
        setAccount(session.account)
      }
    } catch (failure) {
      setError(failure instanceof AuthRequestError ? failure.message : messages.auth_unavailable)
    } finally {
      setPending(false)
    }
  }

  async function logout() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await mutate<void>('logout')
      setAccount(null)
      setNotice('已登出。')
    } catch (failure) {
      setError(failure instanceof AuthRequestError ? failure.message : messages.auth_unavailable)
    } finally {
      setPending(false)
    }
  }

  const register = mode === 'register'
  return (
    <main className="playground account-page">
      <header className="playground-header">
        <h1>Viesma 帳號</h1>
        <a href="/">返回測試場</a>
      </header>
      {restore === 'loading' && <p role="status">正在確認登入狀態…</p>}
      {restore === 'failed' && (
        <>
          <p role="alert">{messages.auth_unavailable}</p>
          <button
            type="button"
            onClick={() => {
              setRestore('loading')
              setRestoreAttempt((attempt) => attempt + 1)
            }}
          >
            重試
          </button>
        </>
      )}
      {restore === 'done' &&
        (account ? (
          <>
            <p role="status">
              已登入 <strong>{account.username}</strong>
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() => void logout()}
            >
              {pending ? '登出中…' : '登出'}
            </button>
          </>
        ) : (
          <form
            key={mode}
            onSubmit={(event) => void submit(event)}
            aria-busy={pending}
          >
            <h2>{register ? '建立帳號' : '登入'}</h2>
            <label>
              帳號
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                readOnly={pending}
              />
            </label>
            <label>
              密碼
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                required
                readOnly={pending}
              />
            </label>
            {register && (
              <label>
                確認密碼
                <input
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  required
                  readOnly={pending}
                />
              </label>
            )}
            <div className="account-actions">
              <button
                type="submit"
                disabled={pending}
              >
                {pending ? '處理中…' : register ? '註冊' : '登入'}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setMode(register ? 'login' : 'register')
                  setError('')
                  setNotice('')
                }}
              >
                {register ? '返回登入' : '建立帳號'}
              </button>
            </div>
          </form>
        ))}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </main>
  )
}
