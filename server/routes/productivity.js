const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { getProductivityDashboard } = require('../services/crmAnalyticsService');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const validPeriods = new Set(['today', 'week', 'month', 'quarter', 'all']);
  const period = validPeriods.has(req.query.period) ? req.query.period : 'month';
  const data = getProductivityDashboard(db, { period });
  return res.json(data);
});

module.exports = router;
