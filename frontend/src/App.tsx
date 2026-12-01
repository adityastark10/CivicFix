import { lazy, Suspense, type ReactElement } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, isStaff, useAuth } from './auth/AuthContext'
import Layout from './components/Layout'
import { Landing, HomePage } from './pages/HomePages'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import RecordsList from './pages/RecordsList'
import RecordDetailPage from './pages/RecordDetail'
import AnalyticsPage from './pages/AnalyticsPage'
import AdminPage from './pages/AdminPage'
import NotificationsPage from './pages/NotificationsPage'
import { Loading } from './components/ui'

// The map (Leaflet) is the heaviest dependency, so it is loaded only when needed.
const RecordForm = lazy(() => import('./pages/RecordForm'))
const MapPage = lazy(() => import('./pages/MapPage'))

// Route guards only improve the experience; the server enforces every permission.
function Guard({ children, role }: { children: ReactElement; role?: 'citizen' | 'staff' | 'admin' }) {
  const { user, loading } = useAuth(); const loc = useLocation()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (role === 'citizen' && isStaff(user)) return <Navigate to="/home" replace />
  if (role === 'staff' && !isStaff(user)) return <Navigate to="/home" replace />
  if (role === 'admin' && !['dept_admin', 'super_admin'].includes(user.role)) return <Navigate to="/home" replace />
  return children
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/map" element={<MapPage />} />
            <Route path="/home" element={<Guard><HomePage /></Guard>} />
            <Route path="/report-issue" element={<Guard role="citizen"><RecordForm kind="issue" /></Guard>} />
            <Route path="/request-facility" element={<Guard role="citizen"><RecordForm kind="facility" /></Guard>} />
            <Route path="/issues" element={<Guard><RecordsList kind="issue" /></Guard>} />
            <Route path="/issues/:id" element={<Guard><RecordDetailPage kind="issue" /></Guard>} />
            <Route path="/facility-requests" element={<Guard><RecordsList kind="facility" /></Guard>} />
            <Route path="/facility-requests/:id" element={<Guard><RecordDetailPage kind="facility" /></Guard>} />
            <Route path="/analytics" element={<Guard role="staff"><AnalyticsPage /></Guard>} />
            <Route path="/admin" element={<Guard role="admin"><AdminPage /></Guard>} />
            <Route path="/notifications" element={<Guard><NotificationsPage /></Guard>} />
            <Route path="/dashboard" element={<Navigate to="/home" replace />} />
            <Route path="*" element={<div className="empty">That page does not exist. <a href="/">Go home</a>.</div>} />
          </Route>
        </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  )
}
