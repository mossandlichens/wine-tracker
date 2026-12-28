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

export function SignIn({ onDone, canEmail }: { onDone: (user: User) => void; canEmail: boolean }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => onDone((await api<{ user: User }>('POST', 'sign-in', form)).user))
  return (
    <main className="door">
      <h1>Wine Tracker</h1>
      <p>Write down the wines you taste, and find them again.</p>
      <form onSubmit={onSubmit}>
        <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={200} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={200} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Sign in</button>
      </form>
      {canEmail && <a className="secondary" href="#/create-account">Create account</a>}
      {canEmail ? <a className="link" href="#/forgot-password">Forgotten your password?</a> : <p className="quiet">Forgotten your password? Ask the owner for a reset link.</p>}
    </main>
  )
}

/** Asks for an email with a link, to create an account or to choose a new password. */
export function EmailLink({ forgot }: { forgot: boolean }) {
  const [sentTo, setSentTo] = useState('')
  const { busy, error, onSubmit } = useSubmit(async ({ email }) => {
    await api('POST', 'email-link', { email })
    setSentTo(email!)
  })
  return (
    <main className="door">
      <h1>{sentTo ? 'Check your email' : forgot ? 'Choose a new password' : 'Create your account'}</h1>
      {sentTo ? (
        <>
          <p role="status">An email with a link is on its way to {sentTo}. Open the link to continue. Only the newest link works.</p>
          <p className="quiet">Nothing there after a few minutes? Look in the spam folder, or check the address and try again.</p>
        </>
      ) : (
        <>
          <p>{forgot ? "We'll email you a link to choose a new password." : "We'll email you a link to confirm your address."}</p>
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

interface Link { kind: 'owner' | 'sign-up' | 'reset'; label: string }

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
  const email = link.kind === 'sign-up' ? link.label : ''
  return (
    <main className="door">
      <h1>{reset ? 'Choose a new password' : 'Create your account'}</h1>
      <p>{reset ? `For ${link.label}.` : 'One last step before your first tasting note.'}</p>
      <form onSubmit={onSubmit}>
        {!reset && <label>Your name<input name="name" autoComplete="name" required maxLength={100} pattern=".*\S.*" /></label>}
        {!reset && <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={200} defaultValue={email} readOnly={!!email} /></label>}
        <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} aria-describedby="rule" /></label>
        <p id="rule" className="quiet">At least 10 characters.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{reset ? 'Save password' : 'Create account'}</button>
      </form>
    </main>
  )
}
