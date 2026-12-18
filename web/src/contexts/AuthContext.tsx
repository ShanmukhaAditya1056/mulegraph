import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { API_ORIGIN } from '../lib/api';
import type { Profile } from '../lib/roles';

interface AuthContextType {
  user: User | null;
  isVerified: boolean;
  loading: boolean;
  refreshUser: () => Promise<boolean>;
  /** Role and organisation from the API; null until loaded. */
  profile: Profile | null;
  profileFailed: boolean;
  /** The signed-in person is a bank customer: this application is for staff. */
  isCustomerAccount: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isVerified: false,
  loading: true,
  refreshUser: async () => false,
  profile: null,
  profileFailed: false,
  isCustomerAccount: false,
  refreshProfile: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [isCustomerAccount, setIsCustomerAccount] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsVerified(currentUser?.emailVerified ?? false);
      setProfile(null); // never show one person's access to the next
      setProfileFailed(false);
      setIsCustomerAccount(false);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const refreshProfile = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      let res;
      try {
        res = await axios.get(`${API_ORIGIN}/api/me`, { withCredentials: true });
      } catch (err) {
        // A token issued before the email was verified still says "unverified": get a fresh one and ask again.
        if (!axios.isAxiosError(err) || err.response?.status !== 403) throw err;
        await auth.currentUser?.getIdToken(true);
        res = await axios.get(`${API_ORIGIN}/api/me`, { withCredentials: true });
      }
      if (auth.currentUser?.uid !== uid) return; // someone else signed in meanwhile
      setProfile(res.data);
      setProfileFailed(false);
    } catch (err) {
      // A bank customer's token: not a failure to retry, this is simply the wrong application.
      if (axios.isAxiosError(err) && err.response?.data?.code === 'customer_account') {
        if (auth.currentUser?.uid === uid) { setIsCustomerAccount(true); setProfileFailed(true); }
        return;
      }
      console.error('Failed to load the profile', err);
      if (auth.currentUser?.uid === uid) setProfileFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!user || !isVerified) return;
    refreshProfile();
    // An Admin may have changed the role since: read it again on return to this tab.
    window.addEventListener('focus', refreshProfile);
    return () => window.removeEventListener('focus', refreshProfile);
  }, [user, isVerified, refreshProfile]);

  // An Admin can change someone's access while they work: the API then refuses, so load it again.
  useEffect(() => {
    const id = axios.interceptors.response.use(undefined, (error) => {
      const code = error?.response?.data?.code;
      if (['role_not_assigned', 'role_not_allowed', 'account_disabled'].includes(code)) refreshProfile();
      return Promise.reject(error);
    });
    return () => axios.interceptors.response.eject(id);
  }, [refreshProfile]);

  // user.reload() updates the same User object in place, so React state has to be set explicitly;
  // the ID token is refreshed too so the API sees the new email_verified claim.
  const refreshUser = async () => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload();
    if (current.emailVerified) await current.getIdToken(true);
    setIsVerified(current.emailVerified);
    return current.emailVerified;
  };

  return (
    <AuthContext.Provider value={{ user, isVerified, loading, refreshUser, profile, profileFailed, isCustomerAccount, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};
