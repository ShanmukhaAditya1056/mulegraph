import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

dotenv.config();

const app = express();
const port = process.env.PORT || 5000;

// Security Middleware
app.use(helmet());
app.use(cookieParser());
app.use(cors({
  origin: 'http://localhost:5173', // Strict origin for frontend
  credentials: true, // Allow cookies
}));
app.use(express.json({ limit: '100kb' }));

// Basic health check route
import { testConnection, query } from './db/postgres';
import { testNeo4jConnection } from './db/neo4j';
import authRoutes from './routes/auth';
import dashboardRoutes from './routes/dashboard';
import transactionRoutes from './routes/transactions';
import accountRoutes from './routes/accounts';
import incidentRoutes from './routes/incidents';
import { startSimulation, stopSimulation } from './services/simulator';
import analysisRoutes from './routes/analysis';
import networkRoutes from './routes/networks';
import evidenceRoutes from './routes/evidence';
import investigationRoutes from './routes/investigations';
import reportRoutes from './routes/reports';
import alertRoutes from './routes/alerts';
import meRoutes from './routes/me';
import { identifyInvestigator, requireInvestigator } from './middleware/user';
import { adminAuth } from './config/firebase';

// The only route open without signing in.
app.get('/api/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'MuleGraph API' });
});

// Every other /api route needs a signed-in investigator with a verified email
// (the same Firebase account works on web and mobile).
app.use('/api/', identifyInvestigator, requireInvestigator);

// Rate limit per investigator (300 requests per 15 minutes), so people sharing a
// network don't use up each other's allowance.
app.use('/api/', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.investigator?.uid ?? ipKeyGenerator(req.ip ?? ''),
  message: { error: 'Too many requests. Wait a few minutes and try again.' },
}));

// Simulation routes
app.post('/api/simulate/start', (req: Request, res: Response) => {
  startSimulation();
  res.json({ message: 'Simulation started' });
});

app.post('/api/simulate/stop', (req: Request, res: Response) => {
  stopSimulation();
  res.json({ message: 'Simulation stopped' });
});

// API Routes
app.use('/api/me', meRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/analysis', analysisRoutes);
app.use('/api/networks', networkRoutes);
app.use('/api/evidence', evidenceRoutes);
app.use('/api/investigations', investigationRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/alerts', alertRoutes);
import { createServer } from 'http';
import { Server } from 'socket.io';

const server = createServer(app);
export const io = new Server(server, {
  cors: {
    origin: 'http://localhost:5173',
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Live updates only reach signed-in investigators: the client sends its Firebase ID token
// in the handshake (socket.handshake.auth.token).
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
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

const startServer = async () => {
  // Test Database Connections
  await testConnection();
  await testNeo4jConnection();

  server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });

  // Keep the suspect scores (db/migrations/003_account_risk.sql) up to date.
  const refreshRisk = async () => {
    try {
      await query('REFRESH MATERIALIZED VIEW CONCURRENTLY account_risk');
    } catch (error) {
      console.error('Suspect score refresh failed:', error);
    }
  };
  refreshRisk();
  setInterval(refreshRisk, 5 * 60 * 1000);
};

startServer();
