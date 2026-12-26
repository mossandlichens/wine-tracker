import { useId, useRef, useState } from 'react'
import { fieldsFor, SECTIONS, type Field, type Note } from '../../shared/note.ts'
import { distinct, plain } from '../../shared/search.ts'
import type { NoteStore } from './store.ts'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function NoteForm({ id, store, state }: { id: string; store: NoteStore; state: NoteStore['snapshot'] }) {
  // A new note is only stored once something has been filled in.
  const [blank] = useState<Note>(() => ({ id, rev: 0, createdAt: new Date().toISOString(), values: { tasted: today() }, grapes: [] }))
  const existing = state.notes.find((n) => n.id === id)
  const note = existing ?? blank
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const body = useRef<HTMLElement>(null)
  const { values, grapes } = note
  const section = SECTIONS[step]!

  const go = (next: number) => {
    setStep(next)
    body.current?.scrollTo(0, 0)
  }
  const set = (field: string, value: string) => store.edit(note, { values: { ...values, [field]: value }, grapes })
  const remove = async () => {
    if (!confirm(`Delete the note for ${values.name?.trim() || 'this wine'}? This cannot be undone.`)) return
    setError('')
    try {
      await store.remove(id)
      location.replace('#/')
    } catch (e) {
      setError(`The note was not deleted. ${(e as Error).message}`)
    }
  }

  const named = !!values.name?.trim()
  const status = !existing ? ''
    : !state.pending.has(id) ? 'Saved'
    : !named ? 'Add a name to save'
    : state.status === 'offline' ? 'Kept on this device'
    : state.status === 'refused' ? 'Not saved'
    : 'Saving…'

  return (
    <div className="screen">
      <header className="top form-top">
        <div className="row">
          <a className="link" href="#/">All notes</a>
          <span className={named || !existing ? 'quiet' : 'waiting'} role="status">{status}</span>
        </div>
        <h1>{values.name?.trim() || 'New tasting note'}</h1>
        <p className="quiet">{[values.region || values.country, values.vintage, values.type].filter(Boolean).join(' · ') || 'No details yet'}</p>
      </header>
      <nav aria-label="Parts of the note">
        {SECTIONS.map((s, i) => (
          <button key={s.id} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>{s.label}</button>
        ))}
      </nav>
      <main className="body" ref={body}>
        {(error || (state.status === 'refused' && state.error)) && <p className="error" role="alert">{error || state.error}</p>}
        {fieldsFor(section, values).map((f) => f.kind === 'grapes'
          ? <Grapes key={f.id} field={f} grapes={grapes} known={distinct(state.notes.flatMap((n) => n.grapes))} onChange={(g) => store.edit(note, { values, grapes: g })} />
          : <FieldInput key={f.id} field={f} value={values[f.id] ?? ''} known={f.suggest ? distinct(state.notes.map((n) => n.values[f.id])) : []} onChange={(v) => set(f.id, v)} />)}
        {step === SECTIONS.length - 1 && existing && <button className="danger" onClick={remove}>Delete this note</button>}
      </main>
      <footer className="bottom">
        {step > 0 && <button className="secondary" onClick={() => go(step - 1)}>Back</button>}
        {step < SECTIONS.length - 1
          ? <button className="primary" onClick={() => go(step + 1)}>Next: {SECTIONS[step + 1]!.label}</button>
          : <a className="primary button" href="#/">Finish note</a>}
      </footer>
    </div>
  )
}

function FieldInput({ field, value, known, onChange }: { field: Field; value: string; known: string[]; onChange: (v: string) => void }) {
  const id = useId()
  if (field.kind === 'pick') {
    const five = field.options!.includes('Medium(-)')
    return (
      <div className="field">
        <div className="label" id={id}>{field.label}</div>
        <div role="group" aria-labelledby={id} className={five ? 'picks five' : 'picks'}>
          {field.options!.map((o) => (
            <button key={o} aria-pressed={o === value} aria-label={o} onClick={() => onChange(o === value ? '' : o)}>
              {o.replace('Medium(', 'Med(')}
            </button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{field.label}</label>
      {field.kind === 'long'
        ? <textarea id={id} rows={4} maxLength={5000} placeholder={field.hint} value={value} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} type={field.kind === 'date' ? 'date' : 'text'} maxLength={300} placeholder={field.hint} value={value}
            list={known.length ? `${id}-known` : undefined} onChange={(e) => onChange(e.target.value)} />}
      {known.length > 0 && <datalist id={`${id}-known`}>{known.map((k) => <option key={k} value={k} />)}</datalist>}
    </div>
  )
}

function Grapes({ field, grapes, known, onChange }: { field: Field; grapes: string[]; known: string[]; onChange: (g: string[]) => void }) {
  const id = useId()
  const [text, setText] = useState('')
  const add = () => {
    const have = new Set(grapes.map(plain))
    const added = text.split(',').map((g) => g.trim().slice(0, 100)).filter((g) => g && !have.has(plain(g)))
    if (added.length) onChange([...grapes, ...new Set(added)].slice(0, 30))
    setText('')
  }
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{field.label}</label>
      {grapes.length > 0 && (
        <ul className="chips">
          {grapes.map((g) => <li key={g}>{g}<button aria-label={`Remove ${g}`} onClick={() => onChange(grapes.filter((x) => x !== g))}>×</button></li>)}
        </ul>
      )}
      <div className="add">
        <input id={id} type="text" placeholder={field.hint} value={text} list={`${id}-known`} enterKeyHint="done"
          onChange={(e) => setText(e.target.value)} onBlur={add}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button className="secondary" onClick={add}>Add</button>
      </div>
      <datalist id={`${id}-known`}>{known.map((k) => <option key={k} value={k} />)}</datalist>
    </div>
  )
}
