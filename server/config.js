const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
require('dotenv').config();

const ROOT_DIR = path.resolve(__dirname, '..');
const STORAGE_DIR = path.join(ROOT_DIR, 'server', 'storage');
const DOCUMENTS_DIR = path.join(STORAGE_DIR, 'documents');
const TASK_EVIDENCE_DIR = path.join(STORAGE_DIR, 'task_evidence');
const BACKUPS_DIR = path.join(STORAGE_DIR, 'backups');

fs.mkdirSync(STORAGE_DIR, { recursive: true });
fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });
fs.mkdirSync(TASK_EVIDENCE_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

function resolveAppSecret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 32 && !process.env.APP_SECRET.startsWith('change-this')) {
    return process.env.APP_SECRET;
  }
  const secretFile = path.join(STORAGE_DIR, '.app_secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

const DB_PATH = process.env.DB_PATH
  ? path.resolve(ROOT_DIR, process.env.DB_PATH)
  : path.join(STORAGE_DIR, 'crm.sqlite');

const APP_SECRET = resolveAppSecret();
const DEFAULT_N8N_SECRET = crypto.createHash('sha256').update(`n8n:${APP_SECRET}`).digest('hex').slice(0, 32);

module.exports = {
  ROOT_DIR,
  STORAGE_DIR,
  DOCUMENTS_DIR,
  TASK_EVIDENCE_DIR,
  BACKUPS_DIR,
  PORT: Number(process.env.PORT || 3000),
  NODE_ENV: process.env.NODE_ENV || 'development',
  DB_PATH,
  APP_SECRET,
  SESSION_TTL_HOURS: Number(process.env.SESSION_TTL_HOURS || 12),
  FIRM_NAME: process.env.FIRM_NAME || 'Koncept Philosophy',
  FIRM_ARN: process.env.FIRM_ARN || 'ARN-356395',
  N8N_CONSULTATION_WEBHOOK_URL: process.env.N8N_CONSULTATION_WEBHOOK_URL || 'http://localhost:5678/webhook/koncept-consultation',
  N8N_WEBHOOK_SECRET: process.env.N8N_WEBHOOK_SECRET || DEFAULT_N8N_SECRET,
  INITIAL_ADMIN: {
    email: process.env.ADMIN_EMAIL || 'admin@konceptphilosophy.com',
    name: process.env.ADMIN_NAME || 'Partho Chakraborty',
    password: process.env.ADMIN_PASSWORD || 'ChangeMe@123!'
  }
};
