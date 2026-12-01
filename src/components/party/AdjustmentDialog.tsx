import { useState } from 'react'
import { addAdjustment, editAdjustment, HOLDS } from '@/data/actions'
import { useData } from '@/data/store'
import { balances } from '@/domain/derive'
import { drcr, todayStr } from '@/domain/format'
import type { CapitalEntry, Currency, Party } from '@/domain/types'
import { attempt, cn } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from '@/components/ui'

/** Add or edit a balance adjustment on a party's ledger (the other side goes to the owner's account). */
export function AdjustmentDialog({ open, party, edit, onClose }: { open: boolean; party: Party; edit?: CapitalEntry; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={edit ? `Edit ${edit.entryNo} · balance adjustment` : 'Balance adjustment'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="adjust-form">{edit ? 'Save changes' : 'Save'}</Button></>}
    >
      {open && <AdjustmentForm party={party} edit={edit} onDone={onClose} />}
    </Dialog>
  )
}

function AdjustmentForm({ party: p, edit, onDone }: { party: Party; edit?: CapitalEntry; onDone: () => void }) {
  const data = useData()
  const holds = HOLDS[p.type]
  const [f, setF] = useState({
    date: edit?.date ?? todayStr(),
    currency: (edit?.currency ?? holds[0]) as Currency,
    side: edit?.side ?? ('' as '' | 'dr' | 'cr'),
    amount: edit ? String(edit.amount) : '',
    note: edit?.note ?? '',
    reason: '',
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value } as typeof f)
  // the balance without this entry (when editing), so "after" shows the real result
  const own = edit && !edit.voided && edit.currency === f.currency ? (edit.side === 'cr' ? -edit.amount : edit.amount) : 0
  const now = (balances(data)[p.id]?.[f.currency] ?? 0) - own
  const amt = Number(f.amount) || 0
  const after = now + (f.side === 'cr' ? -amt : f.side === 'dr' ? amt : 0)
  const zero = () => setF({ ...f, amount: String(Math.abs(Math.round(now * 1000) / 1000)), side: now < 0 ? 'dr' : 'cr' })
  const tone = (v: number) => (v > 0.0005 ? 'text-pos' : v < -0.0005 ? 'text-neg' : '')

  return (
    <form
      id="adjust-form"
      className="grid grid-cols-2 gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const input = { ...f, partyId: p.id }
        if (edit ? attempt(() => editAdjustment(edit.id, input, f.reason), 'Adjustment updated · change logged') : attempt(() => addAdjustment(input), 'Balance adjustment recorded')) onDone()
      }}
    >
      <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm tabular-nums">
        <span className="text-muted">{p.name} balance now: <b className={tone(now)}>{f.currency} {drcr(now)}</b></span>
        {Math.abs(now) > 0.0005 && <Button size="sm" onClick={zero}>Bring to zero</Button>}
      </div>
      <Field label="Date"><Input type="date" value={f.date} onChange={set('date')} required /></Field>
      {holds.length > 1 ? (
        <Field label="Ledger"><Select value={f.currency} onChange={set('currency')}>{holds.map((c) => <option key={c} value={c}>{c} ledger</option>)}</Select></Field>
      ) : <Field label="Ledger"><Input value={`${f.currency} ledger`} disabled /></Field>}
      <Field label="Amount"><Input type="number" step="any" min={0} inputMode="decimal" value={f.amount} onChange={set('amount')} required autoFocus /></Field>
      <Field label="Side">
        <div className="inline-flex w-full rounded-lg bg-surface-2 p-0.5 text-sm" role="group" aria-label="Side">
          {(['dr', 'cr'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={f.side === s} onClick={() => setF({ ...f, side: s })} className={cn('flex-1 rounded-md px-3 py-1.5 font-semibold text-muted', f.side === s && 'bg-surface text-fg shadow-sm')}>
              {s === 'dr' ? <><span className="text-pos">+</span> Dr</> : <><span className="text-neg">−</span> Cr</>}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Reason" className="col-span-2"><Input value={f.note} onChange={set('note')} required placeholder="e.g. settled outside the app" /></Field>
      {edit && <Field label="Reason for change" className="col-span-2"><Input value={f.reason} onChange={set('reason')} required placeholder="Kept in the edit history" /></Field>}
      {f.side && amt > 0 && <p className="col-span-2 text-sm tabular-nums">Balance after: <b className={tone(after)}>{f.currency} {drcr(after)}</b></p>}
      <p className="col-span-2 text-xs text-muted">A dated line on this ledger; earlier entries and statements don't change. The other side goes to the Owner's account as a balance adjustment, so profit stays the same.</p>
    </form>
  )
}
