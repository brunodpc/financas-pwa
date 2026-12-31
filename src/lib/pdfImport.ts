import * as pdfjs from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Card, DataSet } from '../types'
import { compactText, findTitularPersonId, matchInCatalog, normalizeText, resolvePaymentMethodTag } from './catalogMatch'
import {
  buildBulkResultFromRecords,
  parseAmount,
  parseBulkText,
  parseDate,
  type BulkImportResult,
  type BulkKind,
  type BulkParseOptions,
  type RawRecord,
} from './bulkImport'

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

export interface PdfTextCell {
  str: string
  x: number
  y: number
  w: number
}

export interface PdfPageText {
  pageNumber: number
  items: PdfTextCell[]
}

interface LineCell {
  x: number
  endX: number
  text: string
}

interface PdfLine {
  y: number
  cells: LineCell[]
  text: string
}

interface PageLines {
  pageNumber: number
  lines: PdfLine[]
}

interface TextItemRaw {
  str?: string
  width?: number
  transform?: number[]
}

function joinCellRange(cells: LineCell[], minX: number, maxX: number): string {
  const inRange = cells.filter((c) => c.x >= minX && c.x < maxX).sort((a, b) => a.x - b.x)
  let out = ''
  let prevEnd = -Infinity
  for (const cell of inRange) {
    const gap = cell.x - prevEnd
    out += prevEnd === -Infinity ? cell.text : gap < 4 ? cell.text : ` ${cell.text}`
    prevEnd = Math.max(prevEnd, cell.endX)
  }
  return out.replace(/\s{2,}/g, ' ').trim()
}

function buildLines(items: PdfTextCell[]): PdfLine[] {
  const entries = items
    .filter((it) => it.str && it.str.trim())
    .map((it) => ({ text: it.str.trim(), x: it.x, y: it.y, endX: it.x + (it.w || 0) }))
    .sort((a, b) => (Math.abs(b.y - a.y) < 3 ? a.x - b.x : b.y - a.y))

  const grouped: Array<{ y: number; cells: LineCell[] }> = []
  for (const entry of entries) {
    let line = grouped.find((candidate) => Math.abs(candidate.y - entry.y) < 3)
    if (!line) {
      line = { y: entry.y, cells: [] }
      grouped.push(line)
    }
    line.cells.push({ x: entry.x, endX: entry.endX, text: entry.text })
  }

  grouped.sort((a, b) => b.y - a.y)
  return grouped.map((line) => {
    line.cells.sort((a, b) => a.x - b.x)
    let text = ''
    let prevEnd = -Infinity
    for (const cell of line.cells) {
      if (prevEnd === -Infinity) text = cell.text
      else text += (cell.x - prevEnd < 4 ? '' : ' ') + cell.text
      prevEnd = Math.max(prevEnd, cell.endX)
    }
    return { y: line.y, cells: line.cells, text: text.trim() }
  })
}

function pageLinesOf(pages: PdfPageText[]): PageLines[] {
  return pages.map((p) => ({ pageNumber: p.pageNumber, lines: buildLines(p.items) }))
}

function allLinesText(pageLines: PageLines[]): string {
  return pageLines
    .map((p) => p.lines.map((l) => l.text).join('\n'))
    .join('\n')
    .trim()
}

function findCreditPaymentId(data: DataSet): string {
  return resolvePaymentMethodTag(data.payment_methods, 'payCredito')?.id ?? 'Crédito'
}

function findPixPaymentId(data: DataSet): string {
  return resolvePaymentMethodTag(data.payment_methods, 'payPix')?.id ?? 'Pix'
}

function validAccountId(data: DataSet, id: string | undefined): string | undefined {
  if (!id) return undefined
  return data.accounts.some((a) => a.id === id) ? id : undefined
}

function findAccountByPredicate(data: DataSet, predicate: (name: string) => boolean): string | undefined {
  return data.accounts.find((a) => predicate(normalizeText(a.name)))?.id
}

function findNubankCard(data: DataSet): Card | undefined {
  return (
    data.cards.find((c) => /nubank|roxinho/.test(compactText(c.name))) ??
    data.cards.find((c) => {
      const acc = data.accounts.find((a) => a.id === c.account_id)
      return acc ? compactText(acc.name).includes('nubank') : false
    })
  )
}

