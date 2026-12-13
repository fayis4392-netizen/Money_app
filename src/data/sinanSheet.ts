// Test data only: nothing in the app imports this file, so it is never part of the live app.
// Run it in a local dev browser console: (await import('/src/data/sinanSheet.ts')).loadSinanSheet()
import { addDeal, addRegion, capitalEntry, saveParty, setConfirmer, setRates } from './actions'
import { emptyData, getState, setState } from './store'
import { balances } from '@/domain/derive'
import { round3 } from '@/domain/pricing'
import { OPENING_CURRENCY } from '@/domain/types'

/**
 * Test books that rebuild Sinan's FAYIS profit sheet (PARTICULAR / DEBIT / CREDIT), to check
 * Profit by balances against it at purchase 36.27 × transfer 1.053. The party types are a
 * guess (only the SAR values matter). The profit comes from real deals; each party's
 * remaining balance is an opening balance. Replaces all current data; settings are kept.
 */
export const SINAN_SHEET_RATES = { purchase: 36.27, transfer: 1.053 }
export function loadSinanSheet() {
  const settings = getState().settings
  setState(() => ({ ...emptyData(), settings }))
  setConfirmer(() => true) // big test amounts: don't ask
  try {
    const { purchase, transfer } = SINAN_SHEET_RATES, rate = purchase * transfer
    setRates({ dubaiQuote: purchase, sarPerAed: transfer, note: "Test: Sinan's sheet" })
    const kdy = addRegion('Kondotty')
    const P = (type: string, name: string, extra: object = {}) => saveParty({ type, name, phone: '', ...extra })
    // [party, balance in SAR as on the sheet: + Credit (owed to us), − Debit (we owe)]
    const sheet: [ReturnType<typeof P>, number][] = [
      [P('saudi_customer', 'Customers (sheet total)'), 396211],
      [P('distributor', 'KDY', { regionId: kdy.id }), 2274],
      [P('distributor', 'DELHI', { regionId: kdy.id }), 15383],
      [P('distributor', 'JASIN', { regionId: kdy.id }), -17954],
      [P('distributor', 'FS', { regionId: kdy.id }), -230],
      [P('dubai_agent', 'SAFVAN'), 1671],
      [P('dubai_collector', 'HAFIZ'), -8058],
      [P('saudi_collector', 'BADU'), 0],
      [P('saudi_customer', 'ADVANCE (sheet total)'), -5193],
    ]
    const [cust] = sheet[0], [kdyDist] = sheet[1], [badu] = sheet[7]
    // the profit: ₹1,00,01,000 sold at the customer's rate, paid out by KDY; margin SAR 7,471
    const deal = (k: number, customerRate: number) => addDeal({ dealDate: '2026-12-01', customerId: cust.id, inrK: k, dubaiQuote: purchase, sarPerAed: transfer, customerRate, recipientName: 'Test', regionId: kdy.id, distributorId: kdyDist.id, fee: 0 })
    deal(10000, 38.9394)
    deal(1, 38.2923)
    capitalEntry({ kind: 'add', amount: 348346, currency: 'SAR', partyId: badu.id, date: '2026-11-01', note: 'Capital (sheet)' })
    // whatever is left to reach each sheet balance goes in as that party's opening balance
    const b = balances(getState())
    const per = { SAR: 1, AED: transfer, INR: rate / 1000 }
    const openings = new Map(sheet.map(([p, sar]) => {
      const cur = OPENING_CURRENCY[p.type]
      const target = cur === 'SAR' ? sar : Math.round((sar / per[cur]) * 100) / 100
      return [p.id, round3(target - (b[p.id]?.[cur] ?? 0))]
    }))
    setState((s) => ({ ...s, parties: s.parties.map((p) => (openings.get(p.id) ? { ...p, opening: { amount: openings.get(p.id)!, date: '2026-10-31' } } : p)) }))
  } finally {
    setConfirmer((m) => (typeof window === 'undefined' ? true : window.confirm(m)))
  }
}
