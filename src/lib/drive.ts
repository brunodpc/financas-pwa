import { supabase } from './supabase'

export interface DriveBackupResult {
  id: string
  name: string
  webViewLink?: string
}

/**
 * Envia um backup JSON para o Google Drive do usuário usando o token de acesso
 * obtido no login com Google. O escopo `drive.file` só permite ver/criar arquivos
 * gerados por este app — o app não lê o Drive inteiro.
 */
export async function uploadBackupToDrive(dataset: unknown): Promise<DriveBackupResult> {
  if (!supabase) throw new Error('O backup no Drive exige o modo Supabase.')

  const { data } = await supabase.auth.getSession()
  const token = data.session?.provider_token
  if (!token) throw new Error('Entre com Google para enviar o backup ao Drive.')

  const name = `financas-${new Date().toISOString().slice(0, 10)}.json`
  const boundary = `financas-${Math.random().toString(16).slice(2)}`
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n`,
    new Blob([JSON.stringify({ name, mimeType: 'application/json' })], { type: 'application/json' }),
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`,
    new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' }),
    `\r\n--${boundary}--\r\n`,
  ])

  const response = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  )

  if (!response.ok) {
    const detail = await response.text()
    if (detail.includes('SCOPE_INSUFFICIENT') || detail.includes('insufficient authentication scopes')) {
      throw new Error('Saia e entre com Google novamente, aprovando o acesso ao Drive nesta sessão.')
    }
    if (detail.includes('has not been used') || detail.includes('is disabled')) {
      throw new Error('Ative a Google Drive API no projeto do Google Cloud e tente novamente.')
    }
    throw new Error(detail.length > 180 ? 'Falha ao enviar para o Drive. Tente novamente.' : detail)
  }

  return (await response.json()) as DriveBackupResult
}