function findMercadoPagoCard(data: DataSet): Card | undefined {
  const mpAccount = data.accounts.find((a) => compactText(a.name).includes('mercadopago'))
  return (
    data.cards.find((c) => compactText(c.name).includes('black')) ??
    (mpAccount ? data.cards.find((c) => c.account_id === mpAccount.id) : undefined) ??
    data.cards.find((c) => compactText(c.name).includes('mercadopago') || compactText(c.name).includes('mercado pago'))
  )
}

// ---------------------------------------------------------------------------
// Nubank (fatura de cartão com seções por pessoa)
// ---------------------------------------------------------------------------

const NUBANK_MONTHS: Record<string, number> = {
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
}

function parseNubank(pages: PageLines[], data: DataSet) {
  const flatLines = pages.flatMap((p) => p.lines)
  let statementMonth: number | undefined
  let statementYear: number | undefined

  for (const line of flatLines) {
    const m = line.text.match(/FATURA\s+\d{1,2}\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-ZÇ]*\s+(\d{4})/i)
    if (m) {
      statementMonth = NUBANK_MONTHS[m[1].slice(0, 3).toLowerCase()]
      statementYear = Number(m[2])
      break
    }
  }
  if (!statementMonth || !statementYear) {
    for (const line of flatLines) {
      const m = line.text.match(/vencimento[:\s]+(\d{1,2})\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-ZÇ]*\s+(\d{4})/i)
      if (m) {
        statementMonth = NUBANK_MONTHS[m[2].slice(0, 3).toLowerCase()]
        statementYear = Number(m[3])
        break
      }
    }
  }
  statementMonth ??= new Date().getMonth() + 1
  statementYear ??= new Date().getFullYear()

  let expectedTotal: number | undefined
  for (const line of flatLines) {
    if (normalizeText(line.text).includes('total de compras de todos os cart')) {
      const money = line.cells.filter((c) => c.x >= 470 && /R\$|\d/.test(c.text))
      const last = money.at(-1)
      if (last) expectedTotal = parseAmount(last.text) ?? undefined
      break
    }
  }

  const records: RawRecord[] = []
  const warnings: string[] = []
  let inTransactions = false
  let stopReading = false
  let currentSection: { personId?: string; personName?: string; statusName: string } | null = null
  const titularId = findTitularPersonId(data)
  const nubankCard = findNubankCard(data)
  const nubankAccountId =
    validAccountId(data, nubankCard?.account_id) ??
    findAccountByPredicate(data, (n) => n.includes('nubank')) ??
    data.accounts[0]?.id
  const creditPayment = findCreditPaymentId(data)
  const titular = data.people.find((p) => p.id === titularId)
  const titularFirst = titular ? normalizeText(titular.name).split(' ')[0] : ''

  for (const page of pages) {
    if (stopReading) break
    for (const line of page.lines) {
      if (stopReading) break
      const first = line.cells[0]
      if (first && first.x < 70 && normalizeText(first.text).startsWith('transacoes')) {
        inTransactions = true
        continue
      }
      if (!inTransactions) continue
      if (/^\d+\s+de\s+\d+$/i.test(line.text.trim())) continue
      if (/EMISSÃO E ENVIO|EMISSAO E ENVIO/i.test(line.text)) continue

      const dateCell = line.cells.find(
        (c) => c.x >= 105 && c.x < 170 && /^\d{1,2}\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[A-ZÇ]*$/i.test(c.text),
      )
      const valueCell = [...line.cells].reverse().find((c) => c.x >= 470 && /\d/.test(c.text) && parseAmount(c.text) !== null)

      // Cabeçalho de seção (nome da pessoa ou "Pagamentos") tem valor em R$ mas NÃO tem data de item.
      if (!dateCell) {
        if (!valueCell || !first || first.x < 100 || first.x > 175) continue
        const sectionLabel = joinCellRange(line.cells, 100, 465)
        const normSec = normalizeText(sectionLabel)
        if (!normSec) continue

        if (/^pagamentos?\b/.test(normSec)) {
          stopReading = true
          currentSection = null
          break
        }
        if (/^(saldo|limite|total|proximas faturas|fatura anterior)/.test(normSec)) {
          currentSection = null
          continue
        }

        const candidateName = sectionLabel
          .replace(/^(compras|gastos)\s+(de|do|da)\s+/i, '')
          .replace(/\s+/g, ' ')
          .trim()
        const matched = matchInCatalog(data.people, candidateName, 'person')
        const sameFirstAsTitular =
          Boolean(titular) && Boolean(titularFirst) && normalizeText(candidateName).split(' ')[0] === titularFirst
        const resolvedId = matched?.id ?? (sameFirstAsTitular ? titular?.id : undefined)
        const isTitular = Boolean(resolvedId && resolvedId === titularId)
        currentSection = {
          personId: resolvedId,
          personName: resolvedId ? undefined : candidateName,
          statusName: isTitular ? 'Pago' : 'Devendo',
        }
        continue
      }

      if (!currentSection || !valueCell) continue
      const isoDate = parseDate(dateCell.text, statementYear, statementMonth)
      const amount = parseAmount(valueCell.text)
      if (!isoDate || amount === null) continue

      const description = line.cells
        .filter((c) => c.x >= 170 && c.x < 465)
        .filter((c) => !/^[•*.\s]*\d{4}$/.test(c.text) && c.text !== '••••')
        .map((c) => c.text)
        .join(' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
      if (!description) continue

      records.push({
        date: isoDate,
        description,
        amount: String(Math.abs(amount)),
        payment: creditPayment,
        cardId: nubankCard?.id,
        accountId: nubankAccountId,
        personId: currentSection.personId,
        person: currentSection.personName,
        status: currentSection.statusName,
        monthPayment: String(statementMonth),
        yearPayment: String(statementYear),
        kindHint: 'despesa',
      })
    }
  }

  if (expectedTotal !== undefined) {
    const sum = records.reduce((acc, r) => acc + (parseAmount(r.amount) ?? 0), 0)
    if (Math.abs(sum - expectedTotal) > 0.05) {
      warnings.push(
        `A soma dos itens lidos (R$ ${sum.toFixed(2)}) difere do total de compras impresso na fatura (R$ ${expectedTotal.toFixed(2)}). Revise a prévia.`,
      )
    }
  }

  return {
    records,
    meta: {
      issuer: 'Nubank',
      statementMonth,
      statementYear,
      expectedTotal,
      warnings: warnings.length ? warnings : [],
    },
  }
}

