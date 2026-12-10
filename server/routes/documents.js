const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const config = require('../config');
const { getDb } = require('../db');
const { requireAuth, requireRole, hasClientAccess } = require('../middleware/auth');
const { logAudit } = require('../services/auditService');

const router = express.Router();

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.csv', '.xlsx', '.docx', '.txt']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

router.get('/client/:clientId', requireAuth, (req, res) => {
  const db = getDb();
  const access = hasClientAccess(db, req.user, req.params.clientId);
  if (!access.ok) return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied' });

  const docs = db
    .prepare(
      `SELECT d.id, d.client_id, d.doc_type, d.original_filename, d.mime_type, d.file_size, d.access_level, d.created_at,
              u.email AS uploaded_by_email
       FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by_user_id
       WHERE d.client_id = ? ${req.user.role === 'admin' ? '' : "AND d.access_level = 'assigned_staff'"}
       ORDER BY d.created_at DESC`
    )
    .all(access.client.id);
  return res.json({ documents: docs });
});

router.post('/client/:clientId', requireAuth, upload.single('file'), (req, res, next) => {
  try {
    const db = getDb();
    const access = hasClientAccess(db, req.user, req.params.clientId);
    if (!access.ok) return res.status(access.reason === 'not_found' ? 404 : 403).json({ error: 'Access denied' });

    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return res.status(400).json({ error: `Unsupported file type (${ext}). Allowed: PDF, images, CSV, XLSX, DOCX.` });
    }

    const validTypes = new Set(['PAN', 'KYC', 'Aadhaar Masked', 'Bank Proof', 'CAS Statement', 'SIP Mandate', 'Application Form', 'Risk Profile', 'Consent', 'Other']);
    const docType = validTypes.has(req.body.doc_type) ? req.body.doc_type : 'Other';
    const accessLevel = req.user.role === 'admin' && req.body.access_level === 'admin_only' ? 'admin_only' : 'assigned_staff';

    const storedFilename = `${access.client.id}_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
    const destPath = path.join(config.DOCUMENTS_DIR, storedFilename);
    const checksum = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    fs.writeFileSync(destPath, req.file.buffer, { mode: 0o600 });

    const ins = db
      .prepare(
        `INSERT INTO documents (client_id, uploaded_by_user_id, doc_type, original_filename, stored_filename, mime_type, file_size, sha256_checksum, access_level)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        access.client.id,
        req.user.id,
        docType,
        path.basename(req.file.originalname).slice(0, 200),
        storedFilename,
        req.file.mimetype || 'application/octet-stream',
        req.file.size,
        checksum,
        accessLevel
      );

    logAudit(db, req.user, 'DOCUMENT_UPLOADED', 'document', ins.lastInsertRowid, `Uploaded ${docType} document (${req.file.originalname}) for client ${access.client.id}`, { checksum, size: req.file.size }, req.clientIp);
    const created = db.prepare('SELECT id, client_id, doc_type, original_filename, mime_type, file_size, access_level, created_at FROM documents WHERE id = ?').get(ins.lastInsertRowid);
    return res.status(201).json({ document: created });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/download', requireAuth, (req, res) => {
  const db = getDb();
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Document not found' });

  const access = hasClientAccess(db, req.user, doc.client_id);
  if (!access.ok) return res.status(403).json({ error: 'Access denied' });
  if (doc.access_level === 'admin_only' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Document restricted to Admin' });
  }

  const filePath = path.join(config.DOCUMENTS_DIR, path.basename(doc.stored_filename));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Document file missing on disk' });

  logAudit(db, req.user, 'DOCUMENT_DOWNLOADED', 'document', doc.id, `Downloaded ${doc.original_filename}`, null, req.clientIp);
  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${doc.original_filename.replace(/"/g, '')}"`);
  return fs.createReadStream(filePath).pipe(res);
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  const db = getDb();
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Document not found' });

  const filePath = path.join(config.DOCUMENTS_DIR, path.basename(doc.stored_filename));
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);

  logAudit(db, req.user, 'DOCUMENT_DELETED', 'document', doc.id, `Deleted document ${doc.original_filename}`, null, req.clientIp);
  return res.json({ ok: true });
});

module.exports = router;
