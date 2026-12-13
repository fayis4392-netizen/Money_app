import type { AppData } from '@/data/store'
import { balances } from './derive'
import { round2, round3 } from './pricing'
import { OPENING_CURRENCY, PARTY_TYPES, adjustAmount, type Currency, type Party, type PartyType } from './types'

/** The two rates profit is counted at: AED per ₹1,000 (purchase) and SAR per AED (transfer). */
export interface PositionRates {
  purchase: number
  transfer: number
}

/** SAR for one ₹1,000: purchase × transfer (e.g. 36.65 × 1.0506 = 38.50). */
export const sarPer1000 = (r: PositionRates) => r.purchase * r.transfer

/** SAR value of an amount: ₹ ÷ 1,000 × purchase × transfer, AED × transfer, SAR as it is. */
export const toSar = (r: PositionRates) => (amount: number, c: Currency) => (c === 'SAR' ? amount : c === 'AED' ? amount * r.transfer : (amount / 1000) * sarPer1000(r))

export interface PositionRow { party: Party; currency: Currency; amount: number; sar: number }

/**
 * Profit from balances, in SAR: every party's balance turned into SAR at the rates given,
 * what is owed to you or held for you (Dr) added, what you owe (Cr) taken off.
 * From that, the owner's own money is taken off (capital put in, opening balances from the
 * old books, balance adjustments) and the ₹ still to pay out on open deals, leaving the profit
 * still in the business; adding back profit already taken gives the profit earned.
 */
export function positionProfit(d: AppData, r: PositionRates) {
  const sar = toSar(r)
  const bal = balances(d)
  const rows: PositionRow[] = []
  for (const p of d.parties)
    for (const c of ['SAR', 'AED', 'INR'] as Currency[]) {
      const amount = bal[p.id]?.[c] ?? 0
      if (Math.abs(amount) > 0.0005) rows.push({ party: p, currency: c, amount: round3(amount), sar: round2(sar(amount, c)) })
    }
  const groups = PARTY_TYPES.map((type: PartyType) => {
    const list = rows.filter((x) => x.party.type === type).sort((a, b) => b.sar - a.sar)
    return { type, rows: list, sar: round2(list.reduce((t, x) => t + x.sar, 0)) }
  }).filter((g) => g.rows.length)

  const position = rows.reduce((t, x) => t + x.sar, 0)
  const owedToYou = rows.reduce((t, x) => t + Math.max(0, x.sar), 0)
  const youOwe = rows.reduce((t, x) => t + Math.max(0, -x.sar), 0)

  // deals not yet paid out: the customer already owes the SAR, but the ₹ (and delivery fee) is still to go
  const open = d.deals.filter((x) => x.status !== 'cancelled' && x.status !== 'completed')
  const toDeliver = sar(open.reduce((t, x) => t + x.inrPayout + (x.distributorId ? x.distributorFeeInr : 0), 0), 'INR')

  let capital = 0, adjustments = 0, taken = 0
  for (const c of d.capital) {
    if (c.kind === 'add') capital += sar(c.amount, c.currency)
    if (c.kind === 'withdraw') capital -= sar(c.amount, c.currency)
    if (c.kind === 'drawings') taken += sar(c.amount, c.currency)
    if (c.kind === 'adjust') adjustments += sar(adjustAmount(c), c.currency)
  }
  const openings = d.parties.reduce((t, p) => t + (p.opening ? sar(p.opening.amount, OPENING_CURRENCY[p.type]) : 0), 0)
  const profitLeft = position - toDeliver - capital - openings - adjustments

  return {
    rate: round3(sarPer1000(r)),
    groups,
    owedToYou: round2(owedToYou),
    youOwe: round2(youOwe),
    position: round2(position),
    toDeliver: round2(toDeliver),
    openDeals: open.length,
    capital: round2(capital),
    openings: round2(openings),
    adjustments: round2(adjustments),
    /** profit still in the business */
    profitLeft: round2(profitLeft),
    taken: round2(taken),
    /** profit earned: still in the business plus already taken */
    profit: round2(profitLeft + taken),
  }
}

export interface SummaryLine { label: string; debit: number; credit: number }

/**
 * The profit summary laid out like the operator's own sheet: what is owed to you or held for
 * you under CREDIT; what you owe, capital and the old books' balances under DEBIT.
 * Customers are one line (and those who paid in advance another); everyone else has their own.
 * Profit = Credit total − Debit total = profit still in the business.
 */
export function profitSummary(p: ReturnType<typeof positionProfit>) {
  const lines: SummaryLine[] = []
  const side = (label: string, sar: number) => { if (Math.abs(sar) > 0.005) lines.push({ label, debit: sar < 0 ? round2(-sar) : 0, credit: sar > 0 ? round2(sar) : 0 }) }
  const customers = p.groups.find((g) => g.type === 'saudi_customer')?.rows ?? []
  const owing = customers.filter((x) => x.sar > 0), advance = customers.filter((x) => x.sar < 0)
  side(`Customers (${owing.length})`, owing.reduce((t, x) => t + x.sar, 0))
  side(`Customer advances (${advance.length})`, advance.reduce((t, x) => t + x.sar, 0))
  for (const g of p.groups) if (g.type !== 'saudi_customer') for (const x of g.rows) side(x.party.name + (x.currency === 'SAR' ? '' : ` (${x.currency === 'INR' ? 'Rs' : x.currency} ${Math.abs(x.amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })})`), x.sar)
  side(`To pay out on open deals (${p.openDeals})`, -p.toDeliver)
  side('Capital', -p.capital)
  side('Opening balances (old books)', -p.openings)
  side('Balance adjustments', -p.adjustments)
  const debit = round2(lines.reduce((t, l) => t + l.debit, 0)), credit = round2(lines.reduce((t, l) => t + l.credit, 0))
  return { lines, debit, credit, profit: round2(credit - debit) }
}

/** Saved closings, newest first, each with the profit made since the closing before it. */
export function closingHistory<T extends { date: string; profit: number }>(cs: T[]): (T & { change?: number })[] {
  const asc = [...cs].sort((a, b) => a.date.localeCompare(b.date))
  return asc.map((c, i) => ({ ...c, change: i ? round2(c.profit - asc[i - 1].profit) : undefined })).reverse()
}
