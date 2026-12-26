import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { api, type User } from './api.ts'
import { Members } from './Members.tsx'
import { NoteForm } from './NoteForm.tsx'
import { NoteList } from './NoteList.tsx'
import { EMPTY_QUERY } from '../../shared/search.ts'
import { NoteStore } from './store.ts'

export default function App({ user, hash, onSignedOut }: { user: User; hash: string; onSignedOut: () => void }) {
  const store = useMemo(() => new NoteStore({ userId: user.id, call: api, storage: localStorage, onSignedOut }), [user.id])
  const state = useSyncExternalStore(store.subscribe, () => store.snapshot)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState(EMPTY_QUERY)

  const load = () => {
    setError('')
    store.load().then(() => setReady(true), (e) => (e.status === 401 ? onSignedOut() : setError(e.message)))
  }
  useEffect(() => {
    load()
    const send = () => void store.flush()
    const hide = () => { if (document.visibilityState === 'hidden') send() }
    store.onSplit = (oldId, copyId) => { if (location.hash === `#/note/${oldId}`) location.replace(`#/note/${copyId}`) }
    addEventListener('online', send)
    document.addEventListener('visibilitychange', hide)
    return () => {
      removeEventListener('online', send)
      document.removeEventListener('visibilitychange', hide)
      store.stop()
    }
  }, [store])

  if (!ready) {
    return (
      <main className="door">
        <h1>Wine Tracker</h1>
        <p role="status">{error || 'Loading your notes…'}</p>
        {error && <button className="primary" onClick={load}>Try again</button>}
      </main>
    )
  }
  const noteId = /^#\/note\/([0-9a-f-]{36})$/.exec(hash)?.[1]
  if (noteId) return <NoteForm key={noteId} id={noteId} store={store} state={state} />
  if (hash === '#/members') return <Members user={user} store={store} onSignedOut={onSignedOut} />
  return <NoteList state={state} query={query} onQuery={setQuery} />
}
