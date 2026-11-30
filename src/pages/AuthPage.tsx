import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Chrome, Wallet } from 'lucide-react'
import { useData } from '../context/DataContext'
import { Button, Card, CardHead, Field } from '../components/ui'
import { useToast } from '../components/Toast'
import { isSignupDisabled } from '../lib/supabase'

export function AuthPage() {
  const { mode, user, signIn, signInWithGoogle, signUp } = useData()
  const notify = useToast()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  if (mode === 'demo') return <Navigate to="/" replace />
  if (user) return <Navigate to="/" replace />

  const google = async () => {
    setBusy(true)
    try {
      await signInWithGoogle()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha ao entrar com Google.', true)
      setBusy(false)
    }
  }

  const submit = async () => {
    if (tab === 'signup' && isSignupDisabled) return
    setBusy(true)
    try {
      if (tab === 'login') {
        await signIn(email, password)
        notify('Bem-vindo de volta!')
      } else {
        await signUp(email, password)
        notify('Conta criada. Confirme seu e-mail, se necessário.')
      }
      navigate('/')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Falha na autenticação.', true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-card">
      <div className="brand" style={{ marginBottom: 24 }}>
        <div className="brand-mark"><Wallet size={20} /></div>
        <div>
          <div className="brand-title">Finanças</div>
          <div className="brand-subtitle">Controle pessoal</div>
        </div>
      </div>

      <Card>
        <CardHead
          title="Acesse seus dados"
          hint={isSignupDisabled ? 'Beta fechado · use o convite recebido' : 'Autenticação gerenciada pelo Supabase'}
        />
        <div className="card-body">
          {!isSignupDisabled && (
            <div className="tabs" style={{ marginTop: 12 }}>
              <button className={tab === 'login' ? 'active' : ''} onClick={() => setTab('login')}>Entrar</button>
              <button className={tab === 'signup' ? 'active' : ''} onClick={() => setTab('signup')}>Criar conta</button>
            </div>
          )}
          <div className="stack">
            <Field label="E-mail"><input className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
            <Field label="Senha"><input className="input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
            <Button variant="primary" onClick={() => void submit()} disabled={busy || !email || !password}>
              {busy ? 'Aguarde...' : tab === 'login' ? 'Entrar' : 'Criar conta'}
            </Button>
            <div className="row" style={{ gap: 10 }}>
              <span className="inline-note" style={{ flex: 1, textAlign: 'center' }}>ou</span>
            </div>
            <Button variant="ghost" onClick={() => void google()} disabled={busy}>
              <Chrome size={16} /> Entrar com Google
            </Button>
          </div>
          <p className="inline-note" style={{ marginTop: 16 }}>
            {isSignupDisabled
              ? 'Cadastro fechado: apenas e-mails convidados pelo administrador conseguem entrar.'
              : 'Sem configuração do Supabase, o app abre automaticamente em modo demo com dados fictícios.'}
          </p>
        </div>
      </Card>
    </div>
  )
}
