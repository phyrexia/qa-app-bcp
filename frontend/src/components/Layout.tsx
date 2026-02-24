import { Link, Outlet, useLocation } from 'react-router-dom';
import { Smartphone, LayoutDashboard } from 'lucide-react';

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/testing', label: 'App Testing', icon: Smartphone },
];

export default function Layout() {
  const { pathname } = useLocation();
  return (
    <div className="flex h-screen">
      {/* Sidebar */}
      <aside className="w-56 bg-gray-900 border-r border-gray-800 flex flex-col">
        <div className="p-4 font-bold text-lg text-cyan-400 border-b border-gray-800">
          QA APPs
        </div>
        <nav className="flex-1 p-2 space-y-1">
          {nav.map((n) => {
            const active = pathname === n.to;
            return (
              <Link
                key={n.to}
                to={n.to}
                className={`flex items-center gap-2 px-3 py-2 rounded text-sm ${
                  active ? 'bg-cyan-600/20 text-cyan-400' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <n.icon size={16} />
                {n.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto p-6">
        <Outlet />
      </main>
    </div>
  );
}