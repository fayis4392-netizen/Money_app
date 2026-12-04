import { ArrowDownUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { addTransfer, editTransfer, HOLDS } from '@/data/actions'
import { useData } from '@/data/store'
import { balances } from '@/domain/derive'
import { ENTRY_LABEL, TO_EXCHANGE, TO_EXPENSE, entryKind, type EntryKind } from '@/domain/entry'
import { f3, todayStr } from '@/domain/format'
import { moveAmount } from '@/domain/transfers'
import { OPENING_CURRENCY, PARTY_TYPES, PARTY_TYPE_LABEL, TRANSFER_HELP, type Currency, type Party, type Transfer } from '@/domain/types'
import { attempt } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from '@/components/ui'
import { ExpenseForm } from '@/components/expense/ExpenseDialog'
import { ReceiptForm } from '@/components/receipt/ReceiptDialog'
import { TransferForm } from '@/components/transfer/TransferDialog'

const FORM_ID: Record<EntryKind, string> = { receipt: 'receipt-form', expense: 'expense-form', send: 'transfer-form', exchange: 'transfer-form', settle: 'transfer-form', payout: 'transfer-form', direct: 'transfer-form', move: 'transfer-form' }

const HELP: Record<EntryKind, string> = {
  receipt: 'The customer pays SAR to the Saudi collector.',
  send: TRANSFER_HELP.send,
  exchange: TRANSFER_HELP.exchange,
  settle: TRANSFER_HELP.settle,
  payout: TRANSFER_HELP.payout,
  direct: 'The Dubai collector pays ₹ to the distributor himself, out of the AED he holds.',
  move: TRANSFER_HELP.move,
  expense: 'Money spent out of what this party holds for you.',
}

/**
 * One form for every movement of money: pick who it comes from and who it goes to,
 * and the right entry (cash received, send to Dubai, outside party, expense…) follows.
 */
export function EntryDialog({ open, preset, onClose }: { open: boolean; preset?: { fromId?: string; toId?: string }; onClose: () => void }) {
  const [kind, setKind] = useState<EntryKind>()
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New entry"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form={kind ? FORM_ID[kind] : undefined} disabled={!kind}>Save</Button></>}
    >
      {open && <EntryForm key={(preset?.fromId ?? '') + (preset?.toId ?? '')} preset={preset} onKind={setKind} onDone={onClose} />}
    </Dialog>
  )
}

