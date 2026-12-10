const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { answerNaturalLanguageQuery, proposeConsequentialAction, confirmConsequentialAction } = require('../services/aiAssistantService');
const { logAudit } = require('../services/auditService');
const { z, parseBody } = require('../utils/validation');

const router = express.Router();

router.get('/capabilities', requireAuth, (req, res) => {
  return res.json({
    architecture: 'Modular Read-Only Query + Authorization-Gated Action Layer',
    llmProviderStatus: process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY ? 'Configured' : 'Local Deterministic SQL Engine (Ready for External LLM Adapter)',
    userRole: req.user.role,
    supportedSampleQueries: [
      'How many clients do we have?',
      'How many SIPs are ending this month?',
      "Which clients haven't been contacted in 30 days?",
      "Show today's pending follow-ups.",
      'Which employees have overdue tasks?',
      "Generate today's business report.",
      "Prepare tomorrow's follow-up schedule."
    ],
    consequentialActionsPolicy: 'All write actions (reassignments, follow-up scheduling, messaging) require Admin authorization and explicit two-step confirmation; automated financial advice or transaction execution is prohibited.'
  });
});

router.post('/query', requireAuth, (req, res, next) => {
  try {
    const schema = z.object({ query: z.string().min(2).max(500) });
    const { query } = parseBody(schema, req.body);
    const db = getDb();
    const result = answerNaturalLanguageQuery(db, req.user, query);
    logAudit(db, req.user, 'AI_QUERY', 'ai', result.intent, `AI query: ${query}`, null, req.clientIp);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/actions/propose', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({
      actionType: z.string(),
      targetId: z.number().int().positive(),
      payload: z.record(z.any()).optional()
    });
    const body = parseBody(schema, req.body);
    const db = getDb();
    const proposal = proposeConsequentialAction(db, req.user, body);
    return res.status(201).json(proposal);
  } catch (err) {
    return next(err);
  }
});

router.post('/actions/confirm', requireRole('admin'), (req, res, next) => {
  try {
    const schema = z.object({ proposalId: z.string().min(6) });
    const { proposalId } = parseBody(schema, req.body);
    const db = getDb();
    const result = confirmConsequentialAction(db, req.user, proposalId);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
