const config = require('./config');
const { getDb } = require('./db');
const { createApp } = require('./app');
const { syncSipAndFollowupStatuses } = require('./services/sipMonitorService');

const db = getDb();
syncSipAndFollowupStatuses(db);

// Periodic SIP & follow-up monitoring sweep every 30 minutes
const sweepTimer = setInterval(() => {
  try {
    syncSipAndFollowupStatuses(getDb());
  } catch (err) {
    console.error('Background SIP monitor error:', err.message);
  }
}, 30 * 60 * 1000);
sweepTimer.unref();

const app = createApp();
app.listen(config.PORT, () => {
  console.log(`${config.FIRM_NAME} CRM server running on http://localhost:${config.PORT}`);
  console.log(`  Public site : http://localhost:${config.PORT}/`);
  console.log(`  CRM Portal  : http://localhost:${config.PORT}/crm`);
});
