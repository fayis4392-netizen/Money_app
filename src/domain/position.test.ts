import { beforeEach, describe, expect, it } from 'vitest'
import { capitalEntry, deleteClosing, saveClosing } from '@/data/actions'
import { loadSample } from '@/data/sample'
import { loadSinanSheet, SINAN_SHEET_RATES } from '@/data/sinanSheet'
import { getState, normalize } from '@/data/store'
import { booksCheck } from './books'
import { inrPerSar } from './pricing'
import { closingHistory, positionProfit, profitSummary, toSar } from './position'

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

describe('daily closings', () => {
  beforeEach(() => loadSample())

  it('keeps the day\'s result even when the rates change later', () => {
    const r = { purchase: 36.27, transfer: 1.053 }
    const c = saveClosing(r)
    expect(Math.abs(c.profit - positionProfit(getState(), r).profit)).toBeLessThan(0.02) // the sheet rounds each line to the halala
    expect(c.profitLeft).toBeCloseTo(c.credit - c.debit, 2)
    positionProfit(getState(), { purchase: 37, transfer: 1.06 }) // looking at other rates changes nothing saved
    expect(getState().closings).toEqual([c])
  })

  it('saving again the same day replaces it; delete removes it', () => {
    saveClosing({ purchase: 36.27, transfer: 1.053 })
    const c = saveClosing({ purchase: 36.5, transfer: 1.05 })
    expect(getState().closings).toHaveLength(1)
    expect(getState().closings[0].purchase).toBe(36.5)
    deleteClosing(c.date)
    expect(getState().closings).toHaveLength(0)
  })

  it('rejects a transfer rate typed the wrong way round', () => {
    expect(() => saveClosing({ purchase: 36.27, transfer: 0.95 })).toThrow()
  })

  it('books saved before closings existed load unchanged, with no closings', () => {
    const old = structuredClone(getState()) as Partial<ReturnType<typeof getState>>
    delete old.closings
    const d = normalize(old)
    expect(d.closings).toEqual([])
    expect(d.parties).toEqual(old.parties)
    expect(d.deals).toEqual(old.deals)
    expect(d.capital).toEqual(old.capital)
  })

  it('change = profit since the closing before', () => {
    const h = closingHistory([{ date: '2026-12-10', profit: 7701 }, { date: '2026-12-12', profit: 8120 }, { date: '2026-12-11', profit: 7950 }])
    expect(h.map((x) => [x.date, x.change])).toEqual([['2026-12-12', 170], ['2026-12-11', 249], ['2026-12-10', undefined]])
  })
})

describe("Sinan's FAYIS sheet", () => {
  it('rebuilds the sheet at 36.27 × 1.053', () => {
    loadSinanSheet()
    const p = positionProfit(getState(), SINAN_SHEET_RATES), s = profitSummary(p)
    const line = (l: string) => s.lines.find((x) => x.label.startsWith(l))!
    console.log(s.lines.map((l) => `${l.label.padEnd(34)} ${l.debit ? l.debit.toFixed(2).padStart(10) : ''.padStart(10)} ${l.credit ? l.credit.toFixed(2).padStart(10) : ''}`).join('\n') + `\nTotal ${s.debit} ${s.credit}  Profit ${s.profit}`)
    expect(line('Customers (').credit).toBeCloseTo(396211, 1)
    expect(line('KDY').credit).toBeCloseTo(2274, 1)
    expect(line('DELHI').credit).toBeCloseTo(15383, 1)
    expect(line('SAFVAN').credit).toBeCloseTo(1671, 1)
    expect(line('JASIN').debit).toBeCloseTo(17954, 1)
    expect(line('FS').debit).toBeCloseTo(230, 1)
    expect(line('HAFIZ').debit).toBeCloseTo(8058, 1)
    expect(line('Customer advances').debit).toBeCloseTo(5193, 1)
    expect(line('Capital').debit).toBeCloseTo(348346, 1)
    expect(line('Opening balances').debit).toBeCloseTo(28287, 0)
    expect(s.credit).toBeCloseTo(415539, 0) // same as the sheet
    expect(s.debit).toBeCloseTo(408068, 0) // the sheet says 407,838: its total leaves out FS 230
    expect(s.profit).toBeCloseTo(7471, 0) // the sheet says 7,701 (= 7,471 + FS 230)
  })
})
