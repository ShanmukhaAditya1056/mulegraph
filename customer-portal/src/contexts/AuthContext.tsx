import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { API_ORIGIN, CUSTOMER_API, problem } from '../lib/api';
import type { Customer } from '../lib/api';

/**
 * Where the signed-in person stands:
 *  signed_out, unverified (email not verified yet), loading, ready (a customer), staff (a staff account: wrong
 *  application), disabled (deactivated), error (the API could not be reached).
 */
export type Status = 'loading' | 'signed_out' | 'unverified' | 'ready' | 'staff' | 'disabled' | 'error';

interface AuthContextType {
  user: User | null;
  status: Status;
  customer: Customer | null;
  /** Reloads the Firebase user; returns true once the email is verified. */
  refreshUser: () => Promise<boolean>;
  refreshCustomer: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null, status: 'loading', customer: null, refreshUser: async () => false, refreshCustomer: async () => {}, logout: async () => {},
});
export const useAuth = () => useContext(AuthContext);

/** Makes the customers row if the person has none yet (the sign-up page does this too; this covers an interrupted sign-up). */
const register = () => axios.post(`${API_ORIGIN}/api/auth/customer/register-complete`, {});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [customer, setCustomer] = useState<Customer | null>(null);

  const load = useCallback(async (u: User) => {
    const uid = u.uid;
    const get = () => axios.get<Customer>(`${CUSTOMER_API}/me`);
    try {
      let res;
      try {
        res = await get();
      } catch (e) {
        const p = problem(e);
        if (p.code === 'not_a_customer') { await register(); res = await get(); }
        else if (p.code === 'email_not_verified') { await u.getIdToken(true); res = await get(); } // the token pre-dates the verification
        else throw e;
      }
      if (auth.currentUser?.uid !== uid) return; // someone else signed in meanwhile
      setCustomer(res.data);
      setStatus('ready');
    } catch (e) {
      if (auth.currentUser?.uid !== uid) return;
      const p = problem(e);
      setCustomer(null);
      setStatus(p.code === 'staff_account' ? 'staff' : p.code === 'account_disabled' ? 'disabled' : p.code === 'session_revoked' ? 'signed_out' : 'error');
      if (p.code === 'session_revoked') await signOut(auth);
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth, (u) => {
    setUser(u);
    setCustomer(null); // never show one person's data to the next
    if (!u) setStatus('signed_out');
    else if (!u.emailVerified) setStatus('unverified');
    else { setStatus('loading'); load(u); }
  }), [load]);

  const refreshUser = async () => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    if (current.emailVerified) { await current.getIdToken(true); setStatus('loading'); await load(current); }
    return current.emailVerified;
  };
  const refreshCustomer = useCallback(async () => { if (auth.currentUser) await load(auth.currentUser); }, [load]);
  const logout = async () => { await signOut(auth); };

  return <AuthContext.Provider value={{ user, status, customer, refreshUser, refreshCustomer, logout }}>{children}</AuthContext.Provider>;
};
