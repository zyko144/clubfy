import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, clubs: [] });

  const refresh = useCallback(async () => {
    try {
      const d = await api.get('/auth/me');
      setState({ loading: false, user: d.user, clubs: d.clubs });
      return d;
    } catch {
      setState({ loading: false, user: null, clubs: [] });
      return null;
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    setState({ loading: false, user: null, clubs: [] });
  };

  return <AuthCtx.Provider value={{ ...state, refresh, logout }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
