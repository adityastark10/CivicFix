import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { isStaff, useAuth } from '../auth/AuthContext'
import { get } from '../api/client'

export default function Layout() {
  const { user, logout } = useAuth()
  const nav = useNavigate(); const loc = useLocation()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  useEffect(() => { setOpen(false) }, [loc.pathname])
  useEffect(() => {
    if (!user) { setUnread(0); return }
    get('/notifications').then((r) => setUnread(r.unread)).catch(() => {})
  }, [user, loc.pathname])
  const canAdmin = user && (user.role === 'dept_admin' || user.role === 'super_admin')
  const label = (t: string) => ({ children: t })
  void label
  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="app-header">
        <div className="inner">
          <Link to="/" className="brand"><span className="brand-mark" aria-hidden="true">🏙️</span> CivicFix</Link>
          <button className="btn small nav-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
          <nav id="main-nav" className={`nav ${open ? 'open' : ''}`} aria-label="Main">
            {user && <NavLink to="/home">Home</NavLink>}
            {user && !isStaff(user) && <NavLink to="/issues">My issue reports</NavLink>}
            {user && !isStaff(user) && <NavLink to="/facility-requests">My facility requests</NavLink>}
            {isStaff(user) && <NavLink to="/issues">Issue queue</NavLink>}
            {isStaff(user) && <NavLink to="/facility-requests">Facility queue</NavLink>}
            <NavLink to="/map">City map</NavLink>
            {isStaff(user) && <NavLink to="/analytics">Insights</NavLink>}
            {canAdmin && <NavLink to="/admin">Admin</NavLink>}
            {user && <NavLink to="/notifications">Notifications{unread > 0 && <span className="badge-count" aria-label={`${unread} unread`}>{unread}</span>}</NavLink>}
            {user ? (
              <button className="linklike" onClick={async () => { await logout(); nav('/login') }}>Sign out ({user.fullName.split(' ')[0]})</button>
            ) : (<><NavLink to="/login">Sign in</NavLink><NavLink to="/register">Register</NavLink></>)}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}><Outlet /></main>
    </>
  )
}
