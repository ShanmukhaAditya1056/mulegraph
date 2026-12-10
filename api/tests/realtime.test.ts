import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { io as connect } from 'socket.io-client';
import { attachRealtime, emit } from '../src/realtime';

let server: HttpServer;
let url: string;

beforeAll(async () => {
  server = createServer();
  attachRealtime(server, 'http://localhost:5173');
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Connects with the given token; resolves with 'connected' or the refusal message. */
const tryConnect = (token?: string) =>
  new Promise<{ result: string; socket: ReturnType<typeof connect> }>((resolve) => {
    const socket = connect(url, { transports: ['websocket'], reconnection: false, auth: token ? { token } : {} });
    socket.on('connect', () => resolve({ result: 'connected', socket }));
    socket.on('connect_error', (e) => resolve({ result: e.message, socket }));
  });

describe('Live updates', () => {
  it('refuses a connection without a token', async () => {
    const { result, socket } = await tryConnect();
    socket.close();
    expect(result).toBe('unauthorized');
  });

  it('refuses a forged token', async () => {
    const { result, socket } = await tryConnect('forged');
    socket.close();
    expect(result).toBe('unauthorized');
  });

  it('refuses an account whose email is not verified', async () => {
    const { result, socket } = await tryConnect('unverified:rt-u');
    socket.close();
    expect(result).toBe('email_not_verified');
  });

  it('lets a verified investigator in and delivers case updates', async () => {
    const { result, socket } = await tryConnect('verified:rt-ok');
    expect(result).toBe('connected');
    const received = new Promise((r) => socket.on('case_created', r));
    emit('case_created', { case_id: 'CAS-1234' });
    expect(await received).toEqual({ case_id: 'CAS-1234' });
    socket.close();
  });
});
