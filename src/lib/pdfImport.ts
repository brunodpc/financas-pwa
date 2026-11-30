import * as pdfjs from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { DataSet } from '../types'
import { parseBulkText, type BulkImportResult } from './bulkImport'

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

interface TextItem {
  str?: string
  transform?: number[]
  hasEOL?: boolean
}

/** Reconstrói linhas a partir dos fragmentos de texto do PDF, preservando colunas. */
function itemsToLines(items: TextItem[]): string[] {
  const entries = items
    .map((item) => ({
      text: (item.str ?? '').trim(),
      y: item.transform?.[5] ?? 0,
      x: item.transform?.[4] ?? 0,
    }))
    .filter((item) => item.text)
    .sort((a, b) => (b.y === a.y ? a.x - b.x : b.y - a.y))

  const lines: Array<{ y: number; cells: Array<{ x: number; text: string }> }> = []
  for (const entry of entries) {
    const line = lines.find((candidate) => Math.abs(candidate.y - entry.y) < 3)
    if (line) line.cells.push({ x: entry.x, text: entry.text })
    else lines.push({ y: entry.y, cells: [{ x: entry.x, text: entry.text }] })
  }

  return lines.map((line) => {
    line.cells.sort((a, b) => a.x - b.x)
    let text = ''
    for (const cell of line.cells) {
      const gap = text && cell.x > 0 ? ' ' : ''
      text += `${gap}${cell.text}`
    }
    return text.replace(/\s{2,}/g, ' ').trim()
  }).filter(Boolean)
}

export async function extractPdfText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  const document = await pdfjs.getDocument({ data: bytes }).promise
  const lines: string[] = []
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    lines.push(...itemsToLines(content.items as TextItem[]))
  }
  await document.destroy()
  if (!lines.length) throw new Error('Nenhum texto selecionável foi encontrado no PDF.')
  return lines.join('\n')
}

/** Lê um PDF no navegador e devolve linhas prontas para revisão; nada é enviado para fora. */
export async function parsePdfFile(
  file: File,
  data: DataSet,
  kind: 'despesa' | 'receita',
): Promise<{ text: string; result: BulkImportResult }> {
  const text = await extractPdfText(file)
  return { text, result: parseBulkText(text, data, { kind }) }
}
