import {
  authApiPath,
  csrfHeader,
  isValidAccountPassword,
  normalizeAccountHandle,
  normalizeCharacterName,
  type AccountInput,
  type AccountView,
  type AuthError,
  type AuthSessionView,
  type CharacterError,
  type CharacterListView,
  type CharacterSelection,
  type CharacterSummary,
  type CsrfView,
} from '@viesma/protocol'
import { useEffect, useState, type FormEvent } from 'react'
import { Playground } from '../playground/playground'
import './account.css'
import { readPlay, savePlay, type SelectedPlay } from './play-resume'

const messages: Record<AuthError['error'] | CharacterError, string> = {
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
  AUTH_REQUIRED: '登入已失效，請重新登入。',
  INVALID_NAME: '角色名稱須為 2–12 個 Unicode 字母、數字或底線。',
  NAME_TAKEN: '這個角色名稱已被使用。',
  CHARACTER_LIMIT: '每個帳號最多可以建立三個角色。',
  CHARACTER_NOT_FOUND: '找不到可選擇的角色。',
  SESSION_IN_USE: '此帳號已有遊玩中的連線（SESSION_IN_USE）。',
  PLAY_UNAVAILABLE: '目前無法進入遊戲，請稍後重試。',
}

type Operation = 'register' | 'login' | 'logout' | 'characters' | 'characters/select' | 'play/end'
const developmentAuthFailures: Readonly<Record<string, string>> = {
  origin: '註冊或登入的網頁來源不符合本機帳號設定。請用開發終端顯示的網址開啟帳號頁。（origin）',
  'csrf-cookie': '瀏覽器沒有送出有效的 Viesma 驗證 Cookie。請允許此網站使用 Cookie。（csrf-cookie）',
  'csrf-token': '帳號伺服器拒絕了剛取得的驗證碼。請確認只執行一個本機開發服務。（csrf-token）',
}

