import { useEffect, useState, type FormEvent } from 'react'
import { api, type User } from './api.ts'

function useSubmit(send: (form: Record<string, string>) => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    setBusy(true)
    setError('')
    try {
      await send(form)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return { busy, error, onSubmit }
}

export function SignIn({ onDone, emailSignUp }: { onDone: (user: User) => void; emailSignUp: boolean }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => onDone((await api<{ user: User }>('POST', 'sign-in', form)).user))
  return (
    <main className="door">
      <h1>Wine Tracker</h1>
      <p>For invited members only.</p>
      <form onSubmit={onSubmit}>
        <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={200} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={200} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
      </form>
      {emailSignUp && <a className="secondary" href="#/create-account">Create account</a>}
      <p className="quiet">Forgotten your password? Ask the owner for a reset link.</p>
    </main>
  )
}

export function SignUp() {
  const [sentTo, setSentTo] = useState('')
  const { busy, error, onSubmit } = useSubmit(async ({ email }) => {
    await api('POST', 'sign-up', { email })
    setSentTo(email!)
  })
  return (
    <main className="door">
      <h1>{sentTo ? 'Check your email' : 'Create your account'}</h1>
      {sentTo ? (
        <>
          <p role="status">If {sentTo} is invited, an email with a link is on its way. Open the link to finish your account. Only the newest link works.</p>
          <p className="quiet">Nothing there? Look in the spam folder, or ask the owner to invite this address.</p>
        </>
      ) : (
        <>
          <p>For invited members only. We'll email you a link to confirm your address.</p>
          <form onSubmit={onSubmit}>
            <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={200} /></label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary" disabled={busy}>Send me the link</button>
          </form>
        </>
      )}
      <a className="link" href="#/">Back to sign in</a>
    </main>
  )
}

interface Link { kind: 'owner' | 'invite' | 'reset'; label: string; email: string | null }

export function UseLink({ token, onDone }: { token: string; onDone: (user: User) => void }) {
  const [link, setLink] = useState<Link | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api<Link>('POST', 'link', { token }).then(setLink, (e: Error) => setProblem(e.message))
  }, [token])
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    onDone((await api<{ user: User }>('POST', 'link/use', { name: 'x', email: 'x@x', ...form, token })).user)
  })
  if (!link) {
    return (
      <main className="door">
        <h1>Wine Tracker</h1>
        <p role={problem ? 'alert' : 'status'}>{problem || 'Checking your link…'}</p>
        {problem && <a className="button" href="#/">Go to sign in</a>}
      </main>
    )
  }
  const reset = link.kind === 'reset'
  return (
    <main className="door">
      <h1>{reset ? 'Choose a new password' : 'Create your account'}</h1>
      <p>{reset ? `For ${link.label}.` : 'You have been invited to Wine Tracker.'}</p>
      <form onSubmit={onSubmit}>
        {!reset && <label>Your name<input name="name" autoComplete="name" required maxLength={100} pattern=".*\S.*" defaultValue={link.kind === 'invite' ? link.label : ''} /></label>}
        {!reset && <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={200} defaultValue={link.email ?? ''} readOnly={!!link.email} /></label>}
        <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} aria-describedby="rule" /></label>
        <p id="rule" className="quiet">At least 10 characters.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{reset ? 'Save password' : 'Create account'}</button>
      </form>
    </main>
  )
}
