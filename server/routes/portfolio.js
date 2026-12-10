const express = require('express');
const { getDb } = require('../db');
const { requireAuth, hasClientAccess } = require('../middleware/auth');
const { getPortfolioOverview } = require('../services/portfolioService');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const clientId = req.query.clientId ? Number(req.query.clientId) : null;

  if (clientId) {
    const access = hasClientAccess(db, req.user, clientId);
    if (!access.ok) return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied' });
  }

  const employeeId = req.user.role === 'admin'
    ? (req.query.employeeId ? Number(req.query.employeeId) : null)
    : req.user.employeeId;

  const overview = getPortfolioOverview(db, { clientId, employeeId });
  return res.json(overview);
});

module.exports = router;
