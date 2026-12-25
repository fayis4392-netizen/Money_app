import { Banknote, Plus, Search, Upload } from 'lucide-react'
import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useData } from '@/data/store'
import { balances, deriveLines } from '@/domain/derive'
import { drcr } from '@/domain/format'
import { OPENING_CURRENCY, PARTY_TYPES, PARTY_TYPE_LABEL, type Currency, type Party, type PartyType } from '@/domain/types'
import { cn } from '@/lib/utils'
import { Badge, Button, Card, Empty, Input } from '@/components/ui'
import { ImportPartiesDialog } from '@/components/party/ImportPartiesDialog'
import { PartyDialog } from '@/components/party/PartyDialog'
import { QuickDownloadMenu } from '@/components/party/QuickDownloadMenu'
import { ReceiptDialog } from '@/components/receipt/ReceiptDialog'
import { WhatsAppDialog, type WhatsAppShare } from '@/components/WhatsAppDialog'

const TAB_LABEL: Record<PartyType, string> = {
  saudi_customer: 'Saudi Customers',
  saudi_collector: 'Saudi Collectors',
  dubai_collector: 'Dubai Collectors',
  dubai_agent: 'Dubai Agents',
  distributor: 'Distributors',
  operator: 'Operator Cash',
  outside: 'Outside Parties',
}

const CURRENCIES: Currency[] = ['SAR', 'AED', 'INR']

export default function Parties() {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as PartyType) || 'saudi_customer'
  const [dialog, setDialog] = useState<{ party?: Party } | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [whatsapp, setWhatsapp] = useState<WhatsAppShare | null>(null)
  const bal = useMemo(() => balances(data), [data])
  const usedCurrencies = useMemo(() => {
    const map = new Map<string, Set<Currency>>()
    for (const l of deriveLines(data)) {
      let s = map.get(l.partyId)
      if (!s) { s = new Set(); map.set(l.partyId, s) }
      s.add(l.currency)
    }
    return map
  }, [data])
  const [q, setQ] = useState('')
  const edit = useCallback((party: Party) => setDialog({ party }), [])
  const all = useMemo(() => data.parties.filter((p) => p.type === tab).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)), [data, tab])
  const search = useDeferredValue(q) // typing stays quick; the list follows
  // search (Saudi customers only): by name, or by phone digits in any format
  const needle = tab === 'saudi_customer' ? search.trim().toLowerCase() : ''
  const digits = needle.replace(/\D/g, '')
  const list = needle ? all.filter((p) => p.name.toLowerCase().includes(needle) || (digits.length >= 3 && (p.phone ?? '').replace(/\D/g, '').includes(digits))) : all
  const region = (id?: string) => data.regions.find((r) => r.id === id)?.name ?? '—'

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap gap-2">
          {(tab === 'saudi_customer' || tab === 'saudi_collector') && <Button onClick={() => setReceiptOpen(true)}><Banknote /> Cash received</Button>}
          <Button onClick={() => setImportOpen(true)}><Upload /> Import PDF / CSV</Button>
          <Button variant="primary" onClick={() => setDialog({})}><Plus /> Add {PARTY_TYPE_LABEL[tab]}</Button>
        </div>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <div className="flex w-max gap-1 rounded-xl bg-surface-2 p-1">
          {PARTY_TYPES.map((t) => (
            <button key={t} onClick={() => { setParams({ tab: t }); setQ('') }} className={cn('rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-muted', t === tab && 'bg-surface text-fg shadow-sm')}>
              {TAB_LABEL[t]} <span className="text-muted">{data.parties.filter((p) => p.type === t).length}</span>
            </button>
          ))}
        </div>
      </div>
      {tab === 'saudi_customer' && all.length > 0 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers by name or phone" aria-label="Search customers" type="search" />
          {needle && <span className="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted">{list.length} of {all.length}</span>}
        </div>
      )}
      <Card className="p-0 md:p-0">
        {list.length ? (
          <ul className="divide-y divide-border">
            {list.map((p) => (
              <PartyRow key={p.id} party={p} balance={bal[p.id]} currencies={usedCurrencies.get(p.id)} region={p.type === 'distributor' ? region(p.regionId) : undefined} onEdit={edit} onWhatsApp={setWhatsapp} />
            ))}
          </ul>
        ) : (
          <Empty>{needle ? <>No customer matches "{search.trim()}".</> : <>No {TAB_LABEL[tab].toLowerCase()} yet. Add the first one or import from PDF / CSV.</>}</Empty>
        )}
      </Card>
      <PartyDialog open={!!dialog} type={tab} party={dialog?.party} onClose={() => setDialog(null)} />
      <ImportPartiesDialog open={importOpen} type={tab} onClose={() => setImportOpen(false)} />
      <ReceiptDialog open={receiptOpen} onClose={() => setReceiptOpen(false)} />
      <WhatsAppDialog share={whatsapp} onClose={() => setWhatsapp(null)} />
    </div>
  )
}

/** One party in the list. Drawn again only when something about that party changes. */
const PartyRow = memo(function PartyRow({ party: p, balance, currencies, region, onEdit, onWhatsApp }: {
  party: Party
  balance?: Record<Currency, number>
  currencies?: Set<Currency>
  region?: string
  onEdit: (p: Party) => void
  onWhatsApp: (s: WhatsAppShare) => void
}) {
  const cur = OPENING_CURRENCY[p.type]
  const b = balance?.[cur] ?? 0
  return (
    <li className={cn('flex items-center gap-3 px-4 py-3', !p.active && 'opacity-60')}>
      <Link to={'/parties/' + p.id} className="min-w-0 flex-1">
        <div className="truncate font-semibold text-accent">{p.name} {!p.active && <Badge>inactive</Badge>}</div>
        <div className="truncate text-xs text-muted">{[p.phone, region].filter(Boolean).join(' · ') || '—'}</div>
      </Link>
      <div className="text-right">
        <div className={cn('font-semibold tabular-nums', b > 0.0005 ? 'text-pos' : b < -0.0005 ? 'text-neg' : '')}>{cur} {drcr(b)}</div>
        {balance && CURRENCIES.filter((c) => c !== cur && Math.abs(balance[c]) > 0.0005).map((c) => <div key={c} className="text-xs text-muted tabular-nums">{c} {drcr(balance[c])}</div>)}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <QuickDownloadMenu party={p} size="sm" currencies={CURRENCIES.filter((c) => currencies?.has(c) || c === cur)} onWhatsApp={onWhatsApp} />
        <Button size="sm" onClick={() => onEdit(p)}>Edit</Button>
      </div>
    </li>
  )
})
