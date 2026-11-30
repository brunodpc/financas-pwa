import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DataProvider } from './context/DataContext'
import { ToastProvider } from './components/Toast'
import { Layout } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { TransactionFormPage } from './pages/TransactionFormPage'
import { CatalogsPage } from './pages/CatalogsPage'
import { SettingsPage } from './pages/SettingsPage'
import { AuthPage } from './pages/AuthPage'

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <DataProvider>
          <Routes>
            <Route path="/login" element={<AuthPage />} />
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="lancamentos" element={<TransactionsPage />} />
              <Route path="lancamentos/novo" element={<TransactionFormPage />} />
              <Route path="lancamentos/:id/editar" element={<TransactionFormPage />} />
              <Route path="catalogos" element={<CatalogsPage />} />
              <Route path="ajustes" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </DataProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
