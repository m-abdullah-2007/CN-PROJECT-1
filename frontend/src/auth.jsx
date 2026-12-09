import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // GET /auth/me tells the UI who is logged in (the cookie itself is HttpOnly).
  const refresh = useCallback(async () => {
    try {
      const u = await api('/auth/me');
      setUser(u);
      return u;
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        setUser(null);
        return null;
      }
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, []);

  const login = async (username, password) => {
    await api('/auth/login', { method: 'POST', body: { username, password } });
    return refresh();
  };

  const register = async (username, password) => {
    await api('/auth/register', { method: 'POST', body: { username, password } });
    return login(username, password);
  };

  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthCtx.Provider value={{ user, loading, login, register, logout, refresh }}>
      {children}
    </AuthCtx.Provider>
  );
}