function EntryForm({ preset, onKind, onDone }: { preset?: { fromId?: string; toId?: string }; onKind: (k: EntryKind | undefined) => void; onDone: () => void }) {
  const data = useData()
  const active = data.parties.filter((p) => p.active)
  const byId = (id: string) => active.find((p) => p.id === id)
  const toOf = (key: string): Party | string | undefined => (key === TO_EXPENSE || key === TO_EXCHANGE ? key : byId(key))
  // a "to" is listed only when an entry goes that way from the chosen "from"
  const tosFor = (fromId: string) => {
    const from = byId(fromId)
    return from ? active.filter((p) => entryKind(from, p)) : []
  }
  const froms = active.filter((p) => tosFor(p.id).length || entryKind(p, TO_EXPENSE))
  const fix = (fromId: string, toId: string) => (entryKind(byId(fromId), toOf(toId)) ? toId : '')
  const [fromId, setFromId] = useState(() => preset?.fromId ?? '')
  const [toId, setToId] = useState(() => fix(preset?.fromId ?? '', preset?.toId ?? ''))
  const from = byId(fromId)
  const kind = entryKind(from, toOf(toId))
  // tell the dialog which form's Save to submit
  useEffect(() => onKind(kind), [kind, onKind])

  const grouped = (list: Party[]) => PARTY_TYPES.map((t) => [t, list.filter((p) => p.type === t).sort((a, b) => a.name.localeCompare(b.name))] as const).filter(([, l]) => l.length)
  const tos = tosFor(fromId)
  const canSwap = !!fromId && !!byId(toId)

  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 max-sm:grid-cols-1">
        <Field label="From (who gives)">
          <Select value={fromId} onChange={(e) => { setFromId(e.target.value); setToId(fix(e.target.value, toId)) }} autoFocus={!fromId}>
            <option value="">Choose…</option>
            {grouped(froms).map(([t, l]) => <optgroup key={t} label={PARTY_TYPE_LABEL[t]}>{l.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
          </Select>
        </Field>
        <Button className="mb-0.5 max-sm:hidden" title="Swap from and to" disabled={!canSwap} onClick={() => { const f = fromId; setFromId(toId); setToId(fix(toId, f)) }}><ArrowDownUp className="rotate-90" /></Button>
        <Field label="To (who receives)">
          <Select value={toId} onChange={(e) => setToId(e.target.value)} disabled={!fromId}>
            <option value="">{fromId ? 'Choose…' : 'Choose “From” first'}</option>
            {grouped(tos).map(([t, l]) => <optgroup key={t} label={PARTY_TYPE_LABEL[t]}>{l.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
            {from && (entryKind(from, TO_EXCHANGE) || entryKind(from, TO_EXPENSE)) && (
              <optgroup label="Other">
                {entryKind(from, TO_EXCHANGE) && <option value={TO_EXCHANGE}>Exchange SAR → AED (same collector)</option>}
                {entryKind(from, TO_EXPENSE) && <option value={TO_EXPENSE}>Expense (money spent)</option>}
              </optgroup>
            )}
          </Select>
        </Field>
      </div>

      {kind ? (
        <>
          <div className="rounded-xl bg-accent-soft px-3 py-2 text-sm">
            <b className="text-accent">{ENTRY_LABEL[kind]}</b>
            <span className="text-muted"> · {HELP[kind]}</span>
          </div>
          {kind === 'receipt' && <ReceiptForm key={fromId + toId} customer={from} collectorId={toId} fixed onDone={onDone} />}
          {kind === 'expense' && <ExpenseForm key={fromId} paidById={fromId} fixed onDone={onDone} />}
          {kind === 'move' && <MoveForm key={fromId + toId} fromId={fromId} toId={toId} onDone={onDone} />}
          {(kind === 'send' || kind === 'exchange' || kind === 'settle' || kind === 'payout' || kind === 'direct') && (
            <TransferForm key={fromId + toId} kind={kind === 'direct' ? 'payout' : kind} preset={{ fromId, toId: kind === 'exchange' ? undefined : toId }} fixed onDone={onDone} />
          )}
        </>
      ) : (
        <p className="text-sm text-muted">
          {fromId ? 'Choose who receives it. Only the people this money can go to are listed.' : 'Pick who the money comes from and who it goes to. The right kind of entry follows from that.'}
          {' '}Deals have their own <b>New deal</b> button; corrections are a <b>Balance adjustment</b> on the party's ledger.
        </p>
      )}
    </div>
  )
}

/** Money given to, or received back from, an outside party, in any currency both sides keep. */
export function MoveForm({ fromId, toId, edit, onDone }: { fromId: string; toId: string; edit?: Transfer; onDone: () => void }) {
  const data = useData()
  const from = data.parties.find((p) => p.id === fromId)
  const to = data.parties.find((p) => p.id === toId)
  const curs = from && to ? HOLDS[from.type].filter((c) => HOLDS[to.type].includes(c)) : []
  // the non-outside side decides the usual currency (a Saudi collector: SAR, a distributor: ₹)
  const usual = from?.type !== 'outside' && from ? OPENING_CURRENCY[from.type] : to ? OPENING_CURRENCY[to.type] : 'SAR'
  const [f, setF] = useState(() => ({
    date: edit?.date ?? todayStr(),
    currency: (edit?.currency ?? (curs.includes(usual) ? usual : curs[0] ?? 'SAR')) as Currency,
    amount: edit ? String(moveAmount(edit)) : '',
    note: edit?.note ?? '',
    reason: '',
  }))
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value } as typeof f)
  const held = balances(data)[fromId]?.[f.currency] ?? 0
  const mustHold = from?.type === 'saudi_collector' || from?.type === 'dubai_collector'
  const short = mustHold && Number(f.amount) > Math.max(0, held) + (edit && edit.currency === f.currency ? moveAmount(edit) : 0) + 0.0005

  return (
    <form
      id="transfer-form"
      className="grid grid-cols-2 gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        const input = { kind: 'move', fromId, toId, ...f }
        if (edit ? attempt(() => editTransfer(edit.id, input, f.reason), 'Entry updated · change logged') : attempt(() => addTransfer(input), 'Entry recorded')) onDone()
      }}
    >
      {edit && <p className="col-span-2 text-sm"><b>{from?.name}</b> → <b>{to?.name}</b> <span className="text-muted">· to change who, void this entry and make a new one</span></p>}
      <Field label="Date"><Input type="date" value={f.date} onChange={set('date')} required /></Field>
      <Field label="Currency">
        <Select value={f.currency} onChange={set('currency')} disabled={curs.length < 2}>
          {curs.map((c) => <option key={c} value={c}>{c === 'INR' ? 'INR (₹)' : c}</option>)}
        </Select>
      </Field>
      <Field label="Amount" className="col-span-2" hint={from ? `${from.name} holds ${f.currency} ${f3(held)}${from.type === 'outside' ? (held > 0 ? ' (owes you)' : held < 0 ? ' (you owe them)' : '') : ''}` : undefined}>
        <Input type="number" step="any" min={0} inputMode="decimal" value={f.amount} onChange={set('amount')} required autoFocus />
      </Field>
      {short && <p className="col-span-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-neg">{from?.name} holds only {f.currency} {f3(Math.max(0, held))}.</p>}
      <Field label="Note" className="col-span-2"><Input value={f.note} onChange={set('note')} placeholder="optional, e.g. what it was for" /></Field>
      {edit && <Field label="Reason for change" className="col-span-2"><Input value={f.reason} onChange={set('reason')} required placeholder="Kept in the edit history" /></Field>}
      <p className="col-span-2 text-xs text-muted">The outside party's ledger shows what they owe you (Dr) or what you owe them (Cr). Profit doesn't change: the money only moves.</p>
    </form>
  )
}
