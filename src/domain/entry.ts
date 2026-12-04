import type { Party } from './types'

/** What a New entry turns into, decided by who the money comes from and who it goes to. */
export type EntryKind = 'receipt' | 'send' | 'exchange' | 'settle' | 'payout' | 'direct' | 'move' | 'expense'

/** Special "to" choices that aren't a party. */
export const TO_EXPENSE = '__expense'
export const TO_EXCHANGE = '__exchange'

export const ENTRY_LABEL: Record<EntryKind, string> = {
  receipt: 'Cash received from customer',
  send: 'Send SAR to Dubai',
  exchange: 'Exchange SAR → AED',
  settle: 'Settle with Dubai agent',
  payout: 'Dubai agent pays distributor',
  direct: 'Dubai collector pays distributor directly',
  move: 'Outside party',
  expense: 'Expense',
}

type P = Pick<Party, 'id' | 'type'>

/** The entry a From → To pair makes, or undefined when no entry goes that way. */
export function entryKind(from: P | undefined, to: P | string | undefined): EntryKind | undefined {
  if (!from || !to) return undefined
  if (to === TO_EXPENSE) return from.type === 'saudi_customer' ? undefined : 'expense'
  if (to === TO_EXCHANGE) return from.type === 'dubai_collector' ? 'exchange' : undefined
  if (typeof to === 'string' || to.id === from.id) return undefined
  const pair = `${from.type}>${to.type}`
  if (from.type === 'outside' || to.type === 'outside') return from.type === 'saudi_customer' || to.type === 'saudi_customer' ? undefined : 'move'
  if (pair === 'saudi_customer>saudi_collector') return 'receipt'
  if (pair === 'saudi_collector>dubai_collector') return 'send'
  if (pair === 'dubai_collector>dubai_agent') return 'settle'
  if (pair === 'dubai_agent>distributor') return 'payout'
  if (pair === 'dubai_collector>distributor') return 'direct'
  return undefined
}
