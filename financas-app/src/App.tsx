import { lazy, Suspense } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DataProvider } from './context/DataContext'
import { ToastProvider } from './components/Toast'
import { Layout } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { TransactionFormPage } from './pages/TransactionFormPage'
import { CatalogsPage } from './pages/CatalogsPage'
import { SettingsPage } from './pages/SettingsPage'
import { AuthPage } from './pages/AuthPage'

const BulkImportPage = lazy(() => import('./pages/BulkImportPage').then((module) => ({ default: module.BulkImportPage })))
const ParcelamentosPage = lazy(() => import('./pages/ParcelamentosPage').then((module) => ({ default: module.ParcelamentosPage })))

export default function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <DataProvider>
          <Routes>
            <Route path="/login" element={<AuthPage />} />
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="lancamentos" element={<TransactionsPage />} />
              <Route path="lancamentos/novo" element={<TransactionFormPage />} />
              <Route path="lancamentos/:id/editar" element={<TransactionFormPage />} />
              <Route path="importar" element={<Suspense fallback={<div className="loading-screen"><div><div className="spinner" />Carregando importador...</div></div>}><BulkImportPage /></Suspense>} />
              <Route path="parcelamentos" element={<Suspense fallback={<div className="loading-screen"><div><div className="spinner" />Carregando parcelamentos...</div></div>}><ParcelamentosPage /></Suspense>} />
              <Route path="catalogos" element={<CatalogsPage />} />
              <Route path="ajustes" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </DataProvider>
      </ToastProvider>
    </HashRouter>
  )
}
