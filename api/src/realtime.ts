import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { adminAuth } from './config/firebase';

let io: Server | null = null;

/**
 * Starts Socket.IO on the HTTP server. Live updates only reach signed-in
 * investigators: the client sends its Firebase ID token in the handshake
 * (socket.handshake.auth.token).
 */
export const attachRealtime = (server: HttpServer, origin: string) => {
  io = new Server(server, { cors: { origin, methods: ['GET', 'POST'], credentials: true } });
  io.use(async (socket, next) => {
    try {
      const decoded = await adminAuth.verifyIdToken(String(socket.handshake.auth?.token ?? ''));
      if (!decoded.email_verified) return next(new Error('email_not_verified'));
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
  });
  return io;
};

/** Sends an event to every connected client. Does nothing before attachRealtime. */
export const emit = (event: string, data: unknown) => {
  io?.emit(event, data);
};
