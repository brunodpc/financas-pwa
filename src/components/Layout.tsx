import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  CreditCard,
  Database,
  ListOrdered,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  Sun,
  Wallet,
  WandSparkles,
} from 'lucide-react'
import { useData } from '../context/DataContext'
import { Badge, Modal } from './ui'

const links = [
  { to: '/', label: 'Início', icon: BarChart3, end: true },
  { to: '/lancamentos', label: 'Lançamentos', icon: ListOrdered, end: false },
  { to: '/importar', label: 'Importar em massa', icon: WandSparkles, end: false },
  { to: '/parcelamentos', label: 'Parcelamentos', icon: CreditCard, end: false },
  { to: '/catalogos', label: 'Catálogos', icon: Database, end: false },
  { to: '/ajustes', label: 'Ajustes', icon: Settings, end: false },
]

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const stored = localStorage.getItem('financas:theme')
    if (stored === 'light' || stored === 'dark') return stored
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('financas:theme', theme)
  }, [theme])

  return { theme, toggle: () => setTheme((current) => (current === 'dark' ? 'light' : 'dark')) }
}

export function Layout() {
  const { mode, user, loading, authLoading, signOut } = useData()
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)

  useEffect(() => {
    setMoreOpen(false)
  }, [location.pathname])

  if (authLoading) {
    return (
      <div className="loading-screen">
        <div>
          <div className="spinner" />
          Conectando...
        </div>
      </div>
    )
  }

  if (mode === 'supabase' && !user) {
    return <NavigateToLogin />
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Wallet size={20} /></div>
          <div>
            <div className="brand-title">Finanças</div>
            <div className="brand-subtitle">Controle pessoal</div>
          </div>
        </div>

        <nav className="nav-group">
          <span className="nav-label">Navegação</span>
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <Icon size={18} /> {label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{mode === 'demo' ? 'Modo demo' : 'Conectado'}</strong>
            <Badge tone={mode === 'demo' ? 'warning' : 'success'}>{mode === 'demo' ? 'local' : 'nuvem'}</Badge>
          </div>
          <p style={{ margin: '8px 0 0' }}>
            {mode === 'demo'
              ? 'Dados fictícios salvos neste navegador. Configure o Supabase para sincronizar.'
              : user?.email}
          </p>
          {mode === 'supabase' && (
            <button className="button ghost sm" style={{ marginTop: 12 }} onClick={() => void signOut()}>
              <LogOut size={14} /> Sair
            </button>
          )}
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <Badge tone={mode === 'demo' ? 'warning' : 'success'}>
            {mode === 'demo' ? 'Demonstração · dados fictícios' : `Sincronizado · ${user?.email}`}
          </Badge>
          <span className="spacer" />
          {mode === 'supabase' && (
            <button className="icon-button" aria-label="Sair" onClick={() => void signOut()}>
              <LogOut size={17} />
            </button>
          )}
          <button className="icon-button" aria-label="Alternar tema" onClick={toggle}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        {loading && !user && mode === 'demo' ? (
          <div className="loading-screen" style={{ minHeight: '50vh' }}>
            <div>
              <div className="spinner" />
              Carregando dados...
            </div>
          </div>
        ) : (
          <Outlet />
        )}
      </main>

      <nav className="bottom-nav">
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
          <BarChart3 size={20} /> Início
        </NavLink>
        <NavLink to="/lancamentos" className={({ isActive }) => (isActive ? 'active' : '')}>
          <ListOrdered size={20} /> Lançamentos
        </NavLink>
        <button className="fab" aria-label="Novo lançamento" onClick={() => navigate('/lancamentos/novo')}>
          <Plus size={24} />
        </button>
        <NavLink to="/parcelamentos" className={({ isActive }) => (isActive ? 'active' : '')}>
          <CreditCard size={20} /> Parcelamentos
        </NavLink>
        <button
          className={['importar', 'catalogos', 'ajustes'].some((segment) => location.pathname.includes(segment)) ? 'active' : ''}
          aria-label="Mais opções"
          onClick={() => setMoreOpen(true)}
        >
          <Menu size={20} /> Mais
        </button>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Menu">
        <div style={{ display: 'grid', gap: 10 }}>
          <NavLink to="/importar" className="more-link" onClick={() => setMoreOpen(false)}>
            <WandSparkles size={20} /> <span><strong>Importar em massa</strong><small>CSV, PDF e Excel</small></span>
          </NavLink>
          <NavLink to="/catalogos" className="more-link" onClick={() => setMoreOpen(false)}>
            <Database size={20} /> <span><strong>Catálogos</strong><small>Categorias, cartões, contas e pessoas</small></span>
          </NavLink>
          <NavLink to="/ajustes" className="more-link" onClick={() => setMoreOpen(false)}>
            <Settings size={20} /> <span><strong>Ajustes</strong><small>Tema, backup e restauração</small></span>
          </NavLink>
          <NavLink to="/parcelamentos" className="more-link" onClick={() => setMoreOpen(false)}>
            <CreditCard size={20} /> <span><strong>Parcelamentos</strong><small>Compras parceladas por cartão</small></span>
          </NavLink>
        </div>
      </Modal>
    </div>
  )
}

function NavigateToLogin() {
  const navigate = useNavigate()
  useEffect(() => {
    navigate('/login', { replace: true })
  }, [navigate])
  return null
}
