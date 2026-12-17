import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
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
import modelRoutes from './routes/model';
import meRoutes from './routes/me';
import { identifyInvestigator, requireInvestigator } from './middleware/user';

// Browser origin allowed by CORS and Socket.IO. QA runs serve the web app on another port.
export const WEB_ORIGIN = process.env.WEB_ORIGIN || 'http://localhost:5173';

/** Builds the Express app without starting a server, so tests can use it directly. */
export const createApp = ({ rateLimitPerWindow = 300 } = {}) => {
  const app = express();

  // Security Middleware
  app.use(helmet());
  app.use(cookieParser());
  app.use(cors({
    origin: WEB_ORIGIN, // Strict origin for frontend
    credentials: true, // Allow cookies
  }));
  app.use(express.json({ limit: '100kb' }));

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
    limit: rateLimitPerWindow,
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
  app.use('/api/model', modelRoutes);
  app.use('/api/networks', networkRoutes);
  app.use('/api/evidence', evidenceRoutes);
  app.use('/api/investigations', investigationRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/alerts', alertRoutes);

  return app;
};
