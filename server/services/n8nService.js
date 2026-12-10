const crypto = require('node:crypto');
const config = require('../config');
const { encryptText, decryptText } = require('../utils/crypto');

function getN8nConfig(db) {
  const row = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'n8n_config'").get();
  let saved = {};
  if (row) {
    try {
      saved = JSON.parse(row.value_json) || {};
    } catch {
      saved = {};
    }
  }

  let secret = config.N8N_WEBHOOK_SECRET;
  if (saved.secretEncrypted) {
    secret = decryptText(saved.secretEncrypted) || secret;
  }

  return {
    enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
    webhookUrl: saved.webhookUrl || config.N8N_CONSULTATION_WEBHOOK_URL,
    webhookSecret: secret,
    lastTriggeredAt: saved.lastTriggeredAt || null,
    lastStatus: saved.lastStatus || null,
    source: row ? 'admin_settings' : 'env_default'
  };
}

function saveN8nConfig(db, { enabled, webhookUrl, webhookSecret }, userId) {
  const current = getN8nConfig(db);
  const nextSecret = webhookSecret && String(webhookSecret).trim()
    ? String(webhookSecret).trim()
    : current.webhookSecret;

  const payload = {
    enabled: enabled !== undefined ? Boolean(enabled) : current.enabled,
    webhookUrl: webhookUrl !== undefined ? String(webhookUrl).trim() : current.webhookUrl,
    secretEncrypted: encryptText(nextSecret),
    lastTriggeredAt: current.lastTriggeredAt,
    lastStatus: current.lastStatus
  };

  db.prepare(
    `INSERT INTO crm_settings (key, value_json, updated_by_user_id, updated_at)
     VALUES ('n8n_config', ?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = datetime('now')`
  ).run(JSON.stringify(payload), userId || null);

  return getN8nConfig(db);
}

function recordN8nDispatchStatus(db, statusText) {
  const row = db.prepare("SELECT value_json FROM crm_settings WHERE key = 'n8n_config'").get();
  let current = {};
  if (row) {
    try {
      current = JSON.parse(row.value_json) || {};
    } catch {
      current = {};
    }
  } else {
    current = {
      enabled: true,
      webhookUrl: config.N8N_CONSULTATION_WEBHOOK_URL,
      secretEncrypted: encryptText(config.N8N_WEBHOOK_SECRET)
    };
  }
  current.lastTriggeredAt = new Date().toISOString();
  current.lastStatus = String(statusText).slice(0, 160);

  db.prepare(
    `INSERT INTO crm_settings (key, value_json, updated_at)
     VALUES ('n8n_config', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = datetime('now')`
  ).run(JSON.stringify(current));
}

function verifyN8nSecret(db, providedSecret) {
  if (!providedSecret || typeof providedSecret !== 'string') return false;
  const expected = getN8nConfig(db).webhookSecret;
  if (!expected) return false;
  const a = Buffer.from(providedSecret.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function triggerN8nConsultationWebhook(db, payload) {
  const cfg = getN8nConfig(db);
  if (!cfg.enabled || !cfg.webhookUrl) {
    return { ok: false, skipped: true, reason: 'n8n integration disabled or URL empty' };
  }

  try {
    const resp = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-n8n-webhook-secret': cfg.webhookSecret
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000)
    });
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!resp.ok) {
      recordN8nDispatchStatus(db, `HTTP ${resp.status}`);
      return { ok: false, status: resp.status, body: text.slice(0, 300) };
    }
    recordN8nDispatchStatus(db, 'OK');
    return { ok: true, status: resp.status, data: json || text };
  } catch (err) {
    recordN8nDispatchStatus(db, `Error: ${err.message}`);
    return { ok: false, reason: err.message };
  }
}

module.exports = {
  getN8nConfig,
  saveN8nConfig,
  verifyN8nSecret,
  triggerN8nConsultationWebhook,
  recordN8nDispatchStatus
};
