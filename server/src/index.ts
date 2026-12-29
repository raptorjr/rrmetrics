import { staticAssets } from './middleware/static-assets';
import { compressJson } from './middleware/compress-json';
import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Env, AuthContext } from './bindings';
import { securityHeaders } from './middleware/security';
import { authMiddleware } from './middleware/auth';
import { deviceAuthMiddleware } from './middleware/device-auth';
import {localTiming} from './middleware/local-timing';
import deviceRoutes from './routes/device-auth';
import notificationRoutes from './routes/notifications';
import levelAlertRoutes from './routes/level-alerts';
import positionMonitorRoutes from './routes/position-monitor';
import accountInactivityRoutes from './routes/account-inactivity';
import uploadRoutes from './routes/uploads';
import accountRoutes from './routes/account';
import tradeRoutes from './routes/trade';
import tradezellaRoutes from './routes/tradezella';
import csvTestRoutes from './routes/csv-test';
import tagRoutes from './routes/tag';
import dailyNoteRoutes from './routes/daily-note';
import tradovateRoutes from './routes/tradovate';
import projectxRoutes from './routes/projectx';
import liveRoutes from './routes/live';
import premarketRoutes from './routes/premarket';
import strategyRoutes from './routes/strategy';
import strategyCatalogueRoutes from './routes/strategy-catalogue';
import backtestingRoutes from './routes/backtesting';
import riskProfileRoutes from './routes/risk-profiles';
import propAccountRoutes from './routes/prop-accounts';
import marketDataRoutes from './routes/market-data';
import robinhoodRoutes from './routes/robinhood';
import webullRoutes from './routes/webull';
import dashboardRoutes from './routes/dashboard';
import economicCalendarRoutes from './routes/economic-calendar';
import pageRoutes from './routes/pages';

type HonoEnv = {
  Bindings: Env;
  Variables: AuthContext;
};

const app = new Hono<HonoEnv>();

// Global middleware
app.use('*', securityHeaders);
app.use('/api/live/*',localTiming('X-RR-Server-Ms'));
app.use('/api/*', compressJson);
app.use('*', authMiddleware);
app.use('*', deviceAuthMiddleware);

// Health check
app.get('/api/health', (c) => c.json({ status: 'ok' }));

// API routes (must be before page routes to take precedence)
app.route('/', deviceRoutes);
app.route('/', notificationRoutes);
app.route('/', levelAlertRoutes);
app.route('/', positionMonitorRoutes);
app.route('/', accountInactivityRoutes);
app.route('/', uploadRoutes);
app.route('/', accountRoutes);
app.route('/', tradeRoutes);
app.route('/', tradezellaRoutes);
app.route('/', csvTestRoutes);
app.route('/', tagRoutes);
app.route('/', dailyNoteRoutes);
app.route('/', tradovateRoutes);
app.route('/', projectxRoutes);
app.route('/', liveRoutes);
app.route('/', premarketRoutes);
app.route('/', strategyRoutes);
app.route('/', strategyCatalogueRoutes);
app.route('/', backtestingRoutes);
app.route('/', riskProfileRoutes);
app.route('/', propAccountRoutes);
app.route('/', marketDataRoutes);
app.route('/', robinhoodRoutes);
app.route('/', webullRoutes);
app.route('/', dashboardRoutes);
app.route('/', economicCalendarRoutes);

// App bundles and styles: compressed once, content-versioned, cached.
app.use('/assets/*', staticAssets());
// Static assets from public/ (bundles, css, manifest, service worker, ...)
app.use('/*', serveStatic({ root: './public' }));

// Page routes (HTML serving)
app.route('/', pageRoutes);

export default app;
