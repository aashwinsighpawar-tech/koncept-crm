const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { attachUser } = require('./middleware/auth');

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const clientRoutes = require('./routes/clients');
const sipRoutes = require('./routes/sips');
const followUpRoutes = require('./routes/followups');
const leadRoutes = require('./routes/leads');
const employeeRoutes = require('./routes/employees');
const documentRoutes = require('./routes/documents');
const notificationRoutes = require('./routes/notifications');
const portfolioRoutes = require('./routes/portfolio');
const reportRoutes = require('./routes/reports');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');
const taskRoutes = require('./routes/tasks');
const applicationRoutes = require('./routes/applications');
const activityRoutes = require('./routes/activities');
const productivityRoutes = require('./routes/productivity');

const PUBLIC_FILES = new Set([
  'index.html',
  'about.html',
  'commission-disclosures.html',
  'equity-advisory.html',
  'fixed-deposit.html',
  'insurance.html',
  'nri-corner.html',
  'taxation.html',
  'layout.js',
  'styles.css',
  'sub.css',
  'extra.css',
  'logo.png',
  'director.jpg'
]);

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(attachUser);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'koncept-philosophy-crm', firm: config.FIRM_NAME, arn: config.FIRM_ARN });
  });

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/clients', clientRoutes);
  app.use('/api/sips', sipRoutes);
  app.use('/api/followups', followUpRoutes);
  app.use('/api/leads', leadRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/portfolio', portfolioRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/applications', applicationRoutes);
  app.use('/api/activities', activityRoutes);
  app.use('/api/productivity', productivityRoutes);

  // Built CRM SPA at /crm
  const crmDist = path.join(config.ROOT_DIR, 'crm', 'dist');
  if (fs.existsSync(crmDist)) {
    app.use('/crm', express.static(crmDist));
    app.get(/^\/crm(\/.*)?$/, (_req, res) => {
      res.sendFile(path.join(crmDist, 'index.html'));
    });
  } else {
    app.get(/^\/crm(\/.*)?$/, (_req, res) => {
      res.status(503).send('CRM UI is not built yet. Run `npm run build:crm` or start Vite dev server.');
    });
  }

  // Public Marketing Website (allowlisted static assets only, never exposing server/ or storage/)
  app.use('/frames', express.static(path.join(config.ROOT_DIR, 'frames')));
  app.get('/', (_req, res) => {
    res.sendFile(path.join(config.ROOT_DIR, 'index.html'));
  });
  app.get('/:asset', (req, res, next) => {
    const asset = req.params.asset;
    if (PUBLIC_FILES.has(asset)) {
      const filePath = path.join(config.ROOT_DIR, asset);
      if (fs.existsSync(filePath)) return res.sendFile(filePath);
    }
    return next();
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) {
      console.error('Unhandled server error:', err);
    }
    res.status(status).json({
      error: err.message || 'Internal server error',
      details: err.details || undefined
    });
  });

  return app;
}

module.exports = { createApp };
