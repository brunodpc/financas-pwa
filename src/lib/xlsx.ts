// Leitor e gerador minimalista de .xlsx em TS puro (sem dependência 'xlsx').
// Suporta leitura de planilhas com shared strings e inline strings; gerador usa ZIP stored + CRC32.

export interface XlsxSheet { name: string; rows: string[][] }

export async function readXlsxSheets(file: File | Blob | ArrayBuffer | Uint8Array): Promise<XlsxSheet[]> {
  const buf = file instanceof ArrayBuffer
    ? file
    : file instanceof Uint8Array
      ? file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
      : await (file as Blob).arrayBuffer()
  const bytes = new Uint8Array(buf)
  const entries = new Map<string, Uint8Array>()
  // parse central directory is complex; instead use DecompressionStream per entry by scanning locals with async inflate
  let offset = 0
  const locals: { name: string; method: number; csize: number; usize: number; dataOffset: number }[] = []
  while (offset < bytes.length - 30) {
    if (!(bytes[offset] === 0x50 && bytes[offset + 1] === 0x4b && bytes[offset + 2] === 0x03 && bytes[offset + 3] === 0x04)) {
      let found = -1
      for (let i = offset + 1; i < bytes.length - 4; i++) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) { found = i; break }
      }
      if (found === -1) break
      offset = found
    }
    const view = new DataView(bytes.buffer, offset)
    const method = view.getUint16(8, true)
    const csize = view.getUint32(18, true)
    const usize = view.getUint32(22, true)
    const nameLen = view.getUint16(26, true)
    const extraLen = view.getUint16(28, true)
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameLen))
    const dataOffset = offset + 30 + nameLen + extraLen
    locals.push({ name, method, csize, usize, dataOffset })
    offset = dataOffset + csize
  }

  for (const l of locals) {
    const compressed = bytes.slice(l.dataOffset, l.dataOffset + l.csize)
    let out: Uint8Array
    if (l.method === 0) {
      out = compressed
    } else if (l.method === 8) {
      const ds = new DecompressionStream('deflate-raw')
      const writer = ds.writable.getWriter()
      writer.write(compressed)
      writer.close()
      const reader = ds.readable.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        total += value.length
      }
      out = new Uint8Array(total)
      let pos = 0
      for (const c of chunks) { out.set(c, pos); pos += c.length }
    } else {
      continue
    }
    entries.set(l.name, out)
  }

  // shared strings
  let shared: string[] = []
  const ssXml = entries.get('xl/sharedStrings.xml')
  if (ssXml) {
    const text = new TextDecoder().decode(ssXml)
    const matches = text.match(/<si[\s\S]*?<\/si>/g) || []
    shared = matches.map((si) => {
      const ts = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []
      return ts.map((t) => t.replace(/<[^>]+>/g, '')).join('')
    })
  }

  // workbook sheet names
  const wbXml = entries.get('xl/workbook.xml')
  const sheetNames: string[] = []
  if (wbXml) {
    const text = new TextDecoder().decode(wbXml)
    const sm = text.match(/<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g) || []
    for (const s of sm) {
      const nm = s.match(/name="([^"]*)"/)?.[1]
      if (nm) sheetNames.push(nm)
    }
  }

  // rels to map r:id -> sheet file
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')
  const ridToTarget = new Map<string, string>()
  if (relsXml) {
    const text = new TextDecoder().decode(relsXml)
    const ms = text.match(/<Relationship[^>]*>/g) || []
    for (const r of ms) {
      const id = r.match(/Id="([^"]*)"/)?.[1]
      const target = r.match(/Target="([^"]*)"/)?.[1]
      if (id && target) ridToTarget.set(id, target)
    }
  }

  // fallback: list sheet files
  const sheetFiles = Array.from(entries.keys()).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()

  const wbText = wbXml ? new TextDecoder().decode(wbXml) : ''
  const sheetEls = wbText.match(/<sheet[^>]*>/g) || []
  const sheetsToRead: { name: string; file: string }[] = []
  if (sheetEls.length && ridToTarget.size) {
    for (const el of sheetEls) {
      const name = el.match(/name="([^"]*)"/)?.[1] || 'Sheet'
      const rid = el.match(/r:id="([^"]*)"/)?.[1]
      const target = rid ? ridToTarget.get(rid) : undefined
      const file = target ? (target.startsWith('/') ? target.slice(1) : 'xl/' + target) : null
      if (file) sheetsToRead.push({ name, file })
    }
  }
  if (!sheetsToRead.length) {
    sheetFiles.forEach((f, i) => sheetsToRead.push({ name: `Sheet${i + 1}`, file: f }))
  }

  const sheets: XlsxSheet[] = []
  for (const { name, file } of sheetsToRead) {
    const xml = entries.get(file)
    if (!xml) continue
    const text = new TextDecoder().decode(xml)
    const rows: string[][] = []
    const rowMatches = text.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []
    for (const rowXml of rowMatches) {
      const cells: { ref: string; value: string }[] = []
      const cellMatches = rowXml.match(/<c [^>]*>[\s\S]*?<\/c>|<c [^>]*\/>/g) || []
      for (const c of cellMatches) {
        const ref = c.match(/r="([^"]*)"/)?.[1] || ''
        const type = c.match(/t="([^"]*)"/)?.[1]
        let value = ''
        if (type === 's') {
          const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1]
          const idx = v ? Number(v) : NaN
          value = Number.isFinite(idx) ? (shared[idx] ?? '') : ''
        } else if (type === 'inlineStr' || type === 'str') {
          const t = c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1]
          value = t ?? ''
        } else {
          const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1]
          value = v ?? ''
        }
        cells.push({ ref, value })
      }
      // place by column letter
      const rowArr: string[] = []
      for (const cell of cells) {
        const col = cell.ref.replace(/\d/g, '')
        const idx = colToIndex(col)
        rowArr[idx] = cell.value
      }
      // trim trailing empties
      while (rowArr.length && rowArr[rowArr.length - 1] === undefined) rowArr.pop()
      rows.push(rowArr.map((v) => (v === undefined ? '' : v)))
    }
    sheets.push({ name, rows })
  }
  return sheets
}

