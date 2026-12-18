import type { Currency } from '@/domain/types'
import type { Statement } from '@/domain/ledger'
import { dmy } from '@/domain/format'
import { isMissingChunk, reloadForUpdate } from './updates'

/** The note sent with a statement: the balance, and which way it runs. */
export function statementMessage(name: string, cur: Currency, balance: number, asOn: string, customer: boolean) {
  const amt = `${cur} ${Math.abs(balance).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`
  const line =
    Math.abs(balance) < 0.0005 ? 'Your account is clear (nothing due).'
    : customer ? (balance > 0 ? `Balance due from you: ${amt}.` : `Balance in your favour (paid in advance): ${amt}.`)
    : `Balance: ${amt} ${balance > 0 ? 'Dr' : 'Cr'}.`
  return `Dear ${name},\n\nYour account statement as on ${dmy(asOn)} is attached.\n${line}\n\nPlease check it and let us know if anything is different.\nThank you.`
}

/* Ledger exports in the operator's book format: DATE · PARTICULARS · QTY · RATE · CREDIT · DEBIT · BALANCE */

const n3 = (n: number) => n.toFixed(3)
const bal = (n: number) => `${Math.abs(n).toFixed(3)} ${n < -0.0005 ? 'Cr' : 'Dr'}`

/** 'agent': the Dubai agent's AED ledger, with ₹ and SAR beside each line instead of qty and rate */
export type LedgerStyle = 'books' | 'agent'
const HEAD: Record<LedgerStyle, string[]> = { books: ['DATE', 'PARTICULARS', 'QTY', 'RATE', 'CREDIT', 'DEBIT', 'BALANCE'], agent: ['DATE', 'PARTICULARS', 'INR', 'SAR', 'CREDIT', 'DEBIT', 'BALANCE'] }
type AgentRow = { inr?: number; sarEq?: number }
const n2 = (n: number) => n.toFixed(2)

function rowsOf(s: Statement, style: LedgerStyle = 'books') {
  return s.rows.map((r) => [r.opening ? '' : dmy(r.date), r.particulars,
    style === 'agent' ? ((r as AgentRow).inr != null ? n2((r as AgentRow).inr!) : '') : r.qty ? n3(r.qty) : '',
    style === 'agent' ? ((r as AgentRow).sarEq != null ? n3((r as AgentRow).sarEq!) : '') : r.rate ? n3(r.rate) : '', r.amount < 0 ? n3(-r.amount) : '', r.amount > 0 ? n3(r.amount) : '', bal(r.balance)])
}

function totalRow(s: Statement, style: LedgerStyle = 'books') {
  return [style === 'books' && s.totals.qty ? n3(s.totals.qty) : '', '', n3(s.totals.credit), n3(s.totals.debit), bal(s.totals.balance)]
}

function download(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

export const fileName = (party: string, cur: string, from?: string, to?: string) =>
  `${party.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '')}_${cur}_ledger${from ? '_' + from : ''}${to ? '_to_' + to : ''}`

/** CSV that opens straight in Excel (UTF-8 BOM, CRLF). */
export function exportLedgerCsv(title: string, s: Statement, name: string, style: LedgerStyle = 'books') {
  const lines = [[title], HEAD[style], ...rowsOf(s, style), ['', 'Total', ...totalRow(s, style)]]
  const csv = '﻿' + lines.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')
  download(name + '.csv', new Blob([csv], { type: 'text/csv;charset=utf-8' }))
}

const purple: [number, number, number] = [128, 0, 128]
const loadPdf = () =>
  Promise.all([import('jspdf'), import('jspdf-autotable')]).catch((e) => {
    // an old tab after a deploy: its PDF code is gone, so move to the new version
    if (isMissingChunk(e)) {
      reloadForUpdate()
      throw new Error('the app was just updated. Reloading, then try again.')
    }
    throw e
  })
type Pdf = InstanceType<Awaited<ReturnType<typeof loadPdf>>[0]['jsPDF']>
// large bold black text with roomy rows, so a printout or a phone screen is easy to read
// (fewer rows fit on a page; that's fine)
const FONT = 10.5, TITLE = 14
const GRID = { theme: 'grid' as const, margin: { left: 7, right: 7, bottom: 18 }, showFoot: 'lastPage' as const,
  styles: { font: 'helvetica', fontStyle: 'bold' as const, fontSize: FONT, textColor: 0, lineColor: purple, lineWidth: 0.3, cellPadding: { top: 2.6, bottom: 2.6, left: 1.6, right: 1.6 }, valign: 'middle' as const, overflow: 'linebreak' as const },
  // light grey on every other row, so the eye can follow a line across
  alternateRowStyles: { fillColor: [236, 236, 236] as [number, number, number] },
  headStyles: { fillColor: [255, 255, 255] as [number, number, number], textColor: 0, fontStyle: 'bold' as const, halign: 'center' as const },
  footStyles: { fillColor: [255, 255, 255] as [number, number, number], textColor: 0, fontStyle: 'bold' as const, halign: 'right' as const } }

type AutoTable = Awaited<ReturnType<typeof loadPdf>>[1]['autoTable']
/**
 * The title as its own one-cell block, joined to the top of the table. Kept out of the table's
 * header so it shows once, on the first page; the column headings still repeat on every page.
 */
function titleBlock(doc: Pdf, autoTable: AutoTable, text: string, margin: { left: number; right: number }) {
  autoTable(doc, { ...GRID, margin: { ...GRID.margin, ...margin }, startY: 12, body: [[{ content: text, styles: { halign: 'center', fontSize: TITLE, cellPadding: 3.5, fillColor: [255, 255, 255] } }]] })
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
}

function pageNumbers(doc: Pdf, firstPage = 1, lastPage = doc.getNumberOfPages()) {
  for (let i = firstPage; i <= lastPage; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(0)
    doc.text(`Page ${i - firstPage + 1} of ${lastPage - firstPage + 1}`, 105, 289, { align: 'center' })
  }
}

async function drawLedgers(items: { title: string; s: Statement; style?: LedgerStyle }[]) {
  const [{ jsPDF }, { autoTable }] = await loadPdf()
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  items.forEach((it, i) => {
    const style = it.style ?? 'books'
    if (i > 0) doc.addPage()
    const first = doc.getNumberOfPages()
    const startY = titleBlock(doc, autoTable, it.title, GRID.margin)
    autoTable(doc, {
      ...GRID,
      startY,
      head: [HEAD[style]],
      body: rowsOf(it.s, style),
      foot: [['', 'T o t a l', ...totalRow(it.s, style)]],
      // number columns fit amounts up to 9,99,99,999.999 on one line; particulars take the rest and wrap if long
      columnStyles: { 0: { cellWidth: 21, fontSize: FONT - 1 }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 18, halign: 'right' }, 3: { cellWidth: 15, halign: 'right' }, 4: { cellWidth: 25, halign: 'right' }, 5: { cellWidth: 25, halign: 'right' }, 6: { cellWidth: 30, halign: 'right' } },
      didParseCell: (h) => {
        if (h.section === 'foot' && h.column.index === 1) h.cell.styles.halign = 'left'
      },
    })
    // each ledger is numbered on its own, so a page can be sent to that customer alone
    pageNumbers(doc, first)
  })
  return doc
}

