import { ChevronDown, FileDown, FileSpreadsheet, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useData } from '@/data/store'
import { dmy, drcr, money, todayStr } from '@/domain/format'
import { closingHistory, positionProfit, profitSummary, type PositionRow, type SummaryLine } from '@/domain/position'
import { PARTY_TYPE_LABEL, type Closing, type Currency, type PartyType } from '@/domain/types'
import { deleteClosing, saveClosing, UserError } from '@/data/actions'
import { downloadCsv, exportTablePdf } from '@/lib/export'
import { cn } from '@/lib/utils'
import { Button, Card, Field, Input, Stat } from '@/components/ui'

const KEY = 'profit-balances-rates'
const load = (): { purchase: string; transfer: string } | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null }
}
const save = (v: { purchase: string; transfer: string }) => {
  try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* private window: rates just aren't remembered */ }
}

const GROUP_LABEL: Record<PartyType, string> = { saudi_customer: 'Saudi customers', saudi_collector: 'Saudi collectors', dubai_collector: 'Dubai collectors', dubai_agent: 'Dubai agents', distributor: 'Indian distributors', operator: 'Operator cash', outside: 'Outside parties' }
const CUR_LABEL: Record<Currency, string> = { SAR: 'SAR', AED: 'AED', INR: '₹' }
const sign = (n: number) => (n < -0.005 ? '− ' : '+ ')
const sarText = (n: number) => sign(n) + money(Math.abs(n), 'SAR')

/**
 * Profit counted from balances, the way the operator checks it by hand: every party's balance
 * turned into SAR at the day's purchase and transfer rates, owed to you added, owed by you
 * taken off, then the owner's own money taken off.
 */
