import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider.jsx';
import AccountDialog from './auth/AccountDialog.jsx';
import TaskList from './tasks/TaskList.jsx';
import TaskPage from './tasks/TaskPage.jsx';
import ReportPage from './report/ReportPage.jsx';
import { ImageViewerProvider } from './ui/ImageViewer.jsx';
import { ToastProvider } from './ui/Toast.jsx';
import { MoonIcon } from './ui/icons.jsx';

function ThemeButton() {
  const root = document.documentElement;
  const [theme, setTheme] = useState(root.dataset.theme);
  const dark = theme === 'dark';
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    root.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]').content = next === 'dark' ? '#161513' : '#f7f5f0';
    setTheme(next);
    try {
      localStorage.setItem('tt-theme', next);
    } catch { /* приватный режим: тема просто не запомнится */ }
  };
  const label = dark ? 'Светлая тема' : 'Тёмная тема';
  return <button type="button" className="icon-btn" title={label} aria-label={label} onClick={toggle}><MoonIcon /></button>;
}

function Topbar() {
  const { me, openLogin, logout } = useAuth();
  const [account, setAccount] = useState(false);
  return (
    <header className="topbar">
      <div className="container topbar__inner">
        <Link className="logo" to="/" aria-label="blizu, список задач">
          <span className="logo__mark" aria-hidden="true" />
          <span className="logo__text">blizu</span>
        </Link>
        <nav className="menu">
          <NavLink to="/" end>Задачи</NavLink>
          <NavLink to="/report">Сводка</NavLink>
        </nav>
        <div className="topbar__actions">
          <ThemeButton />
          {me ? (
            <>
              <button type="button" className="user-name" title="Мой аккаунт" onClick={() => setAccount(true)}>{me.name}</button>
              <button type="button" className="btn btn--ghost btn--small" onClick={logout}>Выйти</button>
            </>
          ) : <button type="button" className="btn btn--ghost btn--small" onClick={openLogin}>Войти</button>}
        </div>
      </div>
      {account && me && <AccountDialog onClose={() => setAccount(false)} />}
    </header>
  );
}

// Старые ссылки вида /#ПМ-41 и /#49 открывают ту же задачу.
function Home() {
  const { hash } = useLocation();
  let ref = '';
  try {
    ref = decodeURIComponent(hash.slice(1)).trim();
  } catch { /* испорченный адрес: просто покажем список */ }
  if (/^(\p{L}{2}-)?\d+$/u.test(ref)) return <Navigate to={`/tickets/${ref.toLowerCase()}`} replace />;
  return <TaskList />;
}

function NotFound() {
  return <div className="container page"><div className="empty"><p className="empty__title">Такой страницы нет</p><Link to="/">К списку задач</Link></div></div>;
}

export default function App() {
  const { pathname } = useLocation();
  // Новую страницу открываем сверху. При возврате к списку браузер сам вернёт прежнее место.
  useEffect(() => { if (pathname !== '/') scrollTo(0, 0); }, [pathname]);
  return (
    <ToastProvider>
      <AuthProvider>
        <ImageViewerProvider>
          <Topbar />
          <main>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/tickets/:ref" element={<TaskPage />} />
              <Route path="/report" element={<ReportPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
        </ImageViewerProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
