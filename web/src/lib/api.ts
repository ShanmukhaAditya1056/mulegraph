import axios from 'axios';
import { io, Socket } from 'socket.io-client';
import { auth } from './firebase';

/** Base URL of the MuleGraph API (no trailing slash). */
export const API_ORIGIN: string = import.meta.env.VITE_API_URL ?? 'http://localhost:5000';

// Send the signed-in investigator's Firebase ID token with every request to the
// MuleGraph API, so the API knows who is calling. The same Firebase account is used
// on mobile, which makes "my cases" the same on both. Requests to other hosts are
// left untouched so the token never leaves our API.
axios.interceptors.request.use(async (config) => {
  const url = config.url ?? '';
  const user = auth.currentUser;
  if (user && url.startsWith(API_ORIGIN)) {
    const token = await user.getIdToken();
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});

/** Live updates from the API. The server only accepts signed-in investigators, so a
 * fresh ID token is sent on every connect and reconnect. */
export const connectSocket = (): Socket =>
  io(API_ORIGIN, {
    auth: (cb) => {
      const user = auth.currentUser;
      if (!user) return cb({});
      user.getIdToken().then((token) => cb({ token })).catch(() => cb({}));
    },
  });
