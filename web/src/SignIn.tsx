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

export function SignIn({ onDone }: { onDone: (user: User) => void }) {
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
      <p className="quiet">Forgotten your password? Ask the owner for a reset link.</p>
    </main>
  )
}

export function UseLink({ token, onDone }: { token: string; onDone: (user: User) => void }) {
  const [link, setLink] = useState<{ kind: 'owner' | 'invite' | 'reset'; label: string } | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api<{ kind: 'owner' | 'invite' | 'reset'; label: string }>('POST', 'link', { token }).then(setLink, (e: Error) => setProblem(e.message))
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
        {!reset && <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={200} /></label>}
        <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} aria-describedby="rule" /></label>
        <p id="rule" className="quiet">At least 10 characters.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{reset ? 'Save password' : 'Create account'}</button>
      </form>
    </main>
  )
}