/** A4 PDF with purple grid lines, like the ledgers the operator prints today. */
export async function exportLedgerPdf(title: string, s: Statement, name: string, style: LedgerStyle = 'books') {
  download(name + '.pdf', (await drawLedgers([{ title, s, style }])).output('blob'))
}

/** The ledger PDF as a file (for sharing), without downloading it. */
export async function ledgerPdfFile(title: string, s: Statement, name: string, style: LedgerStyle = 'books') {
  return new File([(await drawLedgers([{ title, s, style }])).output('blob')], name + '.pdf', { type: 'application/pdf' })
}

/** Save a file the user already has (e.g. a PDF made for sharing). */
export const downloadFile = (f: File) => download(f.name, f)

/** Several ledgers in one PDF, each starting on a new page. */
export async function exportLedgersPdf(items: { title: string; s: Statement; style?: LedgerStyle }[], name: string) {
  download(name + '.pdf', (await drawLedgers(items)).output('blob'))
}

/** A titled summary table as an A4 PDF in the same style. `right` lists the columns to right-align. */
type RGB = [number, number, number]
export async function exportTablePdf(title: string, sub: string, head: string[], body: string[][], foot: string[] | undefined, name: string, right: number[] = [], tint?: (row: number, col: number, section: 'body' | 'foot') => RGB | undefined, opts: { width?: number; headLeft?: boolean } = {}) {
  const [{ jsPDF }, { autoTable }] = await loadPdf()
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: head.length > 7 ? 'landscape' : 'portrait' })
  // a narrower table, centred, keeps each name close to its amount
  const side = opts.width ? Math.max(10, (doc.internal.pageSize.getWidth() - opts.width) / 2) : 10
  const startY = titleBlock(doc, autoTable, title + (sub ? '\n' + sub : ''), { left: side, right: side })
  autoTable(doc, {
    ...GRID,
    margin: { ...GRID.margin, left: side, right: side },
    startY,
    head: [head],
    body,
    foot: foot ? [foot] : undefined,
    columnStyles: Object.fromEntries(right.map((i) => [i, { halign: 'right' as const }])),
    didParseCell: (h) => {
      if (h.section === 'head') h.cell.styles.halign = right.includes(h.column.index) ? 'right' : opts.headLeft ? 'left' : 'center'
      if (h.section === 'foot' && !right.includes(h.column.index)) h.cell.styles.halign = 'left'
      const c = tint && h.section !== 'head' ? tint(h.row.index, h.column.index, h.section) : undefined
      if (c) {
        h.cell.styles.textColor = c
        h.cell.styles.fontStyle = 'bold'
      }
    },
  })
  const w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight()
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(0)
    doc.text(`Page ${i} of ${pages}`, w / 2, h - 8, { align: 'center' })
  }
  download(name + '.pdf', doc.output('blob'))
}

/** Save a Blob under a file name (e.g. an .xlsx from lib/xlsx). */
export const saveFile = download

/** Any table as a CSV that opens in Excel. */
export function downloadCsv(name: string, rows: string[][]) {
  const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')
  download(name + '.csv', new Blob([csv], { type: 'text/csv;charset=utf-8' }))
}

