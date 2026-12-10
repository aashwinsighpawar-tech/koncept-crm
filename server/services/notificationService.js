const { todayIST, addDays } = require('../utils/dates');

function getAdminUserIds(db) {
  return db
    .prepare(
      `SELECT u.id FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'admin' AND u.is_active = 1`
    )
    .all()
    .map((r) => r.id);
}

function getEmployeeUserId(db, employeeId) {
  if (!employeeId) return null;
  const row = db
    .prepare(
      `SELECT u.id FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE e.id = ? AND e.status = 'active' AND u.is_active = 1`
    )
    .get(employeeId);
  return row ? row.id : null;
}

function getRule(db, ruleKey) {
  return db.prepare('SELECT * FROM notification_rules WHERE rule_key = ?').get(ruleKey);
}

function dispatchExternalAdapter(db, { channel, client, title, message, employeeId }) {
  if (channel === 'in_app') return 'Delivered';
  if (!client) return 'Queued External';

  const hasConsent =
    (channel === 'whatsapp' && Boolean(client.consent_whatsapp)) ||
    (channel === 'email' && Boolean(client.consent_email));

  const deliveryStatus = hasConsent ? 'Queued External' : 'Skipped - No Consent';

  db.prepare(
    `INSERT INTO communication_logs (client_id, employee_id, channel, direction, subject, summary, consent_verified, delivery_status)
     VALUES (?, ?, ?, 'Outbound', ?, ?, ?, ?)`
  ).run(
    client.id,
    employeeId || client.assigned_employee_id || null,
    channel === 'whatsapp' ? 'WhatsApp' : 'Email',
    title,
    `${message} [Rule dispatch: ${deliveryStatus}]`,
    hasConsent ? 1 : 0,
    hasConsent ? 'Queued' : 'Opted Out'
  );

  return deliveryStatus;
}

