import { ChevronDown, Download, FileDown, FileSpreadsheet, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { WhatsAppShare } from '@/components/WhatsAppDialog'
import { Button } from '@/components/ui'
import { getState } from '@/data/store'
import { partyStatement } from '@/domain/derive'
import { dmy, todayStr, yesterdayStr } from '@/domain/format'
import { OPENING_CURRENCY, type Currency, type Party } from '@/domain/types'
import { exportLedgerCsv, exportLedgerPdf, fileName, ledgerPdfFile, statementMessage, type LedgerStyle } from '@/lib/export'
import { cn } from '@/lib/utils'

type Format = 'pdf' | 'csv' | 'whatsapp'

interface Props {
  party: Party
  currencies?: Currency[]
  size?: 'sm' | 'md'
  variant?: 'primary' | 'default'
  onWhatsApp?: (share: WhatsAppShare) => void
}

/** Dropdown button to download or share a single party's ledger for Today, Yesterday, Yesterday & Today, or All. */
export function QuickDownloadMenu({ party: p, currencies, size = 'md', variant = 'default', onWhatsApp }: Props) {
  const [open, setOpen] = useState(false)
  const [fmt, setFmt] = useState<Format>('pdf')
  const avail = currencies?.length ? currencies : [OPENING_CURRENCY[p.type]]
  const [pickedCur, setCur] = useState<Currency>(avail[0])
  const cur = avail.includes(pickedCur) ? pickedCur : avail[0]
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const run = (from: string, to: string) => {
    setOpen(false)
    const s = partyStatement(getState(), p.id, cur, from || undefined, to || undefined)
    const title = `${p.name}  ·  ${cur} Ledger${from || to ? `  ·  ${dmy(from) || 'start'} to ${dmy(to) || dmy(todayStr())}` : ''}`
    const name = fileName(p.name, cur, from, to)
    const style: LedgerStyle = p.type === 'dubai_agent' && cur === 'AED' ? 'agent' : 'books'
    if (fmt === 'csv') {
      exportLedgerCsv(title, s, name, style)
      return
    }
    if (fmt === 'whatsapp' && onWhatsApp) {
      ledgerPdfFile(title, s, name, style).then(
        (file) => onWhatsApp({ file, phone: p.phone ?? '', name: p.name, message: statementMessage(p.name, cur, s.totals.balance, to || todayStr(), p.type === 'saudi_customer') }),
        (e) => toast.error('PDF failed: ' + (e as Error).message),
      )
      return
    }
    exportLedgerPdf(title, s, name, style).catch((e) => toast.error('PDF failed: ' + (e as Error).message))
  }

  const today = todayStr()
  const yesterday = yesterdayStr()
  const presets = [
    { label: 'Today', sub: dmy(today), from: today, to: today },
    { label: 'Yesterday', sub: dmy(yesterday), from: yesterday, to: yesterday },
    { label: 'Yesterday & Today', sub: `${dmy(yesterday)} – ${dmy(today)}`, from: yesterday, to: today },
    { label: 'All / Clear', sub: 'Full ledger', from: '', to: '' },
  ]

  return (
    // positioned only while open: in a long list, a positioned button per row is drawn as a separate layer over the page
    <div ref={wrapRef} className={cn('inline-block', open && 'relative')}>
      <Button size={size} variant={variant} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Download className="size-4" />
        Download
        <ChevronDown className="size-3.5 text-muted" />
      </Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1.5 w-64 rounded-xl border border-border bg-surface p-2 shadow-lg">
          <div className="mb-2 flex gap-1 rounded-lg bg-surface-2 p-1 text-xs font-semibold">
            <button type="button" onClick={() => setFmt('pdf')} className={cn('flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-muted', fmt === 'pdf' && 'bg-surface text-fg shadow-xs')}>
              <FileDown className="size-3.5" /> PDF
            </button>
            <button type="button" onClick={() => setFmt('csv')} className={cn('flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-muted', fmt === 'csv' && 'bg-surface text-fg shadow-xs')}>
              <FileSpreadsheet className="size-3.5" /> Excel
            </button>
            {onWhatsApp && (
              <button type="button" onClick={() => setFmt('whatsapp')} className={cn('flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-muted', fmt === 'whatsapp' && 'bg-surface text-fg shadow-xs')}>
                <MessageCircle className="size-3.5" /> Share
              </button>
            )}
          </div>
          {avail.length > 1 && (
            <div className="mb-2 flex gap-1 rounded-lg bg-surface-2 p-1 text-xs font-semibold">
              {avail.map((c) => (
                <button key={c} type="button" onClick={() => setCur(c)} className={cn('flex-1 rounded-md py-1 text-muted', cur === c && 'bg-surface text-fg shadow-xs')}>
                  {c}
                </button>
              ))}
            </div>
          )}
          <div className="grid gap-0.5">
            {presets.map((pr) => (
              <button
                key={pr.label}
                type="button"
                onClick={() => run(pr.from, pr.to)}
                className="flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2"
              >
                <span className="font-medium">{pr.label}</span>
                <span className="text-xs text-muted">{pr.sub}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
