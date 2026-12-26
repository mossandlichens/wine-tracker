import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, type User } from './api.ts'
import { EmailLink, SignIn, UseLink } from './SignIn.tsx'
import './style.css'

const App = lazy(() => import('./App.tsx').catch(() => ({ default: LoadFailed })))

function LoadFailed() {
  return <Notice text="The app could not be loaded."><button className="primary" onClick={() => location.reload()}>Try again</button></Notice>
}
function Notice({ text, children }: { text: string; children?: React.ReactNode }) {
  return <main className="door"><h1>Wine Tracker</h1><p role="status">{text}</p>{children}</main>
}

function useHash(): string {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return hash
}

function Root() {
  const [user, setUser] = useState<User | null | undefined>()
  const [canEmail, setCanEmail] = useState(false)
  const [error, setError] = useState('')
  const hash = useHash()
  const link = /^#\/link\/([\w-]+)$/.exec(hash)?.[1]
  const check = () => {
    setError('')
    api<{ user: User | null; canEmail: boolean }>('GET', 'me').then((r) => { setCanEmail(r.canEmail); setUser(r.user) }, (e: Error) => setError(e.message))
  }
  useEffect(check, [])
  const enter = (u: User) => {
    if (link) history.replaceState(null, '', './#/')
    dispatchEvent(new HashChangeEvent('hashchange'))
    setUser(u)
  }

  if (link) return <UseLink key={link} token={link} onDone={enter} />
  if (error) return <Notice text={error}><button className="primary" onClick={check}>Try again</button></Notice>
  if (user === undefined) return <Notice text="Loading…" />
  if (user === null) return canEmail && (hash === '#/create-account' || hash === '#/forgot-password') ? <EmailLink key={hash} forgot={hash === '#/forgot-password'} /> : <SignIn onDone={enter} canEmail={canEmail} />
  return (
    <Suspense fallback={<Notice text="Loading…" />}>
      <App key={user.id} user={user} hash={hash} onSignedOut={() => setUser(null)} />
    </Suspense>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>)