function createNotification(db, {
  userId,
  clientId = null,
  sipId = null,
  followUpId = null,
  leadId = null,
  channel = 'in_app',
  category,
  title,
  message,
  dedupeKey = null
}) {
  if (!userId) return null;
  if (dedupeKey) {
    const exists = db.prepare('SELECT id FROM notifications WHERE dedupe_key = ?').get(dedupeKey);
    if (exists) return null;
  }

  let client = null;
  if (clientId) {
    client = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
  }

  const deliveryStatus = dispatchExternalAdapter(db, {
    channel,
    client,
    title,
    message,
    employeeId: client?.assigned_employee_id
  });

  const res = db
    .prepare(
      `INSERT INTO notifications (user_id, client_id, sip_id, follow_up_id, lead_id, channel, category, title, message, delivery_status, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, clientId, sipId, followUpId, leadId, channel, category, title, message, deliveryStatus, dedupeKey);

  return res.lastInsertRowid;
}

function notifyRuleRecipients(db, ruleKey, payload) {
  const rule = getRule(db, ruleKey);
  if (!rule || !rule.is_enabled) return 0;

  let channels = ['in_app'];
  try {
    channels = JSON.parse(rule.channels_json || '["in_app"]');
  } catch {
    channels = ['in_app'];
  }

  const userIds = new Set();
  if (payload.employeeId) {
    const empUserId = getEmployeeUserId(db, payload.employeeId);
    if (empUserId) userIds.add(empUserId);
  }
  if (payload.includeAdmins) {
    for (const adminId of getAdminUserIds(db)) {
      userIds.add(adminId);
    }
  }

  let created = 0;
  for (const userId of userIds) {
    for (const channel of channels) {
      const dedupeKey = payload.dedupeBase ? `${payload.dedupeBase}:u${userId}:${channel}` : null;
      const id = createNotification(db, {
        userId,
        clientId: payload.clientId || null,
        sipId: payload.sipId || null,
        followUpId: payload.followUpId || null,
        leadId: payload.leadId || null,
        channel,
        category: ruleKey,
        title: payload.title,
        message: payload.message,
        dedupeKey
      });
      if (id) created += 1;
    }
  }
  return created;
}

function runNotificationSweep(db, refDate = todayIST()) {
  let count = 0;

  // 1. SIPs ending today
  const sipsToday = db
    .prepare(
      `SELECT s.*, c.full_name AS client_name
       FROM sips s JOIN clients c ON c.id = s.client_id
       WHERE c.is_deleted = 0 AND s.sip_status IN ('Active', 'Ending Soon') AND s.sip_end_date = ?`
    )
    .all(refDate);

  for (const s of sipsToday) {
    count += notifyRuleRecipients(db, 'sip_ending_today', {
      employeeId: s.assigned_employee_id,
      includeAdmins: true,
      clientId: s.client_id,
      sipId: s.id,
      title: `SIP Ending Today: ${s.client_name}`,
      message: `${s.scheme_name_snapshot} (Folio ${s.folio_reference}, ₹${Number(s.sip_amount).toLocaleString('en-IN')}) reaches its scheduled end date today (${s.sip_end_date}). Existing units remain invested unless redemption is separately confirmed.`,
      dedupeBase: `sip_today:${s.id}:${refDate}`
    });
  }

  // 2. SIPs ending soon within rule threshold
  const soonRule = getRule(db, 'sip_ending_soon');
  if (soonRule && soonRule.is_enabled) {
    const windowDays = Number(soonRule.threshold_days || 15);
    const maxDate = addDays(refDate, windowDays);
    const sipsSoon = db
      .prepare(
        `SELECT s.*, c.full_name AS client_name
         FROM sips s JOIN clients c ON c.id = s.client_id
         WHERE c.is_deleted = 0 AND s.sip_status IN ('Active', 'Ending Soon')
           AND s.sip_end_date > ? AND s.sip_end_date <= ?`
      )
      .all(refDate, maxDate);

    for (const s of sipsSoon) {
      count += notifyRuleRecipients(db, 'sip_ending_soon', {
        employeeId: s.assigned_employee_id,
        includeAdmins: false,
        clientId: s.client_id,
        sipId: s.id,
        title: `SIP Ending Soon: ${s.client_name}`,
        message: `${s.scheme_name_snapshot} (₹${Number(s.sip_amount).toLocaleString('en-IN')}) ends on ${s.sip_end_date}. Coordinate with client for renewal/continuation review.`,
        dedupeBase: `sip_soon:${s.id}:${s.sip_end_date}`
      });
    }
  }

  // 3. Failed/Bounced SIPs
  const failedSips = db
    .prepare(
      `SELECT s.*, c.full_name AS client_name
       FROM sips s JOIN clients c ON c.id = s.client_id
       WHERE c.is_deleted = 0 AND s.sip_status = 'Failed/Bounced'`
    )
    .all();

  for (const s of failedSips) {
    count += notifyRuleRecipients(db, 'sip_failed', {
      employeeId: s.assigned_employee_id,
      includeAdmins: true,
      clientId: s.client_id,
      sipId: s.id,
      title: `Failed SIP Installment: ${s.client_name}`,
      message: `${s.scheme_name_snapshot} (₹${Number(s.sip_amount).toLocaleString('en-IN')}) marked Failed/Bounced${s.failure_reason ? `: ${s.failure_reason}` : ''}.`,
      dedupeBase: `sip_failed:${s.id}:${s.updated_at.slice(0, 10)}`
    });
  }

  // 4. Today's follow-ups & Overdue follow-ups
  const dueFollowups = db
    .prepare(
      `SELECT f.*, c.full_name AS client_name
       FROM follow_ups f JOIN clients c ON c.id = f.client_id
       WHERE c.is_deleted = 0 AND f.status IN ('Pending', 'Scheduled', 'Overdue', 'Not Contacted')`
    )
    .all();

  for (const f of dueFollowups) {
    if (f.follow_up_date === refDate) {
      count += notifyRuleRecipients(db, 'followup_upcoming', {
        employeeId: f.assigned_employee_id,
        includeAdmins: false,
        clientId: f.client_id,
        followUpId: f.id,
        title: `Today's Follow-up: ${f.client_name}`,
        message: `${f.purpose} scheduled for ${f.follow_up_date}.`,
        dedupeBase: `fu_today:${f.id}:${refDate}`
      });
    } else if (f.follow_up_date < refDate) {
      count += notifyRuleRecipients(db, 'followup_overdue', {
        employeeId: f.assigned_employee_id,
        includeAdmins: true,
        clientId: f.client_id,
        followUpId: f.id,
        title: `Overdue Follow-up: ${f.client_name}`,
        message: `Follow-up "${f.purpose}" was due on ${f.follow_up_date}.`,
        dedupeBase: `fu_overdue:${f.id}:${refDate}`
      });
    }
  }

  // 5. Client birthdays today (MM-DD match)
  const mmdd = refDate.slice(5, 10);
  const birthdayClients = db
    .prepare(
      `SELECT id, full_name, date_of_birth, assigned_employee_id
       FROM clients
       WHERE is_deleted = 0 AND date_of_birth IS NOT NULL AND substr(date_of_birth, 6, 5) = ?`
    )
    .all(mmdd);

  for (const c of birthdayClients) {
    count += notifyRuleRecipients(db, 'client_important_date', {
      employeeId: c.assigned_employee_id,
      includeAdmins: false,
      clientId: c.id,
      title: `Client Birthday Today: ${c.full_name}`,
      message: `${c.full_name} has a birthday today (${c.date_of_birth}). Check communication consent before sending wishes.`,
      dedupeBase: `bday:${c.id}:${refDate}`
    });
  }

  // 6. Task deadline approaching & overdue tasks
  const soonTaskRule = getRule(db, 'task_deadline_approaching');
  const taskWindowDays = soonTaskRule ? Number(soonTaskRule.threshold_days || 2) : 2;
  const taskSoonEnd = addDays(refDate, taskWindowDays);
  const openTasks = db
    .prepare(
      `SELECT t.*
       FROM tasks t
       WHERE t.due_date IS NOT NULL AND t.status NOT IN ('Completed', 'Cancelled')`
    )
    .all();

  for (const t of openTasks) {
    const assignees = db.prepare('SELECT employee_id FROM task_assignees WHERE task_id = ?').all(t.id).map((r) => r.employee_id);
    if (!assignees.length && t.assigned_employee_id) assignees.push(t.assigned_employee_id);

    if (t.due_date < refDate) {
      for (const empId of assignees) {
        count += notifyRuleRecipients(db, 'task_overdue', {
          employeeId: empId,
          includeAdmins: empId === assignees[0],
          clientId: t.client_id || null,
          title: `Overdue Task: ${t.title}`,
          message: `Task "${t.title}" passed its deadline (${t.due_date}) and is currently "${t.status}".`,
          dedupeBase: `task_overdue:${t.id}:${empId}:${refDate}`
        });
      }
    } else if (t.due_date >= refDate && t.due_date <= taskSoonEnd) {
      for (const empId of assignees) {
        count += notifyRuleRecipients(db, 'task_deadline_approaching', {
          employeeId: empId,
          includeAdmins: false,
          clientId: t.client_id || null,
          title: `Task Deadline Approaching: ${t.title}`,
          message: `Task "${t.title}" (Priority: ${t.priority}) is due on ${t.due_date}.`,
          dedupeBase: `task_soon:${t.id}:${empId}:${refDate}`
        });
      }
    }
  }

  return count;
}

module.exports = {
  getAdminUserIds,
  getEmployeeUserId,
  createNotification,
  notifyRuleRecipients,
  runNotificationSweep
};
