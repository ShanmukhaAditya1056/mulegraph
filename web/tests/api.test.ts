import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';

const ioMock = vi.fn((_url: string, _opts: any) => ({ on: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: (url: string, opts: any) => ioMock(url, opts) }));

import { auth } from '../src/lib/firebase';
import { API_ORIGIN, connectSocket } from '../src/lib/api';

const signIn = (token: string | Error) => {
  (auth as any).currentUser = {
    getIdToken: vi.fn(() => (token instanceof Error ? Promise.reject(token) : Promise.resolve(token))),
  };
};

/** Runs a request config through the axios interceptors without sending anything. */
const intercept = async (url: string) => {
  const handlers = (axios.interceptors.request as any).handlers.filter(Boolean);
  let config: any = { url, headers: new axios.AxiosHeaders() };
  for (const h of handlers) config = await h.fulfilled(config);
  return config.headers.get('Authorization');
};

beforeEach(() => {
  (auth as any).currentUser = null;
  ioMock.mockClear();
});

describe('API requests', () => {
  it('send the investigator\'s token to the MuleGraph API', async () => {
    signIn('token-123');
    expect(await intercept(`${API_ORIGIN}/api/incidents`)).toBe('Bearer token-123');
  });

  it('never send the token to other websites', async () => {
    signIn('token-123');
    expect(await intercept('https://example.com/api/incidents')).toBeUndefined();
  });

  it('send no token when nobody is signed in', async () => {
    expect(await intercept(`${API_ORIGIN}/api/incidents`)).toBeUndefined();
  });
});

describe('Live updates connection', () => {
  const authPayload = () =>
    new Promise((resolve) => {
      connectSocket();
      const opts = ioMock.mock.calls.at(-1)![1];
      opts.auth(resolve);
    });

  it('connects to the API origin', () => {
    connectSocket();
    expect(ioMock.mock.calls[0][0]).toBe(API_ORIGIN);
  });

  it('sends a fresh token on every connect', async () => {
    signIn('fresh-token');
    expect(await authPayload()).toEqual({ token: 'fresh-token' });
  });

  it('sends nothing when signed out', async () => {
    expect(await authPayload()).toEqual({});
  });

  it('sends nothing if the token cannot be fetched', async () => {
    signIn(new Error('offline'));
    expect(await authPayload()).toEqual({});
  });
});
