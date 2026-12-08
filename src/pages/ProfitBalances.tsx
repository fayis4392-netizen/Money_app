import { ChevronDown, FileDown, FileSpreadsheet, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useData } from '@/data/store'
import { dmy, drcr, money, todayStr } from '@/domain/format'
import { positionProfit, profitSummary, type PositionRow } from '@/domain/position'
import { PARTY_TYPE_LABEL, type Currency, type PartyType } from '@/domain/types'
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
  const takenNote = () => (p!.taken > 0.005 ? `Profit already taken out: SAR ${p!.taken.toFixed(2)}. Profit earned in all: SAR ${p!.profit.toFixed(2)}.` : undefined)
  const summaryPdf = () => {
    const s = summary!, amt = (n: number) => (n ? n.toFixed(2) : '')
    const body = [
      ...s.lines.map((l) => [l.label, amt(l.debit), amt(l.credit)]),
      ['Total', amt(s.debit), amt(s.credit)],
      [s.profit >= 0 ? 'Profit' : 'Loss', '', Math.abs(s.profit).toFixed(2)],
      ...(takenNote() ? [[takenNote()!, '', '']] : []),
    ]
    const last = s.lines.length
    exportTablePdf('Profit summary (SAR)', `${dmy(todayStr())}  ·  ${f.purchase} x ${f.transfer} = ${p!.rate.toFixed(3)} SAR per Rs 1,000  ·  AED x ${f.transfer}`, ['Particular', 'Debit', 'Credit'], body, undefined, `profit_summary_${todayStr()}`, [1, 2], (row) => (row === last || row === last + 1 ? [20, 20, 20] : undefined), { width: 150, headLeft: true }).catch((e) => toast.error('PDF failed: ' + (e as Error).message))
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
          <Button variant="primary" onClick={summaryPdf} disabled={!p}><FileDown /> PDF summary</Button>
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
