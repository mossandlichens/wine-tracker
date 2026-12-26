import type { Note } from '../../shared/note.ts'
import { RATINGS, starsOf, TYPES } from '../../shared/note.ts'
import { distinct, EMPTY_QUERY, searchNotes, type Query } from '../../shared/search.ts'
import type { NoteStore } from './store.ts'

export const formatDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const summary = ({ values: v }: Note) =>
  [v.tastes, v.smells, v.looks].filter(Boolean).join('. ') || v.verdictComments || v.tastingComments || v.wineComments || ''

export function NoteList({ state, query, onQuery }: { state: NoteStore['snapshot']; query: Query; onQuery: (q: Query) => void }) {
  const { notes, pending } = state
  const results = searchNotes(notes, query)
  const filters: { key: keyof Query; label: string; options: readonly string[] }[] = [
    { key: 'type', label: 'Type', options: TYPES },
    { key: 'grape', label: 'Grape', options: distinct(notes.flatMap((n) => n.grapes)) },
    { key: 'place', label: 'Place', options: distinct(notes.flatMap((n) => [n.values.country, n.values.region])) },
    { key: 'rating', label: 'Rating', options: RATINGS },
  ]
  const filtered = Object.values(query).some(Boolean)
  return (
    <div className="screen">
      <header className="top">
        <div className="row">
          <h1>Tasting notes</h1>
          <a className="link" href="#/members">Account</a>
        </div>
        <input type="search" aria-label="Search all notes" placeholder="Search, such as lemon or Spain" value={query.text}
          onChange={(e) => onQuery({ ...query, text: e.target.value })} />
        <div className="filters">
          {filters.map(({ key, label, options }) => (
            <select key={key} aria-label={label} className={query[key] ? 'on' : ''} value={query[key]} onChange={(e) => onQuery({ ...query, [key]: e.target.value })}>
              <option value="">{label}</option>
              {options.map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
        </div>
      </header>
      <main className="body list">
        {notes.length === 0
          ? <p>No tasting notes yet. Add your first one below.</p>
          : (
            <div className="row">
              <p className="quiet" role="status">
                {results.length === 0 ? 'No notes match.' : `${results.length} ${results.length === 1 ? 'note' : 'notes'}, newest first`}
              </p>
              {filtered && <button className="link" onClick={() => onQuery(EMPTY_QUERY)}>Clear search</button>}
            </div>
          )}
        <ul>
          {results.map((n) => (
            <li key={n.id}>
              <a className="card" href={`#/note/${n.id}`}>
                <span className="row"><strong>{n.values.name?.trim() || 'Needs a name'}</strong>{n.values.rating && <span className="rating" role="img" aria-label={n.values.rating}>{starsOf(n.values.rating)}</span>}</span>
                <span className="quiet">
                  {[n.values.region || n.values.country, n.values.vintage, n.values.tasted && `tasted ${formatDate(n.values.tasted)}`].filter(Boolean).join(' · ')}
                </span>
                {summary(n) && <span className="summary">{summary(n)}</span>}
                {pending.has(n.id) && <span className="waiting">Only on this device so far</span>}
              </a>
            </li>
          ))}
        </ul>
      </main>
      <footer className="bottom">
        <button className="primary" onClick={() => { location.hash = `#/note/${crypto.randomUUID()}` }}>Add a tasting note</button>
      </footer>
    </div>
  )
}
