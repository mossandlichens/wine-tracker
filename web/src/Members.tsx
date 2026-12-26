import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { exportZip, readBackup } from '../../shared/export.ts'
import { api, type User } from './api.ts'
import type { NoteStore } from './store.ts'

interface MemberList {
  members: (User & { disabled: boolean })[]
  invitations: { id: string; label: string; email: string | null; expiresAt: number }[]
}

export function Members({ user, store, onSignedOut }: { user: User; store: NoteStore; onSignedOut: () => void }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const attempt = async (work: () => Promise<void>) => {
    setMessage('')
    setError('')
    try {
      await work()
    } catch (e) {
      if ((e as { status?: number }).status === 401) onSignedOut()
      else setError((e as Error).message)
    }
  }

  const signOut = () => attempt(async () => {
    await store.flush()
    const n = store.unsaved()
    if (n && !confirm(`${n} ${n === 1 ? 'note has' : 'notes have'} not been saved to the server and will stay on this device until you sign in here again. Sign out?`)) return
    await api('POST', 'sign-out')
    onSignedOut()
  })
  const download = () => attempt(async () => {
    await store.flush()
    if (store.unsaved()) setError('Some notes are not saved to the server yet, so they are not in this export.')
    const url = URL.createObjectURL(new Blob([exportZip(await api('GET', 'backup'))], { type: 'application/zip' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `wine-tracker-${new Date().toISOString().slice(0, 10)}.zip` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  })
  const restore = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    void attempt(async () => {
      const data = readBackup(new Uint8Array(await file.arrayBuffer()))
      const { added, skipped } = await api<{ added: number; skipped: number }>('POST', 'backup', data)
      await store.load()
      setMessage(`${added} ${added === 1 ? 'note' : 'notes'} restored. ${skipped} already here and left as they are.`)
    })
  }

  return (
    <div className="screen">
      <header className="top">
        <div className="row"><a className="link" href="#/">All notes</a></div>
        <h1>Account</h1>
        <p className="quiet">{user.name} · {user.email}</p>
      </header>
      <main className="body">
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <section>
          <h2>Export and restore</h2>
          <p className="quiet">The zip file has one text file for each note, and a backup file. Choose the zip here to bring notes back.</p>
          <div className="actions">
            <button className="secondary" onClick={download}>Export as zip</button>
            <label className="secondary button">Restore from file<input className="hidden" type="file" accept=".zip,.json,application/zip,application/json" onChange={restore} /></label>
          </div>
        </section>
        {user.isOwner && <ManageMembers attempt={attempt} />}
        <section><button className="secondary" onClick={signOut}>Sign out</button></section>
      </main>
    </div>
  )
}

function ManageMembers({ attempt }: { attempt: (work: () => Promise<void>) => Promise<void> }) {
  const [list, setList] = useState<MemberList | null>(null)
  const [sentTo, setSentTo] = useState('')
  const [link, setLink] = useState<{ url: string; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const refresh = async () => setList(await api<MemberList>('GET', 'members'))
  useEffect(() => { void attempt(refresh) }, [])

  const show = (url: string, text: string) => {
    setSentTo('')
    setLink({ url, text })
    setCopied(false)
  }
  const invite = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const { name, email } = Object.fromEntries(new FormData(form)) as { name: string; email: string }
    void attempt(async () => {
      const { url } = await api<{ url?: string }>('POST', 'invitations', { name, email })
      form.reset()
      if (url) show(url, `No email was sent. Send this link to ${name} yourself. It works once, within 7 days.`)
      else {
        setLink(null)
        setSentTo(email)
      }
      await refresh()
    })
  }
  const copy = () => navigator.clipboard?.writeText(link!.url).then(() => setCopied(true), () => {})

  return (
    <section>
      <h2>Members</h2>
      <form className="add invite" onSubmit={invite}>
        <input name="name" aria-label="Name of the person to invite" placeholder="Name of the person" required maxLength={100} pattern=".*\S.*" />
        <input name="email" type="email" aria-label="Email address to invite" placeholder="Email address" autoComplete="off" required maxLength={200} />
        <button className="primary">Invite</button>
      </form>
      {sentTo && <p role="status">An invitation is on its way to {sentTo}.</p>}
      {link && (
        <div className="invite-link">
          <p>{link.text} It is only shown now.</p>
          <div className="add">
            <input readOnly aria-label="Link to send" value={link.url} onFocus={(e) => e.target.select()} />
            <button className="secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
      )}
      <ul className="people">
        {list?.members.map((m) => (
          <li key={m.id}>
            <div><strong>{m.name}</strong>{m.isOwner ? ' (owner)' : m.disabled ? ' (no access)' : ''}<div className="quiet">{m.email}</div></div>
            {!m.isOwner && (
              <div className="actions">
                {!m.disabled && <button className="link" onClick={() => attempt(async () => show((await api<{ url: string }>('POST', `members/${m.id}/reset-link`)).url, `Send this link to ${m.name} to choose a new password.`))}>Reset password</button>}
                <button className="link" onClick={() => {
                  if (!m.disabled && !confirm(`Remove access for ${m.name}? Their notes are kept in case you give it back.`)) return
                  void attempt(async () => { await api('PUT', `members/${m.id}/access`, { allowed: m.disabled }); await refresh() })
                }}>{m.disabled ? 'Give access back' : 'Remove access'}</button>
              </div>
            )}
          </li>
        ))}
        {list?.invitations.map((i) => (
          <li key={i.id}>
            <div><strong>{i.label}</strong> (invited)<div className="quiet">{i.email ?? <>Until {new Date(i.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</>}</div></div>
            <button className="link" onClick={() => attempt(async () => { await api('DELETE', `invitations/${i.id}`); await refresh() })}>Withdraw</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
