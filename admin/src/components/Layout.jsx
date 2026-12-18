import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { isAdmin } from '../lib/auth'
import logoAmarelo from '../assets/logo-dubon-amarelo.svg'

const NAV = [
  { to: '/pedidos',       icon: '📋', label: 'Pedidos',      adminOnly: false },
  { to: '/encomendas',    icon: '📦', label: 'Encomendas',   adminOnly: false },
  { to: '/cardapio',      icon: '🍦', label: 'Cardápio',     adminOnly: false },
  { to: '/entregadores',  icon: '🛵', label: 'Entregadores', adminOnly: false },
  { to: '/cartao',        icon: '💳', label: 'Cartão',       adminOnly: false },
  { to: '/balcao',        icon: '🏪', label: 'Balcão',       adminOnly: true  },
  { to: '/caixa',         icon: '💰', label: 'Caixa',        adminOnly: true  },
  { to: '/configuracoes', icon: '⚙️', label: 'Config.',      adminOnly: true  },
  { to: '/relatorios',    icon: '📊', label: 'Relatórios',   adminOnly: true  },
]

function useDarkMode() {
  const [dark, setDark] = useState(() => localStorage.getItem('dubon_dark') === '1')

  useEffect(() => {
    const html = document.documentElement
    if (dark) {
      html.classList.add('dark')
      localStorage.setItem('dubon_dark', '1')
    } else {
      html.classList.remove('dark')
      localStorage.setItem('dubon_dark', '0')
    }
  }, [dark])

  return [dark, () => setDark(d => !d)]
}

function DarkToggle({ dark, toggle, className = '' }) {
  return (
    <button
      onClick={toggle}
      title={dark ? 'Modo claro' : 'Modo escuro'}
      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${className}`}
    >
      <span className="text-base">{dark ? '☀️' : '🌙'}</span>
      <span className="hidden lg:inline">{dark ? 'Claro' : 'Escuro'}</span>
    </button>
  )
}

export default function Layout() {
  const navigate = useNavigate()
  const [dark, toggleDark] = useDarkMode()
  const admin = isAdmin()
  const visibleNav = NAV.filter(n => !n.adminOnly || admin)

  function logout() {
    localStorage.removeItem('dubon_token')
    localStorage.removeItem('dubon_role')
    navigate('/login')
  }

  const linkClass = ({ isActive }) =>
    'flex items-center gap-3 px-4 py-2.5 rounded-lg mb-0.5 text-sm font-medium transition-colors ' +
    (isActive ? 'bg-white/20 text-white' : 'text-blue-200 hover:bg-white/10 hover:text-white')

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex">
      {/* ── Sidebar desktop ── */}
      <aside className="hidden lg:flex flex-col w-56 bg-brand min-h-screen fixed left-0 top-0 z-40">
        <div className="p-5 border-b border-white/10">
          <img src={logoAmarelo} alt="Dubon" className="h-10 w-auto" />
          <div className="text-xs text-blue-300 mt-0.5">Painel Administrativo</div>
        </div>
        <nav className="flex-1 p-3">
          {visibleNav.map(({ to, icon, label }) => (
            <NavLink key={to} to={to} className={linkClass}>
              <span className="text-base">{icon}</span>
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-3 border-t border-white/10 space-y-1">
          <DarkToggle
            dark={dark}
            toggle={toggleDark}
            className="w-full text-blue-200 hover:bg-white/10 hover:text-white"
          />
          <button
            onClick={logout}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium text-blue-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            <span>🚪</span>
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {/* ── Conteúdo principal ── */}
      <div className="flex-1 lg:ml-56 pb-20 lg:pb-0">
        {/* Header mobile */}
        <header className="lg:hidden bg-brand text-white px-4 py-3 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <img src={logoAmarelo} alt="Dubon" className="h-7 w-auto" />
            <span className="text-xs text-blue-200 font-medium">Admin</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleDark}
              className="text-blue-200 text-base px-2 py-1 rounded"
              title={dark ? 'Modo claro' : 'Modo escuro'}
            >
              {dark ? '☀️' : '🌙'}
            </button>
            <button onClick={logout} className="text-blue-200 text-sm font-medium">
              Sair
            </button>
          </div>
        </header>

        <main className="p-4 lg:p-6 max-w-5xl mx-auto">
          <Outlet />
        </main>
      </div>

      {/* ── Nav inferior mobile/tablet ── */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 flex z-30 shadow-lg">
        {visibleNav.map(({ to, icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              'flex-1 flex flex-col items-center py-2 gap-0.5 text-xs transition-colors ' +
              (isActive ? 'text-brand font-semibold' : 'text-gray-400')
            }
          >
            <span className="text-xl">{icon}</span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
