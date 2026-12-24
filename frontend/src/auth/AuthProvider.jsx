import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler } from '../api.js';
import { useToast } from '../ui/Toast.jsx';
import LoginDialog from './LoginDialog.jsx';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

// Обёртка всей страницы: знает, кто вошёл, и показывает окно входа, когда оно нужно.
// Автора задач и сообщений сервер берёт из входа, вписать чужое имя нельзя.
export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false); // само окно «Мой аккаунт» рисует шапка
  const toast = useToast();
  const openLogin = useCallback(() => setLoginOpen(true), []);

  useEffect(() => {
    api.me().then(({ user }) => setMe(user)).catch(() => {}); // сервер недоступен: об этом скажет список задач
    setUnauthorizedHandler(() => {
      setMe(null);
      setAccountOpen(false);
      setLoginOpen(true);
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
      setMe(null);
      toast('Вы вышли');
    } catch (err) {
      toast(err.message, true);
    }
  }, [toast]);

  const value = useMemo(() => ({ me, setMe, openLogin, logout, accountOpen, setAccountOpen }), [me, openLogin, logout, accountOpen]);
  return (
    <AuthContext.Provider value={value}>
      {children}
      {loginOpen && (
        <LoginDialog
          onClose={() => setLoginOpen(false)}
          onLogin={(user) => {
            setMe(user);
            setLoginOpen(false);
            toast(`Вы вошли как ${user.name}`);
          }}
        />
      )}
    </AuthContext.Provider>
  );
}
