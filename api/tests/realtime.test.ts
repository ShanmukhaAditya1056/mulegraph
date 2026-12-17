import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { io as connect } from 'socket.io-client';
import { attachRealtime, caseRooms, disconnectUser, emit, paymentRooms } from '../src/realtime';
import { db, grant } from './helpers';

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
    const org = (await db('SELECT id FROM organizations WHERE is_default')).rows[0].id;
    emit('case_created', { case_id: 'CAS-1234' }, caseRooms(org));
    expect(await received).toEqual({ case_id: 'CAS-1234' });
    socket.close();
  });

  it('refuses users without a role and disabled users', async () => {
    const waiting = await tryConnect('verified:new-rt');
    expect(waiting.result).toBe('role_not_assigned');
    await grant('rt-off', 'investigator');
    await db(`UPDATE users SET active = false WHERE firebase_uid = 'rt-off'`);
    const off = await tryConnect('verified:rt-off');
    expect(off.result).toBe('account_disabled');
    waiting.socket.close();
    off.socket.close();
  });

  it('sends each event only to the organisations and roles that may see it', async () => {
    const own = (await db('SELECT id FROM organizations WHERE is_default')).rows[0].id;
    const other = (await db(`INSERT INTO organizations (name) VALUES ('Realtime bank') RETURNING id`)).rows[0].id;
    const people = { own: ['investigator', own], analyst: ['bank_analyst', own], other: ['supervisor', other], auditor: ['auditor', own] };
    const got: Record<string, string[]> = {};
    const sockets: ReturnType<typeof connect>[] = [];
    for (const [who, [role, org]] of Object.entries(people)) {
      await grant(`rt-${who}`, role, org);
      const { result, socket } = await tryConnect(`verified:rt-${who}`);
      expect(result).toBe('connected');
      got[who] = [];
      for (const event of ['new_transaction', 'case_created']) socket.on(event, (d: any) => got[who].push(d.n));
      sockets.push(socket);
    }
    const all = Promise.all(sockets.map((s) => new Promise<void>((r) => s.on('done', () => r()))));
    emit('new_transaction', { n: 'pay-own' }, paymentRooms([own]));
    emit('new_transaction', { n: 'pay-both' }, paymentRooms([own, other]));
    emit('case_created', { n: 'case-own' }, caseRooms(own));
    emit('done', null, paymentRooms([own, other]));
    await all;
    expect(got).toEqual({
      own: ['pay-own', 'pay-both', 'case-own'],
      analyst: ['pay-own', 'pay-both'],
      other: ['pay-both'],
      auditor: ['pay-own', 'pay-both', 'case-own'],
    });
    sockets.forEach((s) => s.close());
  });

  it('closes the connections of a user whose access changes', async () => {
    const { socket } = await tryConnect('verified:rt-kick');
    const closed = new Promise<void>((r) => socket.on('disconnect', () => r()));
    disconnectUser('rt-kick');
    await closed;
  });
});
