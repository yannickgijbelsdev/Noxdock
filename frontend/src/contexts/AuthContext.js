import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [staff, setStaff] = useState(null);
  const [loading, setLoading] = useState(true);
  const check = useCallback(async () => {
    try { const { data } = await api.get('/auth/me'); setStaff(data.staff); }
    catch { setStaff(null); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { check(); }, [check]);
  const logout = async () => { try { await api.post('/auth/logout'); } catch { /* signed out anyway */ } setStaff(null); };
  return <Ctx.Provider value={{ staff, setStaff, loading, check, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
