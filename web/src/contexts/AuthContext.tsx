import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '../lib/firebase';

interface AuthContextType {
  user: User | null;
  isVerified: boolean;
  loading: boolean;
  refreshUser: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isVerified: false,
  loading: true,
  refreshUser: async () => false,
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setIsVerified(currentUser?.emailVerified ?? false);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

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
    <AuthContext.Provider value={{ user, isVerified, loading, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};
