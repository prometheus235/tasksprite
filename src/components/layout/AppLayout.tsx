import { NavLink, Outlet } from 'react-router-dom'
import { Bell, CheckSquare, LayoutDashboard, Settings, Tags, Sticker } from 'lucide-react'
import { NotificationBanner } from './NotificationBanner'
import { StickerToast } from '../notifications/StickerToast'

const links = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/tasks', label: 'My Tasks', icon: CheckSquare },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/stickers', label: 'Sticker Library', icon: Sticker },
  { to: '/categories', label: 'Categories', icon: Tags },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppLayout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">T</span>
          <span>TaskSprite</span>
        </div>
        <nav className="nav-list" aria-label="Primary navigation">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="local-status"><span className="status-dot" />Stored locally</div>
      </aside>
      <main className="main-content">
        <NotificationBanner />
        <Outlet />
        <StickerToast />
      </main>
    </div>
  )
}