// ---------------------------------------------------------------------------
// Mercado Pago (fatura Cartão Visa: seções por cartão, ignora débito/totais/juros)
// ---------------------------------------------------------------------------

function parseMercadoPago(pages: PageLines[], data: DataSet) {
  const flatLines = pages.flatMap((p) => p.lines)
  let statementMonth: number | undefined
  let statementYear: number | undefined

  for (const line of flatLines) {
    const m = line.text.match(/Vencimento:\s*(\d{2})\/(\d{2})\/(\d{4})/i)
    if (m) {
      statementMonth = Number(m[2])
      statementYear = Number(m[3])
      break
    }
  }
  statementMonth ??= new Date().getMonth() + 1
  statementYear ??= new Date().getFullYear()

  let expectedTotal: number | undefined
  for (const line of flatLines) {
    const norm = normalizeText(line.text)
    if (norm.includes('consumos de')) {
      const firstMoney = line.cells.find((c) => /R\$/.test(c.text) && c.x > 100 && c.x < 320)
      if (firstMoney) expectedTotal = parseAmount(firstMoney.text) ?? undefined
      break
    }
  }

  const records: RawRecord[] = []
  let inCardSection = false
  const mpCard = findMercadoPagoCard(data)
  const mpAccountId =
    validAccountId(data, mpCard?.account_id) ??
    data.accounts.find((a) => compactText(a.name).includes('mercadopago'))?.id ??
    data.accounts[0]?.id
  const creditPayment = findCreditPaymentId(data)
  const titularId = findTitularPersonId(data)

  for (const page of pages) {
    inCardSection = false
    for (const line of page.lines) {
      const first = line.cells[0]
      const normLine = normalizeText(line.text)

      if (first && first.x < 60 && /^cartao\s+(visa|master|mastercard|elo)\b/.test(normLine)) {
        inCardSection = true
        continue
      }
      if (normLine.startsWith('movimentacoes na fatura') || (first && first.x < 60 && /^pagamentos\b/.test(normalizeText(first.text)))) {
        inCardSection = false
        continue
      }
      if (normLine.includes('valor em r') && first && normalizeText(first.text) === 'data') {
        continue
      }
      const totalCell = line.cells.find((c) => c.x < 80 && normalizeText(c.text) === 'total')
      if (totalCell) {
        inCardSection = false
        continue
      }
      if (!inCardSection) continue

      const dateCell = line.cells.find((c) => c.x < 80 && /^\d{2}\/\d{2}$/.test(c.text))
      const valueCell = [...line.cells].reverse().find((c) => c.x >= 480 && /R\$|\d/.test(c.text) && parseAmount(c.text) !== null)
      if (!dateCell || !valueCell) continue

      const isoDate = parseDate(dateCell.text, statementYear, statementMonth)
      const amount = parseAmount(valueCell.text)
      if (!isoDate || amount === null) continue

      const description = joinCellRange(line.cells, 75, 385)
      const instCol = joinCellRange(line.cells, 385, 480)
      if (!description) continue

      let installment: string | undefined
      let totalInstallments: string | undefined
      const instMatch = (instCol || description).match(/parcela\s+(\d{1,2})\s+de\s+(\d{1,2})/i) ??
        (instCol || description).match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\b/)
      if (instMatch) {
        installment = instMatch[1]
        totalInstallments = instMatch[2]
      }

      records.push({
        date: isoDate,
        description,
        amount: String(Math.abs(amount)),
        payment: creditPayment,
        cardId: mpCard?.id,
        accountId: mpAccountId,
        personId: titularId || undefined,
        installment,
        totalInstallments,
        monthPayment: String(statementMonth),
        yearPayment: String(statementYear),
        kindHint: 'despesa',
      })
    }
  }

  const warnings: string[] = []
  if (expectedTotal !== undefined) {
    const sum = records.reduce((acc, r) => acc + (parseAmount(r.amount) ?? 0), 0)
    if (Math.abs(sum - expectedTotal) > 0.05) {
      warnings.push(
        `A soma dos consumos lidos (R$ ${sum.toFixed(2)}) difere do total de consumos impresso (R$ ${expectedTotal.toFixed(2)}). Revise a prévia.`,
      )
    }
  }

  return {
    records,
    meta: {
      issuer: 'Mercado Pago',
      statementMonth,
      statementYear,
      expectedTotal,
      warnings: warnings.length ? warnings : [],
    },
  }
}

