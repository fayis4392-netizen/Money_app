import { beforeEach, describe, expect, it } from 'vitest'
import { capitalEntry } from '@/data/actions'
import { loadSample } from '@/data/sample'
import { getState } from '@/data/store'
import { booksCheck } from './books'
import { inrPerSar } from './pricing'
import { positionProfit, profitSummary, toSar } from './position'

describe('profit from balances (SAR)', () => {
  beforeEach(() => loadSample())

  it('converts like Sinan does: ₹ ÷ 1,000 × purchase × transfer, AED × transfer', () => {
    const sar = toSar({ purchase: 36.65, transfer: 1.0506 })
    expect(sar(100_000, 'INR')).toBeCloseTo(100 * 36.65 * 1.0506, 6) // ≈ 3,850.45
    expect(sar(10_000, 'AED')).toBeCloseTo(10_506, 6)
    expect(sar(500, 'SAR')).toBe(500)
  })

  it("agrees with the books check at today's rates", () => {
    const d = getState()
    const { dubaiQuote: q, sarPerAed: t } = d.settings
    const p = positionProfit(d, { purchase: q, transfer: t })
    expect(p.profitLeft).toBeCloseTo(booksCheck(d, 'today').booksProfit / inrPerSar(q, t), 0)
    expect(p.position).toBeCloseTo(p.owedToYou - p.youOwe, 1)
  })

  it('capital put in is not profit', () => {
    const r = { purchase: 36.65, transfer: 1.0506 }
    const before = positionProfit(getState(), r)
    const faisal = getState().parties.find((p) => p.type === 'saudi_collector')!
    capitalEntry({ kind: 'add', amount: 5000, currency: 'SAR', partyId: faisal.id, date: '2026-12-01', note: 'own money' })
    const after = positionProfit(getState(), r)
    expect(after.position - before.position).toBeCloseTo(5000, 2)
    expect(after.profit).toBeCloseTo(before.profit, 2)
  })
})

describe('profit summary (Debit / Credit)', () => {
  beforeEach(() => loadSample())
  it('Credit − Debit is the profit still in the business, customers on one line', () => {
    const p = positionProfit(getState(), { purchase: 36.65, transfer: 1.0506 })
    const s = profitSummary(p)
    expect(s.profit).toBeCloseTo(p.profitLeft, 1)
    expect(s.lines.filter((l) => l.label.startsWith('Customers (')).length).toBe(1)
    expect(s.lines.every((l) => !(l.debit && l.credit))).toBe(true)
  })
})
