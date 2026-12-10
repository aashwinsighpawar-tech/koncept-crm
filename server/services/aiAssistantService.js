const crypto = require('node:crypto');
const { todayIST, addDays, startOfMonthIST } = require('../utils/dates');
const { getSipMonitoringSummary } = require('./sipMonitorService');
const { logAudit } = require('./auditService');

const pendingProposals = new Map();

function answerNaturalLanguageQuery(db, user, rawQuery) {
  const q = String(rawQuery || '').trim();
  const lower = q.toLowerCase();
  const today = todayIST();
  const isStaff = user.role !== 'admin';
  const empFilter = isStaff ? user.employeeId : null;

  // 1. Client count
  if (/how many clients|total clients|client count/.test(lower)) {
    const where = empFilter ? 'AND assigned_employee_id = ?' : '';
    const params = empFilter ? [empFilter] : [];
    const total = db.prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE is_deleted = 0 ${where}`).get(...params).cnt;
    const active = db.prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE is_deleted = 0 AND client_status = 'Active' ${where}`).get(...params).cnt;
    return {
      intent: 'client_count',
      answer: isStaff
        ? `You currently have ${total} assigned client(s), of which ${active} are Active.`
        : `We currently have ${total} total client(s) in the CRM, of which ${active} are Active.`,
      data: { totalClients: total, activeClients: active }
    };
  }

  // 2. SIPs ending this month / soon
  if (/sip.*end|ending.*sip|sips.*month|expiring sip/.test(lower)) {
    const monthStart = startOfMonthIST(today);
    const dt = new Date(`${monthStart}T00:00:00Z`);
    const monthEnd = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const scope = empFilter ? 'AND s.assigned_employee_id = ?' : '';
    const params = empFilter ? [today, monthEnd, empFilter] : [today, monthEnd];

    const rows = db
      .prepare(
        `SELECT s.id, c.full_name AS client_name, s.scheme_name_snapshot, s.sip_amount, s.sip_end_date, s.sip_status, e.full_name AS employee_name
         FROM sips s
         JOIN clients c ON c.id = s.client_id
         LEFT JOIN employees e ON e.id = s.assigned_employee_id
         WHERE c.is_deleted = 0 AND s.sip_status IN ('Active', 'Ending Soon') AND s.sip_end_date >= ? AND s.sip_end_date <= ? ${scope}
         ORDER BY s.sip_end_date ASC`
      )
      .all(...params);

    const summary = getSipMonitoringSummary(db, { employeeId: empFilter, refDate: today });
    return {
      intent: 'sips_ending',
      answer: `${rows.length} active SIP(s) are scheduled to end between today (${today}) and ${monthEnd}. Overall, ${summary.endingWithin30Days} SIP(s) end within 30 days. Note: scheduled SIP completion does not imply confirmed redemption.`,
      data: { rows, summary }
    };
  }

  // 3. Clients not contacted in N days (default 30)
  if (/not.*contacted|haven't been contacted|havent been contacted|uncontacted|days/.test(lower) && /client|contact/.test(lower)) {
    const matchDays = lower.match(/(\d+)\s*days/);
    const days = matchDays ? Number(matchDays[1]) : 30;
    const cutoff = addDays(today, -days);
    const scope = empFilter ? 'AND c.assigned_employee_id = ?' : '';
    const params = empFilter ? [cutoff, empFilter] : [cutoff];

    const rows = db
      .prepare(
        `SELECT c.id, c.client_code, c.full_name, c.mobile, c.last_contacted_at, e.full_name AS employee_name
         FROM clients c LEFT JOIN employees e ON e.id = c.assigned_employee_id
         WHERE c.is_deleted = 0 AND (c.last_contacted_at IS NULL OR c.last_contacted_at < ?) ${scope}
         ORDER BY c.last_contacted_at ASC NULLS FIRST`
      )
      .all(...params);

    return {
      intent: 'clients_not_contacted',
      answer: `${rows.length} client(s) have not been contacted since ${cutoff} (or have never been contacted).`,
      data: { cutoffDate: cutoff, rows }
    };
  }

  // 4. Tomorrow's follow-up schedule
  if (/tomorrow.*follow|follow.*tomorrow|prepare tomorrow/.test(lower)) {
    const tomorrow = addDays(today, 1);
    const scope = empFilter ? 'AND f.assigned_employee_id = ?' : '';
    const params = empFilter ? [tomorrow, empFilter] : [tomorrow];

    const rows = db
      .prepare(
        `SELECT f.id, c.full_name AS client_name, c.mobile, f.follow_up_date, f.purpose, f.status, e.full_name AS employee_name
         FROM follow_ups f
         JOIN clients c ON c.id = f.client_id
         LEFT JOIN employees e ON e.id = f.assigned_employee_id
         WHERE c.is_deleted = 0 AND f.follow_up_date = ? AND f.status != 'Completed' ${scope}
         ORDER BY c.full_name ASC`
      )
      .all(...params);

    return {
      intent: 'tomorrows_followups',
      answer: `${rows.length} follow-up(s) are scheduled for tomorrow (${tomorrow}).`,
      data: { date: tomorrow, rows }
    };
  }

  // 5. Today's pending follow-ups
  if (/today.*follow|pending follow/.test(lower)) {
    const scope = empFilter ? 'AND f.assigned_employee_id = ?' : '';
    const params = empFilter ? [today, empFilter] : [today];

    const rows = db
      .prepare(
        `SELECT f.id, c.full_name AS client_name, c.mobile, f.follow_up_date, f.purpose, f.status, e.full_name AS employee_name
         FROM follow_ups f
         JOIN clients c ON c.id = f.client_id
         LEFT JOIN employees e ON e.id = f.assigned_employee_id
         WHERE c.is_deleted = 0 AND f.follow_up_date = ? AND f.status != 'Completed' ${scope}
         ORDER BY f.id ASC`
      )
      .all(...params);

    return {
      intent: 'todays_pending_followups',
      answer: `There are ${rows.length} pending follow-up(s) scheduled for today (${today}).`,
      data: { date: today, rows }
    };
  }

  // 6. Employees with overdue tasks / follow-ups
  if (/employee.*overdue|overdue.*task|staff.*overdue|overdue.*employee/.test(lower)) {
    if (isStaff) {
      const overdueTasks = db
        .prepare("SELECT id, title, due_date, priority, status FROM tasks WHERE (assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = tasks.id AND ta.employee_id = ?)) AND status NOT IN ('Completed', 'Cancelled') AND due_date < ?")
        .all(empFilter, empFilter, today);
      const overdueFu = db
        .prepare("SELECT id, purpose, follow_up_date FROM follow_ups WHERE assigned_employee_id = ? AND status = 'Overdue'")
        .all(empFilter);
      return {
        intent: 'my_overdue_work',
        answer: `Scoped to your account: you have ${overdueTasks.length} overdue task(s) and ${overdueFu.length} overdue follow-up(s). (Team-wide employee analytics require Admin access.)`,
        data: { overdueTasks, overdueFollowUps: overdueFu }
      };
    }

    const rows = db
      .prepare(
        `SELECT e.id, e.full_name, e.employee_code,
                (SELECT COUNT(*) FROM tasks t WHERE (t.assigned_employee_id = e.id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = e.id)) AND t.status NOT IN ('Completed', 'Cancelled') AND t.due_date < ?) AS overdue_tasks,
                (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status = 'Overdue') AS overdue_followups
         FROM employees e
         JOIN users u ON u.id = e.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE e.status = 'active' AND r.name = 'staff'
         HAVING overdue_tasks > 0 OR overdue_followups > 0
         ORDER BY (overdue_tasks + overdue_followups) DESC`
      )
      .all(today);

    return {
      intent: 'employees_overdue',
      answer: rows.length
        ? `${rows.length} employee(s) currently have overdue tasks or overdue follow-ups.`
        : 'Great news — no employees currently have overdue tasks or overdue follow-ups.',
      data: { rows }
    };
  }

  // 7. Today's business report
  if (/business report|today.*report|summary report/.test(lower)) {
    const scopeCli = empFilter ? 'AND assigned_employee_id = ?' : '';
    const params = empFilter ? [empFilter] : [];
    const totalClients = db.prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE is_deleted = 0 ${scopeCli}`).get(...params).cnt;
    const sipSummary = getSipMonitoringSummary(db, { employeeId: empFilter, refDate: today });
    const overdueFollowUps = db
      .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups WHERE status = 'Overdue' ${empFilter ? 'AND assigned_employee_id = ?' : ''}`)
      .get(...params).cnt;
    const todaysFollowUps = db
      .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups WHERE follow_up_date = ? AND status != 'Completed' ${empFilter ? 'AND assigned_employee_id = ?' : ''}`)
      .get(today, ...params).cnt;

    return {
      intent: 'business_report',
      answer: `Business Snapshot (${today}): ${totalClients} clients, ${sipSummary.totalActiveSips} active SIPs (₹${sipSummary.totalMonthlySipAmount.toLocaleString('en-IN')}/month), ${sipSummary.endingWithin30Days} SIPs ending within 30 days, ${todaysFollowUps} follow-ups due today, and ${overdueFollowUps} overdue follow-ups.`,
      data: {
        date: today,
        totalClients,
        sipSummary,
        todaysFollowUps,
        overdueFollowUps
      }
    };
  }

  return {
    intent: 'help',
    answer: 'I can answer live CRM database questions such as: "How many clients do we have?", "How many SIPs are ending this month?", "Which clients haven\'t been contacted in 30 days?", "Show today\'s pending follow-ups", "Which employees have overdue tasks?", "Generate today\'s business report", or "Prepare tomorrow\'s follow-up schedule".',
    data: { supportedIntents: 7 }
  };
}

function proposeConsequentialAction(db, user, { actionType, targetId, payload }) {
  if (user.role !== 'admin') {
    const err = new Error('Consequential AI actions require Admin authorization');
    err.status = 403;
    throw err;
  }

  const allowedTypes = new Set(['reassign_client', 'create_followup']);
  if (!allowedTypes.has(actionType)) {
    const err = new Error('Unsupported AI action type. Consequential financial mutations or unconsented mass messaging are blocked.');
    err.status = 400;
    throw err;
  }

  const proposalId = crypto.randomBytes(12).toString('hex');
  const proposal = {
    proposalId,
    actionType,
    targetId: Number(targetId),
    payload: payload || {},
    proposedByUserId: user.id,
    createdAt: Date.now(),
    expiresAt: Date.now() + 10 * 60 * 1000
  };
  pendingProposals.set(proposalId, proposal);

  logAudit(db, user, 'AI_ACTION_PROPOSED', 'ai_action', proposalId, `Proposed ${actionType} on target ${targetId}`, payload);
  return {
    proposalId,
    requiresAuthorization: true,
    expiresInSeconds: 600,
    summary: `Confirm execution of ${actionType} on record #${targetId}`
  };
}