class AuthRequestError extends Error {
  constructor(
    readonly code: keyof typeof messages,
    readonly developmentFailure?: string,
    developmentSource?: string
  ) {
    super(
      developmentFailure && Object.hasOwn(developmentAuthFailures, developmentFailure)
        ? [developmentAuthFailures[developmentFailure], developmentSource].filter(Boolean).join(' ')
        : messages[code]
    )
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${authApiPath}/${path}`, { ...options, credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error: keyof typeof messages } | null
    const code = body?.error
    const failure = code === 'forbidden' ? response.headers.get('X-Viesma-Dev-Auth-Failure') : null
    const diagnostic = failure === 'origin' ? response.headers.get('X-Viesma-Dev-Auth-Source') : null
    const source = diagnostic ? `${diagnostic}; page=${window.location.origin}` : undefined
    throw new AuthRequestError(code && Object.hasOwn(messages, code) ? code : 'auth_unavailable', failure ?? undefined, source)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

async function mutate<T>(
  operation: Operation,
  input?: AccountInput | { name: string } | { characterId: string } | { sessionEpoch: string }
) {
  async function submit() {
    const { csrfToken } = await request<CsrfView>('csrf')
    return request<T>(operation, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [csrfHeader]: csrfToken },
      body: JSON.stringify(input ?? {}),
    })
  }

  try {
    return await submit()
  } catch (failure) {
    // A forbidden request is rejected before it reaches the mutation handler.
    if (
      failure instanceof AuthRequestError &&
      failure.code === 'forbidden' &&
      (!failure.developmentFailure || failure.developmentFailure === 'csrf-token')
    )
      return submit()
    throw failure
  }
}

export function Account() {
  const [account, setAccount] = useState<AccountView | null>(null)
  const [restore, setRestore] = useState<'loading' | 'done' | 'failed'>('loading')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [mode, setMode] = useState<'register' | 'login'>('login')
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [operation, setOperation] = useState<Operation>()
  const [list, setList] = useState<CharacterListView>()
  const [listError, setListError] = useState('')
  const [listAttempt, setListAttempt] = useState(0)
  const [characterName, setCharacterName] = useState('')
  const [selected, setSelected] = useState<SelectedPlay>()
  const pending = operation !== undefined

  useEffect(() => {
    const controller = new AbortController()
    void request<AuthSessionView>('session', { signal: controller.signal })
      .then((session) => {
        if (controller.signal.aborted) return
        if (!session.account) savePlay(null)
        setAccount(session.account)
        setRestore('done')
      })
      .catch(() => {
        if (!controller.signal.aborted) setRestore('failed')
      })
    return () => controller.abort()
  }, [restoreAttempt])

  useEffect(() => {
    if (!account) return
    const controller = new AbortController()
    void request<CharacterListView>('characters', { signal: controller.signal })
      .then(async (view) => {
        if (controller.signal.aborted) return
        const saved = readPlay()
        const character = view.characters.find((item) => item.characterId === saved?.characterId)
        if (saved && character && view.playEnabled) {
          const { sessionEpoch, resume } = saved
          if (resume) setSelected({ character, selection: { sessionEpoch, resume } })
          else {
            // Refresh between selection and the first owner binding. Never replay a join ticket.
            await mutate<void>('play/end', { sessionEpoch })
            if (controller.signal.aborted) return
            savePlay(null)
          }
        } else savePlay(null)
        setList(view)
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return
        if (failure instanceof AuthRequestError && failure.code === 'AUTH_REQUIRED') {
          savePlay(null)
          setAccount(null)
          setList(undefined)
          setError(failure.message)
        } else {
          setListError(failure instanceof AuthRequestError ? failure.message : messages.auth_unavailable)
        }
      })
    return () => controller.abort()
  }, [account, listAttempt])

  function showFailure(failure: unknown) {
    if (failure instanceof AuthRequestError && failure.code === 'AUTH_REQUIRED') {
      savePlay(null)
      setSelected(undefined)
      setList(undefined)
      setAccount(null)
    }
    setError(failure instanceof AuthRequestError ? failure.message : messages.auth_unavailable)
  }

  async function createCharacter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !list) return
    if (!normalizeCharacterName(characterName)) return setError(messages.INVALID_NAME)
    setOperation('characters')
    setError('')
    try {
      const created = await mutate<CharacterSummary>('characters', { name: characterName })
      setList({ ...list, characters: [...list.characters, created] })
      setCharacterName('')
    } catch (failure) {
      showFailure(failure)
    } finally {
      setOperation(undefined)
    }
  }

  async function selectCharacter(character: CharacterSummary) {
    if (pending) return
    setOperation('characters/select')
    setError('')
    try {
      const selection = await mutate<CharacterSelection>('characters/select', { characterId: character.characterId })
      savePlay({ characterId: character.characterId, sessionEpoch: selection.sessionEpoch })
      setSelected({ character, selection })
    } catch (failure) {
      showFailure(failure)
    } finally {
      setOperation(undefined)
    }
  }

  async function endPlay(joinFailed = false) {
    if (pending || !selected) return
    setOperation('play/end')
    setError('')
    try {
      await mutate<void>('play/end', { sessionEpoch: selected.selection.sessionEpoch })
      savePlay(null)
      setSelected(undefined)
      if (joinFailed) setError('無法進入 Forest Entrance，請重新選擇角色。')
    } catch (failure) {
      showFailure(failure)
    } finally {
      setOperation(undefined)
    }
  }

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

    setOperation(mode)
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
      setOperation(undefined)
    }
  }

  async function logout() {
    if (pending) return
    setOperation('logout')
    setError('')
    try {
      await mutate<void>('logout')
      savePlay(null)
      setSelected(undefined)
      setList(undefined)
      setListError('')
      setCharacterName('')
      setAccount(null)
      setNotice('已登出。')
    } catch (failure) {
      setError(failure instanceof AuthRequestError ? failure.message : messages.auth_unavailable)
    } finally {
      setOperation(undefined)
    }
  }

  const register = mode === 'register'
  if (account && selected) {
    return (
      <Playground
        key={selected.selection.sessionEpoch}
        selected={selected}
        accountActions={
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => void endPlay()}
            >
              {operation === 'play/end' ? '正在結束遊玩…' : '返回選角'}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void logout()}
            >
              {operation === 'logout' ? '登出中…' : '登出'}
            </button>
            {error && <span role="alert">{error}</span>}
          </>
        }
        onInitialJoinFailed={() => void endPlay(true)}
      />
    )
  }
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
            <section
              aria-label="角色選擇"
              aria-busy={(!list && !listError) || pending}
            >
              {(list || listError) && <h2>角色選擇</h2>}
              {listError && (
                <>
                  <p role="alert">{listError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setListError('')
                      setListAttempt((attempt) => attempt + 1)
                    }}
                  >
                    重試
                  </button>
                </>
              )}
              {!list && !listError && <p>正在載入角色…</p>}
              {list && (
                <>
                  <ul className="character-slots">
                    {[0, 1, 2].map((slot) => {
                      const character = list.characters[slot]
                      return (
                        <li key={character?.characterId ?? slot}>
                          {character ? (
                            <>
                              <span>
                                <strong>{character.name}</strong> · Lv. {character.level} {character.className}
                              </span>
                              <button
                                type="button"
                                disabled={pending || !list.playEnabled}
                                onClick={() => void selectCharacter(character)}
                                aria-label={`選擇 ${character.name}`}
                              >
                                選擇
                              </button>
                            </>
                          ) : (
                            <span>空角色欄位</span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  {operation === 'characters/select' && <p>正在選擇角色…</p>}
                  {list.characters.length < 3 && (
                    <form onSubmit={(event) => void createCharacter(event)}>
                      <label>
                        角色名稱
                        <input
                          value={characterName}
                          onChange={(event) => setCharacterName(event.target.value)}
                          readOnly={pending}
                          required
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={pending}
                      >
                        {operation === 'characters' ? '建立中…' : '建立 Beginner'}
                      </button>
                    </form>
                  )}
                  {!list.playEnabled && <p>此伺服器目前未開放遊玩。</p>}
                </>
              )}
            </section>
            <button
              type="button"
              disabled={pending}
              onClick={() => void logout()}
            >
              {operation === 'logout' ? '登出中…' : '登出'}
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
