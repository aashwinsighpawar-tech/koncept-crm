const crypto = require('node:crypto');
const config = require('../config');

const KEY = crypto.scryptSync(config.APP_SECRET, 'koncept-philosophy-mfd-crm-salt-v1', 32);
const HMAC_KEY = crypto.createHash('sha256').update(`hmac:${config.APP_SECRET}`).digest();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hex] = storedHash.split(':');
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function encryptText(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptText(payload) {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

function hmacIndex(value) {
  if (!value) return null;
  return crypto.createHmac('sha256', HMAC_KEY).update(String(value).trim().toUpperCase()).digest('hex');
}

function maskPan(pan) {
  if (!pan) return null;
  const clean = String(pan).trim().toUpperCase();
  if (clean.length !== 10) return '**********';
  return `${clean.slice(0, 2)}***${clean.slice(5, 6)}***${clean.slice(9)}`;
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  hashToken,
  encryptText,
  decryptText,
  hmacIndex,
  maskPan
};