export default function ProfitBalances() {
  const data = useData()
  const defaults = { purchase: String(data.settings.dubaiQuote), transfer: String(data.settings.sarPerAed) }
  const [f, setF] = useState(() => load() ?? defaults)
  const set = (k: 'purchase' | 'transfer') => (e: { target: { value: string } }) => { const v = { ...f, [k]: e.target.value }; setF(v); save(v) }
  const r = { purchase: Number(f.purchase), transfer: Number(f.transfer) }
  const valid = r.purchase > 0 && r.transfer > 0
  const p = useMemo(() => (valid ? positionProfit(data, r) : null), [data, r.purchase, r.transfer, valid]) // eslint-disable-line react-hooks/exhaustive-deps

  const how = (x: PositionRow) => (x.currency === 'SAR' ? 'SAR' : x.currency === 'AED' ? `× ${f.transfer}` : `÷ 1,000 × ${p!.rate.toFixed(3)}`)

  // the steps from the balances to the profit; lines that are zero are left out (except the totals)
  const steps = p
    ? ([
        ['Total of all balances (in SAR)', p.position, 'total'],
        [`Still to pay out on ${p.openDeals} open deal${p.openDeals === 1 ? '' : 's'} (₹ + delivery charge)`, -p.toDeliver, 'less'],
        ['Capital put in (less taken back)', -p.capital, 'less'],
        ['Opening balances from the old books', -p.openings, 'less'],
        ['Balance adjustments', -p.adjustments, 'less'],
        ['Profit still in the business', p.profitLeft, 'total'],
        ['Profit already taken out', p.taken, 'less'],
        ['Profit earned', p.profit, 'net'],
      ] as const).filter(([, v, k]) => k !== 'less' || Math.abs(v) > 0.005)
    : []

  const table = () => {
    const head = ['Party', 'Type', 'Balance', 'Converted', 'SAR']
    const body = p!.groups.flatMap((g) => [
      ...g.rows.map((x) => [x.party.name, PARTY_TYPE_LABEL[g.type], `${x.currency === 'INR' ? 'Rs' : x.currency} ${drcr(x.amount)}`, how(x).replace('₹', 'Rs'), sarText(x.sar)]),
      ['', `${GROUP_LABEL[g.type]} total`, '', '', sarText(g.sar)],
    ])
    const sums = steps.map(([label, v]) => ['', label.replace('₹', 'Rs'), '', '', sarText(v)])
    return { head, body: [...body, ...sums] }
  }
  const sub = () => `${dmy(todayStr())}  ·  purchase ${f.purchase} AED per Rs 1,000  ·  transfer ${f.transfer} SAR per AED  ·  ${p!.rate.toFixed(3)} SAR per Rs 1,000`
  const summary = p ? profitSummary(p) : null
  const summaryPdf = () => sheetPdf({ date: todayStr(), purchase: r.purchase, transfer: r.transfer, rate: p!.rate, ...summary!, profitLeft: summary!.profit, taken: p!.taken, profit: p!.profit })
  const history = closingHistory(data.closings)
  const savedToday = data.closings.some((c) => c.date === todayStr())
  const close = () => {
    try {
      const c = saveClosing(r)
      toast.success(`Closing saved for ${dmy(c.date)}: profit ${money(c.profit, 'SAR')}`)
    } catch (e) {
      if (!(e instanceof UserError && e.message === 'Not saved')) toast.error((e as Error).message)
    }
  }
  const remove = (c: Closing) => {
    if (!confirm(`Delete the closing for ${dmy(c.date)}? This can't be undone.`)) return
    deleteClosing(c.date)
    toast.success('Closing deleted')
  }
  const pdf = () => {
    const t = table()
    exportTablePdf('Profit by balances (SAR)', sub(), t.head, t.body, undefined, `profit_by_balances_${todayStr()}`, [2, 3, 4]).catch((e) => toast.error('PDF failed: ' + (e as Error).message))
  }
  const csv = () => {
    const t = table()
    downloadCsv(`profit_by_balances_${todayStr()}`, [['Profit by balances (SAR)'], [sub()], t.head, ...t.body])
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Every party's balance turned into SAR at the day's rates: ₹ ÷ 1,000 × purchase rate × transfer rate, AED × transfer rate, SAR as it is. What is owed to you or held for you is added (+), what you owe is taken off (−). Each customer's own rate is already inside his balance, so every margin is counted.
      </p>

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Purchase rate" hint="AED per ₹1,000" className="w-32 shrink-0"><Input type="number" step="any" min={0} inputMode="decimal" value={f.purchase} onChange={set('purchase')} /></Field>
          <span className="pb-2.5 text-lg text-muted">×</span>
          <Field label="Transfer rate" hint="SAR per AED" className="w-32 shrink-0"><Input type="number" step="any" min={0} inputMode="decimal" value={f.transfer} onChange={set('transfer')} /></Field>
          <span className="pb-2.5 text-lg text-muted">=</span>
          <div className="pb-1.5">
            <div className="text-2xl font-bold tabular-nums">{p ? p.rate.toFixed(3) : '—'}</div>
            <div className="text-xs text-muted">SAR per ₹1,000</div>
          </div>
          <span className="flex-1" />
          <Button variant="ghost" onClick={() => { setF(defaults); save(defaults) }} title="Use the rates saved in Settings"><RotateCcw /> Settings rates</Button>
          <Button variant="primary" onClick={close} disabled={!p} title="Keep today's result so later rate changes don't change it"><Save /> {savedToday ? 'Save again (replace today)' : "Save today's closing"}</Button>
          <Button onClick={summaryPdf} disabled={!p}><FileDown /> PDF summary</Button>
          <Button onClick={pdf} disabled={!p}><FileDown /> Full list PDF</Button>
          <Button onClick={csv} disabled={!p}><FileSpreadsheet /> Excel (CSV)</Button>
        </div>
      </Card>

      {!p ? (
        <Card><p className="text-sm text-muted">Enter both rates to see the profit.</p></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Owed to you / held for you" value={<span className="text-pos">+ {money(p.owedToYou, 'SAR')}</span>} sub="Dr balances" />
            <Stat label="You owe" value={<span className="text-neg">− {money(p.youOwe, 'SAR')}</span>} sub="Cr balances" />
            <Stat label="Profit still in the business" value={<span className={p.profitLeft >= 0 ? 'text-pos' : 'text-neg'}>{money(p.profitLeft, 'SAR')}</span>} sub="after capital" />
            <Stat label="Profit earned" value={<span className={p.profit >= 0 ? 'text-pos' : 'text-neg'}>{money(p.profit, 'SAR')}</span>} sub={p.taken ? `incl. ${money(p.taken, 'SAR')} taken out` : 'none taken out yet'} />
          </div>

          <Card className="p-0 md:p-0">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-xs text-muted">
                  <th className="px-4 py-2.5 text-left font-semibold">Particular</th>
                  <th className="w-[28%] px-4 py-2.5 text-right font-semibold">Debit</th>
                  <th className="w-[28%] px-4 py-2.5 text-right font-semibold">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {summary!.lines.map((l) => (
                  <tr key={l.label}>
                    <td className="px-4 py-2">{l.label.replace('(Rs ', '(₹')}</td>
                    <td className="px-4 py-2 text-right">{l.debit ? money(l.debit, 'SAR').replace('SAR ', '') : ''}</td>
                    <td className="px-4 py-2 text-right">{l.credit ? money(l.credit, 'SAR').replace('SAR ', '') : ''}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="font-bold">
                <tr className="border-t border-border bg-surface-2"><td className="px-4 py-2.5">Total</td><td className="px-4 py-2.5 text-right">{money(summary!.debit, 'SAR').replace('SAR ', '')}</td><td className="px-4 py-2.5 text-right">{money(summary!.credit, 'SAR').replace('SAR ', '')}</td></tr>
                <tr className="border-t border-border text-base"><td className="px-4 py-3" colSpan={2}>{summary!.profit >= 0 ? 'Profit' : 'Loss'}</td><td className={cn('px-4 py-3 text-right', summary!.profit >= 0 ? 'text-pos' : 'text-neg')}>{money(Math.abs(summary!.profit), 'SAR')}</td></tr>
              </tfoot>
            </table>
            <p className="px-4 py-3 text-xs text-muted md:px-5">Owed to you or held for you is under Credit; what you owe, capital and old-book balances under Debit. Profit = Credit − Debit.{p.taken > 0.005 && <> Profit already taken out: {money(p.taken, 'SAR')}, so profit earned in all is {money(p.profit, 'SAR')}.</>}</p>
          </Card>

          <Card className="p-0 md:p-0">
            <div className="px-4 pt-4 md:px-5"><b>Daily closings</b><div className="text-xs text-muted">Saved each day; they never change when the rates change later. Change = profit made since the closing before it.</div></div>
            {history.length ? (
              <div className="overflow-x-auto">
                <table className="mt-3 w-full text-sm tabular-nums">
                  <thead><tr className="border-y border-border bg-surface-2 text-xs text-muted">
                    <th className="px-4 py-2 text-left font-semibold">Date</th>
                    <th className="px-4 py-2 text-right font-semibold">Rates</th>
                    <th className="px-4 py-2 text-right font-semibold">Profit earned</th>
                    <th className="px-4 py-2 text-right font-semibold">Change</th>
                    <th className="px-4 py-2" />
                  </tr></thead>
                  <tbody className="divide-y divide-border">
                    {history.map((c) => (
                      <tr key={c.date}>
                        <td className="px-4 py-2 font-semibold">{dmy(c.date)}</td>
                        <td className="px-4 py-2 text-right text-xs text-muted">{c.purchase} × {c.transfer} = {c.rate.toFixed(3)}</td>
                        <td className={cn('px-4 py-2 text-right font-semibold', c.profit >= 0 ? 'text-pos' : 'text-neg')}>{money(c.profit, 'SAR')}</td>
                        <td className={cn('px-4 py-2 text-right', c.change == null ? 'text-muted' : c.change >= 0 ? 'text-pos' : 'text-neg')}>{c.change == null ? 'first' : sarText(c.change)}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right">
                          <Button variant="ghost" onClick={() => sheetPdf(c)} title="PDF summary of this day"><FileDown /> PDF</Button>
                          <Button variant="ghost" onClick={() => remove(c)} title="Delete this closing"><Trash2 /></Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-4 text-sm text-muted md:px-5">No closings yet. Type the day's rates and press <b>Save today's closing</b>.</p>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {p.groups.map((g) => (
              <Card key={g.type} className="self-start p-0 md:p-0">
                <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 md:px-5 [&::-webkit-details-marker]:hidden">
                  <div><b>{GROUP_LABEL[g.type]}</b><div className="text-xs text-muted">{g.rows.length + (g.rows.length === 1 ? ' balance' : ' balances')} · tap to see</div></div>
                  <span className="flex items-center gap-2"><b className={cn('tabular-nums', g.sar >= 0 ? 'text-pos' : 'text-neg')}>{sarText(g.sar)}</b><ChevronDown className="size-4 text-muted transition group-open:rotate-180" /></span>
                </summary>
                <ul className="divide-y divide-border border-t border-border">
                  {g.rows.map((x) => (
                    <li key={x.party.id + x.currency} className="flex items-center gap-3 px-4 py-2.5 text-sm tabular-nums md:px-5">
                      <div className="min-w-0 flex-1">
                        <Link className="font-semibold text-accent" to={'/parties/' + x.party.id}>{x.party.name}</Link>
                        <div className="text-xs text-muted">{CUR_LABEL[x.currency]} {drcr(x.amount)} {x.currency !== 'SAR' && <>· {how(x)}</>}</div>
                      </div>
                      <b className={x.sar >= 0 ? 'text-pos' : 'text-neg'}>{sarText(x.sar)}</b>
                    </li>
                  ))}
                </ul>
                </details>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** The Particular / Debit / Credit sheet as a PDF, for today or a saved closing. */
function sheetPdf(c: Pick<Closing, 'date' | 'purchase' | 'transfer' | 'rate' | 'debit' | 'credit' | 'profitLeft' | 'taken' | 'profit'> & { lines: SummaryLine[] }) {
  const amt = (n: number) => (n ? n.toFixed(2) : '')
  const taken = c.taken > 0.005 ? `Profit already taken out: SAR ${c.taken.toFixed(2)}. Profit earned in all: SAR ${c.profit.toFixed(2)}.` : undefined
  const body = [
    ...c.lines.map((l) => [l.label, amt(l.debit), amt(l.credit)]),
    ['Total', amt(c.debit), amt(c.credit)],
    [c.profitLeft >= 0 ? 'Profit' : 'Loss', '', Math.abs(c.profitLeft).toFixed(2)],
    ...(taken ? [[taken, '', '']] : []),
  ]
  const last = c.lines.length
  exportTablePdf('Profit summary (SAR)', `${dmy(c.date)}  ·  ${c.purchase} x ${c.transfer} = ${c.rate.toFixed(3)} SAR per Rs 1,000  ·  AED x ${c.transfer}`, ['Particular', 'Debit', 'Credit'], body, undefined, `profit_summary_${c.date}`, [1, 2], (row) => (row === last || row === last + 1 ? [20, 20, 20] : undefined), { width: 150, headLeft: true }).catch((e) => toast.error('PDF failed: ' + (e as Error).message))
}
