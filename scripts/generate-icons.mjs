// Gera PNGs do ícone para PWA/iPhone (requer Node 18+ com canvas nativo ou sharp)
import { createCanvas } from 'canvas'
import fs from 'node:fs'
import path from 'node:path'

const sizes = [192, 512, 180, 167, 152, 120, 87, 80, 76, 60, 58, 40, 29, 20]
const outDir = path.join('public', 'icons')
fs.mkdirSync(outDir, { recursive: true })

function drawIcon(ctx, size) {
  const r = size * 0.22
  ctx.fillStyle = '#0f172a'
  ctx.beginPath()
  ctx.roundRect(0, 0, size, size, r)
  ctx.fill()

  // Linha principal (sinal de crescer)
  ctx.strokeStyle = '#34d399'
  ctx.lineWidth = size * 0.082
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  const cx = size * 0.5
  const cy = size * 0.6
  ctx.moveTo(cx - size * 0.3, cy + size * 0.1)
  ctx.lineTo(cx - size * 0.1, cy - size * 0.1)
  ctx.lineTo(cx + size * 0.04, cy + size * 0.02)
  ctx.lineTo(cx + size * 0.28, cy - size * 0.2)
  ctx.stroke()

  // Bolinha roxa
  ctx.fillStyle = '#818cf8'
  ctx.beginPath()
  ctx.arc(size * 0.78, size * 0.27, size * 0.05, 0, Math.PI * 2)
  ctx.fill()

  // Barrinha cinza embaixo
  ctx.fillStyle = '#334155'
  ctx.beginPath()
  ctx.roundRect(size * 0.2, size * 0.77, size * 0.6, size * 0.05, size * 0.025)
  ctx.fill()
}

for (const s of sizes) {
  const canvas = createCanvas(s, s)
  const ctx = canvas.getContext('2d')
  drawIcon(ctx, s)
  const buf = canvas.toBuffer('image/png')
  fs.writeFileSync(path.join(outDir, `icon-${s}.png`), buf)
  console.log(`icons/icon-${s}.png OK`)
}

// apple-touch-icon (180x180) - o iPhone usa este para tela de início
fs.copyFileSync(path.join(outDir, 'icon-180.png'), path.join('public', 'apple-touch-icon.png'))
console.log('public/apple-touch-icon.png OK')

// manifest com PNGs
const manifest = {
  name: "Finanças · Controle pessoal",
  short_name: "Finanças",
  description: "Controle financeiro pessoal com lançamentos, cartões, parcelas e resumo mensal.",
  start_url: ".",
  scope: ".",
  display: "standalone",
  orientation: "portrait-primary",
  background_color: "#0f172a",
  theme_color: "#0f172a",
  lang: "pt-BR",
  icons: sizes.map(s => ({
    src: `./icons/icon-${s}.png`,
    sizes: `${s}x${s}`,
    type: "image/png",
    purpose: "any maskable"
  })),
  // iOS não lê isso do manifest, mas deixamos para outros
  prefer_related_applications: false
}
fs.writeFileSync(path.join('public', 'manifest.webmanifest'), JSON.stringify(manifest, null, 2))
console.log('public/manifest.webmanifest atualizado')