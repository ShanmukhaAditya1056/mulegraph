import axios from 'axios';
import { auth } from './firebase';

/** Base URL of the MuleGraph API (no trailing slash). */
export const API_ORIGIN: string = import.meta.env.VITE_API_URL ?? 'http://localhost:5000';
export const CUSTOMER_API = `${API_ORIGIN}/api/customer`;

// The signed-in customer's Firebase token goes only to our own API.
axios.interceptors.request.use(async (config) => {
  const user = auth.currentUser;
  if (user && (config.url ?? '').startsWith(API_ORIGIN)) {
    config.headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
    config.headers.set('X-Client', 'web');
  }
  return config;
});

export interface ApiProblem { message: string; code?: string; status?: number }

/** One shape for every failure: the server's message and code, or a plain network message. */
export const problem = (e: unknown, fallback = 'Something went wrong. Try again.'): ApiProblem => {
  if (axios.isAxiosError(e)) {
    if (!e.response) return { message: 'Could not reach the service. Check your connection and try again.', code: 'network' };
    const data = e.response.data as { error?: string; code?: string } | undefined;
    return { message: data?.error ?? fallback, code: data?.code, status: e.response.status };
  }
  return { message: fallback };
};

export const inr = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface Customer { id: number; email: string; displayName: string; phone: string | null; phoneVerified: boolean; emailUpdates: boolean; createdAt: string }
export interface Report {
  ref: string; status: 'received' | 'verified' | 'not_accepted' | 'withdrawn'; bank: string; utr: string; amount: number;
  scamType: string; submittedAt: string; files: number; canWithdraw: boolean;
}