function confirmConsequentialAction(db, user, proposalId) {
  if (user.role !== 'admin') {
    const err = new Error('Admin authorization required to confirm AI actions');
    err.status = 403;
    throw err;
  }
  const proposal = pendingProposals.get(proposalId);
  if (!proposal || proposal.expiresAt < Date.now()) {
    pendingProposals.delete(proposalId);
    const err = new Error('Proposal not found or expired');
    err.status = 404;
    throw err;
  }
  pendingProposals.delete(proposalId);

  if (proposal.actionType === 'reassign_client') {
    const empId = Number(proposal.payload.assigned_employee_id);
    db.prepare("UPDATE clients SET assigned_employee_id = ?, updated_at = datetime('now') WHERE id = ?").run(empId, proposal.targetId);
    logAudit(db, user, 'AI_ACTION_CONFIRMED', 'client', proposal.targetId, `Executed AI-proposed client reassignment to employee #${empId}`, proposal.payload);
    return { ok: true, actionType: proposal.actionType, targetId: proposal.targetId };
  }

  if (proposal.actionType === 'create_followup') {
    const { follow_up_date, purpose } = proposal.payload;
    const cli = db.prepare('SELECT assigned_employee_id FROM clients WHERE id = ?').get(proposal.targetId);
    const ins = db
      .prepare(
        `INSERT INTO follow_ups (client_id, assigned_employee_id, created_by_user_id, follow_up_date, purpose, status)
         VALUES (?, ?, ?, ?, ?, 'Scheduled')`
      )
      .run(proposal.targetId, cli?.assigned_employee_id || user.employeeId, user.id, follow_up_date || todayIST(), purpose || 'AI-scheduled portfolio review');
    logAudit(db, user, 'AI_ACTION_CONFIRMED', 'follow_up', ins.lastInsertRowid, `Executed AI-proposed follow-up creation for client #${proposal.targetId}`, proposal.payload);
    return { ok: true, actionType: proposal.actionType, followUpId: ins.lastInsertRowid };
  }

  return { ok: false };
}

module.exports = {
  answerNaturalLanguageQuery,
  proposeConsequentialAction,
  confirmConsequentialAction
};