// ---------------------------------------------------------------------------
// Banco do Brasil (extrato conta corrente: colunas Crédito e Débito por endX)
// ---------------------------------------------------------------------------

function parseBb(pages: PageLines[], data: DataSet) {
  const records: RawRecord[] = []
  const bbAccountId =
    data.accounts.find((a) => {
      const n = normalizeText(a.name)
      return n.split(' ').includes('bb') || compactText(a.name).includes('bancodobrasil')
    })?.id ?? data.accounts[0]?.id
  const pixPayment = findPixPaymentId(data)
  const titularId = findTitularPersonId(data)
  let saldoAnterior: number | undefined
  let saldoFinal: number | undefined

  for (const page of pages) {
    const headerIndex = page.lines.findIndex((line) => {
      const n = normalizeText(line.text)
      return n.includes('data') && n.includes('credito') && n.includes('debito') && n.includes('saldo') &&
        line.cells.some((c) => c.x >= 550 && c.x < 665 && normalizeText(c.text).startsWith('cr'))
    })

    // Procura "Saldo anterior" e o saldo final da página de resumo para conferência (nunca importa).
    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i]
      const norm = normalizeText(line.text)
      if (norm.startsWith('saldo anterior')) {
        for (let j = i + 1; j < Math.min(page.lines.length, i + 4); j++) {
          const candidate = page.lines[j]
          if (candidate.cells.some((c) => c.x < 80 && /\d{2}\/\d{2}\/\d{4}/.test(c.text))) {
            const valueCell = candidate.cells.find((c) => c.x >= 750 && parseAmount(c.text) !== null)
            if (valueCell) saldoAnterior = parseAmount(valueCell.text) ?? undefined
            break
          }
        }
      }
      if (norm.startsWith('saldo de conta corrente')) {
        const nearby: Array<{ dy: number; value: number }> = []
        for (let j = Math.max(0, i - 3); j < Math.min(page.lines.length, i + 4); j++) {
          for (const c of page.lines[j].cells) {
            if (c.x >= 380 && c.x < 490 && /R\$/.test(c.text)) {
              const v = parseAmount(c.text)
              if (v !== null) nearby.push({ dy: Math.abs(page.lines[j].y - line.y), value: v })
            }
          }
        }
        nearby.sort((a, b) => a.dy - b.dy)
        if (nearby.length) saldoFinal = nearby[0].value
      }
    }

    if (headerIndex < 0) continue
    const header = page.lines[headerIndex]
    const creditCells = header.cells.filter((c) => c.x >= 550 && c.x < 665)
    const debitCells = header.cells.filter((c) => c.x >= 665 && c.x < 755)
    const saldoHeader = header.cells.find((c) => c.x >= 755 && normalizeText(c.text).includes('saldo')) ??
      header.cells.find((c) => c.x >= 755)
    const creditEnd = creditCells.length ? Math.max(...creditCells.map((c) => c.endX)) : 649.5
    const debitEnd = debitCells.length ? Math.max(...debitCells.map((c) => c.endX)) : 731.4
    const saldoStart = saldoHeader?.x ?? 764.7
    const doctoCell = header.cells.find((c) => normalizeText(c.text).startsWith('docto'))
    const descEndX = doctoCell ? doctoCell.x - 4 : 410

    for (let i = headerIndex + 1; i < page.lines.length; i++) {
      const line = page.lines[i]
      const norm = normalizeText(line.text)
      if (norm.startsWith('saldo anterior')) break

      const dateCell = line.cells.find((c) => c.x < 60 && /\d{2}\/\d{2}\/\d{4}/.test(c.text))
      if (!dateCell) continue
      const dateMatch = dateCell.text.match(/\d{2}\/\d{2}\/\d{4}/)
      if (!dateMatch) continue
      const isoDate = parseDate(dateMatch[0], new Date().getFullYear())
      if (!isoDate) continue

      const rawDescription = joinCellRange(line.cells, 0, descEndX).replace(/^\d{2}\/\d{2}\/\d{4}\s*/, '').trim()
      if (!rawDescription) continue

      // Garante que o valor não esteja na coluna de saldo.
      const creditCell = line.cells.find(
        (c) => c.x < saldoStart - 15 && Math.abs(c.endX - creditEnd) < 10 && c.x >= 520 && parseAmount(c.text) !== null,
      )
      const debitCell = line.cells.find(
        (c) => c.x < saldoStart - 15 && Math.abs(c.endX - debitEnd) < 10 && c.x >= 640 && parseAmount(c.text) !== null,
      )
      if (!creditCell && !debitCell) continue

      if (creditCell) {
        const value = parseAmount(creditCell.text)
        if (value === null || value === 0) continue
        records.push({
          date: isoDate,
          description: rawDescription,
          amount: String(Math.abs(value)),
          payment: pixPayment,
          accountId: bbAccountId,
          personId: titularId || undefined,
          status: 'Recebido',
          kindHint: 'receita',
        })
      } else if (debitCell) {
        const value = parseAmount(debitCell.text)
        if (value === null || value === 0) continue
        records.push({
          date: isoDate,
          description: rawDescription,
          amount: String(Math.abs(value)),
          payment: pixPayment,
          accountId: bbAccountId,
          personId: titularId || undefined,
          status: 'Pago',
          kindHint: 'despesa',
        })
      }
    }
  }

  const warnings: string[] = []
  if (saldoAnterior !== undefined && saldoFinal !== undefined) {
    const net = records.reduce((acc, r) => {
      const v = parseAmount(r.amount) ?? 0
      return r.kindHint === 'receita' ? acc + v : acc - v
    }, 0)
    if (Math.abs(saldoAnterior + net - saldoFinal) > 0.05) {
      warnings.push('A conciliação entre saldo anterior, entradas/saídas lidas e saldo final não bateu. Confira se faltam páginas do extrato.')
    }
  }

  return {
    records,
    meta: {
      issuer: 'Banco do Brasil',
      warnings: warnings.length ? warnings : [],
    },
  }
}

