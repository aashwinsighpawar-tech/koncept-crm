function logAudit(db, actor, action, entityType, entityId, summary, metadata = null, ipAddress = null) {
  try {
    db.prepare(
      `INSERT INTO audit_logs (user_id, user_email, user_role, action, entity_type, entity_id, summary, metadata_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      actor?.id ?? null,
      actor?.email ?? null,
      actor?.role ?? null,
      action,
      entityType,
      entityId !== undefined && entityId !== null ? String(entityId) : null,
      summary,
      metadata ? JSON.stringify(metadata) : null,
      ipAddress ?? null
    );
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

module.exports = { logAudit };