function colToIndex(col: string): number {
  let n = 0
  for (let i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64)
  return n - 1
}

export async function parseXlsxFile(file: File | Blob): Promise<string> {
  const sheets = await readXlsxSheets(file)
  // pick sheet named 'Lançamento em massa' or with header containing Data+Descrição
  let sheet = sheets.find((s) => /lançamento em massa/i.test(s.name))
  if (!sheet) {
    sheet = sheets.find((s) => s.rows.some((r) => r.some((c) => /data/i.test(c)) && r.some((c) => /descri/i.test(c))))
  }
  if (!sheet) sheet = sheets[0]
  if (!sheet) return ''
  // convert rows to TSV, dropping rows where every cell is empty
  return sheet.rows
    .filter((r) => r.some((c) => c.trim() !== ''))
    .map((r) => r.join('\t'))
    .join('\n')
}

export function buildTemplateXlsx(): Uint8Array {
  // Minimal stored-zip xlsx with one sheet
  const encoder = new TextEncoder()
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData></sheetData></worksheet>`
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Lançamento em massa" sheetId="1" r:id="rId1"/></sheets></workbook>`
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`

  const entries: { name: string; data: Uint8Array }[] = [
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(relsXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) },
  ]

  // Build ZIP (stored, no compression) with CRC32
  function crc32(data: Uint8Array): number {
    let crc = 0xffffffff
    for (let i = 0; i < data.length; i++) {
      crc ^= data[i]
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    return (crc ^ 0xffffffff) >>> 0
  }

  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  const enc = new TextEncoder()
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const crc = crc32(e.data)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0, true)
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, e.data.length, true)
    lv.setUint32(22, e.data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)
    localParts.push(localHeader, e.data)

    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(centralHeader.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, e.data.length, true)
    cv.setUint32(24, e.data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    centralHeader.set(nameBytes, 46)
    centralParts.push(centralHeader)

    offset += localHeader.length + e.data.length
  }

  const centralOffset = offset
  let centralSize = 0
  for (const c of centralParts) centralSize += c.length
  const endRecord = new Uint8Array(22)
  const ev = new DataView(endRecord.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, centralOffset, true)
  ev.setUint16(20, 0, true)

  const total = offset + centralSize + 22
  const out = new Uint8Array(total)
  let pos = 0
  for (const p of localParts) { out.set(p, pos); pos += p.length }
  for (const c of centralParts) { out.set(c, pos); pos += c.length }
  out.set(endRecord, pos)
  return out
}

export function downloadTemplateXlsx(): void {
  const data = buildTemplateXlsx()
  const blob = new Blob([data as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Modelo-Financas-Pessoais.xlsx'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