// ---------------------------------------------------------------------------
// Núcleo puro testável (sem File / DOM)
// ---------------------------------------------------------------------------

export function parsePdfPages(
  pages: PdfPageText[],
  data: DataSet,
  kind: BulkKind,
  options: BulkParseOptions = {},
): { text: string; result: BulkImportResult } {
  const pageLines = pageLinesOf(pages)
  const text = allLinesText(pageLines)
  if (!text) {
    return {
      text: '',
      result: {
        rows: [],
        skipped: 0,
        source: 'pdf',
        catalogs: { categories: [], subcategories: [], accounts: [], cards: [], people: [], payment_methods: [], statuses: [] },
        meta: { warnings: ['Nenhum texto selecionável foi encontrado no PDF.'] },
      },
    }
  }

  const lower = text.toLowerCase()
  let outcome: { records: RawRecord[]; meta: NonNullable<BulkImportResult['meta']> } | null = null

  if (lower.includes('nubank') || (/transa/i.test(text) && /FATURA\s+\d{1,2}\s+(JAN|FEV|MAR)/i.test(text) && /pagamento mínimo/i.test(text))) {
    outcome = parseNubank(pageLines, data)
  } else if ((lower.includes('mercado pago') || lower.includes('mercadopago')) && (/consumos de/i.test(text) || /cartão visa/i.test(text))) {
    outcome = parseMercadoPago(pageLines, data)
  } else if (/extrato de conta corrente/i.test(text)) {
    outcome = parseBb(pageLines, data)
  }

  if (outcome && outcome.records.length > 0) {
    const result = buildBulkResultFromRecords(outcome.records, data, { kind, source: 'pdf', defaultCardId: options.defaultCardId, defaultPersonId: options.defaultPersonId, recalculateBillingMonth: options.recalculateBillingMonth }, { source: 'pdf', meta: outcome.meta })
    result.meta = outcome.meta
    return { text, result }
  }

  // Fallback genérico quando o emissor não é reconhecido ou o layout não bateu.
  const tsvLines = pageLines
    .map((p) => p.lines.map((l) => l.cells.map((c) => c.text).join('\t')).join('\n'))
    .join('\n')
  const fallback = parseBulkText(tsvLines, data, { kind, source: 'pdf', defaultCardId: options.defaultCardId, defaultPersonId: options.defaultPersonId, recalculateBillingMonth: options.recalculateBillingMonth })
  const warnings = [...(fallback.meta?.warnings ?? [])]
  if (!outcome || outcome.records.length === 0) {
    warnings.push('Não reconheci o padrão específico deste PDF; tentei uma leitura genérica. Revise os campos antes de confirmar.')
  }
  fallback.meta = { issuer: outcome?.meta.issuer, warnings }
  return { text, result: fallback }
}

