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
import modelRoutes from './routes/model';
import ingestRoutes from './routes/ingest';
import meRoutes from './routes/me';
import adminRoutes from './routes/admin';
import alertRoutes from './routes/alerts';
import complaintRoutes from './routes/complaints';
import reportReviewRoutes from './routes/reportReview';
import actionRoutes from './routes/actions';
import customerRoutes, { registrationRoutes } from './routes/customer';
import partnerRoutes from './routes/partner';
import reportRoutes from './routes/reports';
import appealRoutes from './routes/appeals';
import tagRoutes from './routes/tags';
import accessReportRoutes from './routes/accessReport';
import metricsRoutes from './routes/metrics';
import { verifyCustomerToken } from './middleware/customer';
import { identifyInvestigator, requireInvestigator, requireRole } from './middleware/user';
import { CASE_READERS, ROLES, SIMULATOR_USERS } from './lib/roles';

// Browser origin allowed by CORS and Socket.IO. QA runs serve the web app on another port.
export const WEB_ORIGIN = process.env.WEB_ORIGIN || 'http://localhost:5173';
// The customer portal is its own origin, allowed on the customer routes only.
export const CUSTOMER_ORIGIN = process.env.CUSTOMER_ORIGIN || 'http://localhost:5174';

/** Builds the Express app without starting a server, so tests can use it directly. */
export const createApp = ({ rateLimitPerWindow = 300 } = {}) => {
  const app = express();

  // Security Middleware
  app.use(helmet());
  app.use(cookieParser());
  const staffCors = cors({
    origin: WEB_ORIGIN, // Strict origin for frontend
    credentials: true, // Allow cookies
  });
  const customerCors = cors({ origin: CUSTOMER_ORIGIN, allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Client'] });
  app.use((req, res, next) => (/^\/api\/(customer|auth\/customer)(\/|$)/.test(req.path) ? customerCors : staffCors)(req, res, next));
  app.use(express.json({ limit: '100kb' }));

  // The only route open without signing in.
  app.get('/api/health', (req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'MuleGraph API' });
  });

  // Payment intake for services (a bank's switch, the simulator). Its own key, not a person's sign-in.
  app.use('/api/ingest', ingestRoutes);

  // A bank app's payee warning, with its own key.
  app.use('/api/partner', partnerRoutes);
  // For Prometheus. Not under /api: it has its own token.
  app.use('/metrics', metricsRoutes);

  // The customer portal's API. Customers are a separate population from staff: these routes use their own guard
  // (middleware/customer.ts) and the staff guards below refuse a customer's token.
  const customerLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: rateLimitPerWindow,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.customerToken?.uid ?? ipKeyGenerator(req.ip ?? ''),
    message: { error: 'Too many requests. Wait a few minutes and try again.' },
  });
  app.use('/api/auth/customer', verifyCustomerToken, customerLimit, registrationRoutes);
  app.use('/api/customer', verifyCustomerToken, customerLimit, customerRoutes);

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

  // Open to people still waiting for a role, so the apps can tell them so.
  app.use('/api/me', meRoutes);
  app.use('/api/auth', authRoutes);

  // Everything below needs an active account with a role.
  app.use('/api/', requireRole(ROLES));

  // Simulation routes
  app.use('/api/simulate', requireRole(SIMULATOR_USERS));
  app.post('/api/simulate/start', (req: Request, res: Response) => {
    const scenario = req.body?.scenario === 'ring' ? 'ring' : 'normal';
    startSimulation(scenario);
    res.json({ message: scenario === 'ring' ? 'Mule ring injected' : 'Simulation started' });
  });

  app.post('/api/simulate/stop', (req: Request, res: Response) => {
    stopSimulation();
    res.json({ message: 'Simulation stopped' });
  });

  // API Routes
  app.use('/api/admin', requireRole(['admin']), adminRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/accounts', accountRoutes);
  app.use('/api/accounts', tagRoutes);
  app.use('/api/reports', requireRole(CASE_READERS), reportRoutes);
  app.use('/api/appeals', appealRoutes); // roles are set per route: the bank desk files them
  app.use('/api/access-report', requireRole(['supervisor', 'auditor', 'admin']), accessReportRoutes);
  app.use('/api/incidents', requireRole(CASE_READERS), incidentRoutes);
  app.use('/api/alerts', requireRole(CASE_READERS), alertRoutes);
  app.use('/api/complaints', requireRole(CASE_READERS), complaintRoutes);
  app.use('/api/customer-reports', reportReviewRoutes); // roles are set in the router: the bank desk is not a case reader
  app.use('/api/actions', actionRoutes); // roles are set per route: the bank desk is not a case reader
  app.use('/api/analysis', analysisRoutes);
  app.use('/api/model', modelRoutes);
  app.use('/api/networks', networkRoutes);
  app.use('/api/evidence', requireRole(CASE_READERS), evidenceRoutes);

  return app;
};
