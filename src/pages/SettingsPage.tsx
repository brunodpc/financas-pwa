import { useRef, useState } from 'react'
import { Cloud, Download, Database, ExternalLink, Layers, RotateCcw, Upload } from 'lucide-react'
import { useData, TABLES } from '../context/DataContext'
import { Badge, Button, Card, CardHead, ConfirmDialog } from '../components/ui'
import { useToast } from '../components/Toast'
import { uploadBackupToDrive } from '../lib/drive'
import { dateToInput } from '../lib/format'
import type { DataSet } from '../types'

export function SettingsPage() {
  const { data, mode, user, resetDemo, importData, reapplyCatalogTemplate } = useData()
  const notify = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmTemplate, setConfirmTemplate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [templateBusy, setTemplateBusy] = useState(false)
  const [driveBusy, setDriveBusy] = useState(false)
  const [driveLink, setDriveLink] = useState<string | null>(null)

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `financas-export-${dateToInput(new Date())}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    notify('Backup JSON exportado.')
  }

  const sendToDrive = async () => {
    setDriveBusy(true)
    try {
      const file = await uploadBackupToDrive(data)
      setDriveLink(file.webViewLink ?? null)
      notify(`Backup ${file.name} enviado para o Drive.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao enviar para o Drive.', true)
    } finally {
      setDriveBusy(false)
    }
  }

  const handleImport = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>
      const invalid = TABLES.find((table) => !Array.isArray(parsed[table]))
      if (invalid) throw new Error(`Arquivo inválido: falta a tabela "${invalid}".`)
      await importData(parsed as DataSet)
      notify('Dados importados com sucesso.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao importar.', true)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const reset = async () => {
    setBusy(true)
    try {
      await resetDemo()
      notify('Dados de demonstração restaurados.')
      setConfirmReset(false)
    } finally {
      setBusy(false)
    }
  }

  const reapplyTemplate = async () => {
    setTemplateBusy(true)
    try {
      await reapplyCatalogTemplate()
      notify('Catálogo padrão reaplicado sem duplicar itens existentes.')
      setConfirmTemplate(false)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao reaplicar o catálogo padrão.', true)
    } finally {
      setTemplateBusy(false)
    }
  }

  const totalRecords = TABLES.reduce((sum, table) => sum + data[table].length, 0)

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Preferências</div>
          <h1 className="page-title">Ajustes</h1>
          <p className="page-subtitle">Modo de dados, backup e restauração.</p>
        </div>
      </div>

      <div className="grid two">
        <Card>
          <CardHead title="Armazenamento" hint="Origem dos dados exibidos no app" />
          <div className="card-body">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{mode === 'demo' ? 'Modo demo (local)' : 'Supabase (nuvem)'}</strong>
              <Badge tone={mode === 'demo' ? 'warning' : 'success'}>{mode === 'demo' ? 'navegador' : 'sincronizado'}</Badge>
            </div>
            <p className="inline-note" style={{ margin: '10px 0 0' }}>
              {mode === 'demo'
                ? 'Os dados ficam no localStorage deste navegador. Nenhuma informação é enviada para servidores. Os registros são fictícios.'
                : 'Os dados são gravados no Supabase com políticas de acesso por usuário (RLS).'}
            </p>
            <div className="row" style={{ marginTop: 16 }}>
              <Database size={16} color="var(--muted)" />
              <span className="inline-note">{totalRecords} registros em {TABLES.length} tabelas</span>
            </div>
          </div>
        </Card>

        <Card>
          <CardHead title="Aparência" hint="O tema é salvo neste navegador" />
          <div className="card-body">
            <p className="inline-note">
              Use o botão de lua/sol no topo da página para alternar entre tema claro e escuro.
            </p>
          </div>
        </Card>
      </div>

      <Card style={{ marginTop: 16 }}>
        <CardHead title="Backup e restauração" hint="Exporte ou importe todas as tabelas em um único arquivo JSON" />
        <div className="card-body">
          <div className="row" style={{ marginTop: 12 }}>
            <Button variant="ghost" onClick={exportJson}><Download size={16} /> Exportar JSON</Button>
            <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={16} /> Importar JSON</Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => void handleImport(event.target.files?.[0])}
            />
          </div>
          {mode === 'supabase' && user?.provider === 'google' && (
            <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <Button variant="ghost" onClick={() => void sendToDrive()} disabled={driveBusy}>
                  <Cloud size={16} /> {driveBusy ? 'Enviando...' : 'Enviar para o Drive'}
                </Button>
                {driveLink && (
                  <a className="button ghost" href={driveLink} target="_blank" rel="noreferrer">
                    <ExternalLink size={16} /> Abrir no Drive
                  </a>
                )}
              </div>
              <p className="inline-note" style={{ marginTop: 10 }}>
                Cria um arquivo JSON novo no seu Google Drive. O app só acessa arquivos criados por ele (escopo <code>drive.file</code>).
              </p>
            </div>
          )}
          <p className="inline-note" style={{ marginTop: 14 }}>
            A importação sobrescreve registros com o mesmo ID e mantém os demais. Use para migrar entre o modo demo e o Supabase.
          </p>
        </div>
      </Card>

      {mode === 'supabase' && (
        <Card style={{ marginTop: 16 }}>
          <CardHead title="Catálogo inicial" hint="Categorias, subcategorias e config do resumo aplicadas uma vez por conta" />
          <div className="card-body">
            <div className="row" style={{ gap: 10 }}>
              <Layers size={18} color="var(--muted)" />
              <strong>Catálogo padrão aplicado automaticamente no primeiro acesso</strong>
            </div>
            <p className="inline-note" style={{ margin: '10px 0 14px' }}>
              Você pode excluir e criar categorias, subcategorias e regras do resumo normalmente em <strong>Catálogos</strong>.
              Itens excluídos não reaparecem sozinhos no próximo login. Se quiser restaurar itens do padrão que apagou, use o botão abaixo.
            </p>
            <Button variant="ghost" onClick={() => setConfirmTemplate(true)} disabled={templateBusy}>
              <RotateCcw size={16} /> {templateBusy ? 'Aplicando...' : 'Reaplicar catálogo padrão'}
            </Button>
          </div>
        </Card>
      )}

      {mode === 'demo' && (
        <Card style={{ marginTop: 16 }}>
          <CardHead title="Zona de testes" hint="Restaura a base fictícia original" />
          <div className="card-body" style={{ marginTop: 12 }}>
            <Button variant="danger" onClick={() => setConfirmReset(true)} disabled={busy}>
              <RotateCcw size={16} /> Restaurar dados de demonstração
            </Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmTemplate}
        title="Reaplicar catálogo padrão?"
        message="Categorias, subcategorias e config do resumo do padrão que você excluiu serão recriadas. Itens que já existem com o mesmo nome não são duplicados."
        confirmLabel="Reaplicar"
        onConfirm={() => void reapplyTemplate()}
        onCancel={() => setConfirmTemplate(false)}
        busy={templateBusy}
      />

      <ConfirmDialog
        open={confirmReset}
        title="Restaurar dados demo?"
        message="Todas as alterações feitas neste navegador serão descartadas e substituídas pela base fictícia original."
        confirmLabel="Restaurar"
        onConfirm={() => void reset()}
        onCancel={() => setConfirmReset(false)}
        busy={busy}
      />
    </>
  )
}