async function loadPdfPages(file: File): Promise<PdfPageText[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const document = await pdfjs.getDocument({ data: bytes }).promise
  const pages: PdfPageText[] = []
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      const items: PdfTextCell[] = []
      for (const raw of content.items as TextItemRaw[]) {
        if (!raw.str || !raw.str.trim() || !raw.transform) continue
        items.push({
          str: raw.str,
          x: raw.transform[4] ?? 0,
          y: raw.transform[5] ?? 0,
          w: raw.width ?? 0,
        })
      }
      pages.push({ pageNumber, items })
    }
  } finally {
    await document.destroy()
  }
  return pages
}

export async function extractPdfText(file: File): Promise<string> {
  const pages = await loadPdfPages(file)
  const text = allLinesText(pageLinesOf(pages))
  if (!text) throw new Error('Nenhum texto selecionável foi encontrado no PDF.')
  return text
}

/** Lê um PDF no navegador e devolve linhas prontas para revisão; nada é enviado para fora. */
export async function parsePdfFile(
  file: File,
  data: DataSet,
  kind: BulkKind,
  options: BulkParseOptions = {},
): Promise<{ text: string; result: BulkImportResult }> {
  const pages = await loadPdfPages(file)
  return parsePdfPages(pages, data, kind, options)
}
