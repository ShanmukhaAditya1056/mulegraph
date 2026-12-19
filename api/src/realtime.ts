import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { adminAuth } from './config/firebase';
import { loadInvestigator } from './middleware/user';
import { query } from './db/postgres';
import { CASE_READERS, SEES_ALL } from './lib/roles';

let io: Server | null = null;

// Rooms. The server puts each socket in its rooms; clients cannot join any themselves.
const EVERYTHING = 'all';
export const paymentRooms = (orgIds: number[]) => [`payments:${EVERYTHING}`, ...orgIds.map((id) => `payments:${id}`)];
export const caseRooms = (orgId: number) => [`cases:${EVERYTHING}`, `cases:${orgId}`];
/** A bank's own desk (bank analysts): told when an approved action request waits for it. */
export const deskRoom = (bankOrgId: number) => `desk:${bankOrgId}`;
/** One customer's own notices. A customer's socket joins this and nothing institutional. */
export const customerRoom = (customerId: number) => `customer:${customerId}`;

/**
 * Starts Socket.IO on the HTTP server. Live updates only reach signed-in, active users with a
 * role, and active customers: the client sends its Firebase ID token in the handshake (socket.handshake.auth.token).
 */
export const attachRealtime = (server: HttpServer, origin: string) => {
  io = new Server(server, { cors: { origin: [origin, process.env.CUSTOMER_ORIGIN || 'http://localhost:5174'], methods: ['GET', 'POST'], credentials: true } });
  io.use(async (socket, next) => {
    try {
      const decoded = await adminAuth.verifyIdToken(String(socket.handshake.auth?.token ?? ''));
      if (!decoded.email_verified) return next(new Error('email_not_verified'));
      const customer = (await query('SELECT id, active, session_epoch, session_epoch_at FROM customers WHERE firebase_uid = $1', [decoded.uid])).rows[0];
      if (customer) {
        if (!customer.active) return next(new Error('account_disabled'));
        if (customer.session_epoch > 0 && decoded.iat * 1000 < new Date(customer.session_epoch_at).getTime() - 1000) return next(new Error('unauthorized'));
        socket.data.rooms = [`user:${decoded.uid}`, customerRoom(customer.id)];
        return next();
      }
      const me = await loadInvestigator(decoded);
      if (!me.active) return next(new Error('account_disabled'));
      if (!me.role) return next(new Error('role_not_assigned'));
      const scope = SEES_ALL.includes(me.role) ? EVERYTHING : me.orgId;
      socket.data.rooms = [`user:${me.uid}`, `payments:${scope}`, ...(CASE_READERS.includes(me.role) ? [`cases:${scope}`] : []), ...(me.role === 'bank_analyst' ? [deskRoom(me.orgId!)] : []), ...(me.role === 'admin' ? ['admins'] : [])];
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    socket.join(socket.data.rooms);
    console.log('Client connected:', socket.id);
    socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
  });
  return io;
};

/** Sends an event to these rooms. Does nothing before attachRealtime. */
export const emit = (event: string, data: unknown, rooms: string[]) => {
  io?.to(rooms).emit(event, data);
};

/** Closes a user's live connections, so a changed role or a disabled account takes effect now. */
export const disconnectUser = (uid: string) => {
  io?.in(`user:${uid}`).disconnectSockets(true);
};
