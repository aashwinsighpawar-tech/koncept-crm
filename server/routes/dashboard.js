const express = require('express');
const { getDb } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { todayIST, startOfMonthIST } = require('../utils/dates');
const { syncSipAndFollowupStatuses, getSipMonitoringSummary } = require('../services/sipMonitorService');
const { getPortfolioOverview } = require('../services/portfolioService');

const router = express.Router();

router.get('/admin', requireRole('admin'), (req, res) => {
  const db = getDb();
  const refDate = todayIST();
  syncSipAndFollowupStatuses(db, refDate);

  const fromDate = req.query.from || startOfMonthIST(refDate);
  const toDate = req.query.to || refDate;
  const employeeFilter = req.query.employeeId ? Number(req.query.employeeId) : null;

  const empClause = employeeFilter ? ' AND c.assigned_employee_id = ?' : '';
  const empParams = employeeFilter ? [employeeFilter] : [];

  // Client Analytics
  const totalClients = db.prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE c.is_deleted = 0 ${empClause}`).get(...empParams).cnt;
  const activeClients = db.prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE c.is_deleted = 0 AND c.client_status = 'Active' ${empClause}`).get(...empParams).cnt;
  const newClientsInRange = db
    .prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE c.is_deleted = 0 AND c.registration_date >= ? AND c.registration_date <= ? ${empClause}`)
    .get(fromDate, toDate, ...empParams).cnt;
  const clientsContacted = db.prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE c.is_deleted = 0 AND c.last_contacted_at IS NOT NULL ${empClause}`).get(...empParams).cnt;
  const clientsNotContacted = db.prepare(`SELECT COUNT(*) AS cnt FROM clients c WHERE c.is_deleted = 0 AND c.last_contacted_at IS NULL ${empClause}`).get(...empParams).cnt;
  const clientsRequiringAttention = db
    .prepare(
      `SELECT COUNT(DISTINCT c.id) AS cnt FROM clients c
       WHERE c.is_deleted = 0 ${empClause}
         AND (
           c.client_status = 'Requires Attention'
           OR c.kyc_status IN ('Rejected', 'Pending')
           OR EXISTS (SELECT 1 FROM follow_ups f WHERE f.client_id = c.id AND f.status = 'Overdue')
           OR EXISTS (SELECT 1 FROM sips s WHERE s.client_id = c.id AND s.sip_status = 'Failed/Bounced')
         )`
    )
    .get(...empParams).cnt;

  // Follow-up Analytics (range-aware for total/completed, live operational for pending/overdue/today)
  const fuEmpClause = employeeFilter ? ' AND f.assigned_employee_id = ?' : '';
  const totalFollowUps = db
    .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups f JOIN clients c ON c.id = f.client_id WHERE c.is_deleted = 0 AND f.follow_up_date >= ? AND f.follow_up_date <= ? ${fuEmpClause}`)
    .get(fromDate, toDate, ...empParams).cnt;
  const completedFollowUps = db
    .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups f JOIN clients c ON c.id = f.client_id WHERE c.is_deleted = 0 AND f.status = 'Completed' AND f.follow_up_date >= ? AND f.follow_up_date <= ? ${fuEmpClause}`)
    .get(fromDate, toDate, ...empParams).cnt;
  const pendingFollowUps = db
    .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups f JOIN clients c ON c.id = f.client_id WHERE c.is_deleted = 0 AND f.status IN ('Pending', 'Scheduled', 'Not Contacted') ${fuEmpClause}`)
    .get(...empParams).cnt;
  const overdueFollowUps = db
    .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups f JOIN clients c ON c.id = f.client_id WHERE c.is_deleted = 0 AND f.status = 'Overdue' ${fuEmpClause}`)
    .get(...empParams).cnt;
  const todaysScheduledFollowUps = db
    .prepare(`SELECT COUNT(*) AS cnt FROM follow_ups f JOIN clients c ON c.id = f.client_id WHERE c.is_deleted = 0 AND f.follow_up_date = ? AND f.status != 'Completed' ${fuEmpClause}`)
    .get(refDate, ...empParams).cnt;

  // SIP Analytics
  const sipAnalytics = getSipMonitoringSummary(db, { employeeId: employeeFilter, refDate });

  // Staff Analytics (excludes Admin accounts from staff roster)
  const totalEmployees = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM employees e
       JOIN users u ON u.id = e.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE e.status = 'active' AND r.name = 'staff'`
    )
    .get().cnt;
  const staffBreakdown = db
    .prepare(
      `SELECT e.id, e.employee_code, e.full_name, e.designation, e.status,
              (SELECT COUNT(*) FROM clients c WHERE c.assigned_employee_id = e.id AND c.is_deleted = 0) AS clients_assigned,
              (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status = 'Completed' AND f.follow_up_date >= ? AND f.follow_up_date <= ?) AS followups_completed,
              (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status IN ('Pending', 'Scheduled', 'Overdue', 'Not Contacted')) AS pending_followups,
              (SELECT COUNT(*) FROM tasks t WHERE (t.assigned_employee_id = e.id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = e.id)) AND t.status IN ('To Do', 'Pending', 'In Progress', 'Rejected / Rework Required')) AS pending_tasks,
              (SELECT COUNT(*) FROM communication_logs cl WHERE cl.employee_id = e.id AND date(cl.occurred_at) >= ? AND date(cl.occurred_at) <= ?) AS comms_logged,
              (SELECT COALESCE(SUM(s.sip_amount), 0) FROM sips s WHERE s.assigned_employee_id = e.id AND s.sip_status IN ('Active', 'Ending Soon')) AS monthly_sip_book
       FROM employees e
       JOIN users u ON u.id = e.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE e.status = 'active' AND r.name = 'staff'
       ORDER BY clients_assigned DESC, followups_completed DESC`
    )
    .all(fromDate, toDate, fromDate, toDate);

  // Charts & Breakdowns
  const sipsByCategory = db
    .prepare(
      `SELECT m.category AS label, COUNT(*) AS count, COALESCE(SUM(s.sip_amount), 0) AS amount
       FROM sips s
       JOIN clients c ON c.id = s.client_id
       JOIN mutual_fund_schemes m ON m.id = s.scheme_id
       WHERE c.is_deleted = 0 AND s.sip_status IN ('Active', 'Ending Soon') ${employeeFilter ? 'AND s.assigned_employee_id = ?' : ''}
       GROUP BY m.category
       ORDER BY amount DESC`
    )
    .all(...empParams);

  const clientsByStatus = db
    .prepare(
      `SELECT client_status AS label, COUNT(*) AS count
       FROM clients c WHERE c.is_deleted = 0 ${empClause}
       GROUP BY client_status`
    )
    .all(...empParams);

  const followUpsByStatus = db
    .prepare(
      `SELECT f.status AS label, COUNT(*) AS count
       FROM follow_ups f JOIN clients c ON c.id = f.client_id
       WHERE c.is_deleted = 0 ${fuEmpClause}
       GROUP BY f.status`
    )
    .all(...empParams);

  const recentActivity = db
    .prepare(
      `SELECT cl.id, cl.channel, cl.subject, cl.occurred_at, c.full_name AS client_name, e.full_name AS employee_name
       FROM communication_logs cl
       LEFT JOIN clients c ON c.id = cl.client_id
       LEFT JOIN employees e ON e.id = cl.employee_id
       ORDER BY cl.occurred_at DESC
       LIMIT 10`
    )
    .all();

  const leadSummary = db
    .prepare(
      `SELECT lead_status AS label, COUNT(*) AS count FROM leads GROUP BY lead_status`
    )
    .all();

  const portfolioSummary = getPortfolioOverview(db, { employeeId: employeeFilter });

  return res.json({
    range: { from: fromDate, to: toDate, refDate },
    clientAnalytics: {
      totalClients,
      activeClients,
      newClientsThisMonth: newClientsInRange,
      clientsContacted,
      clientsNotContacted,
      clientsRequiringAttention
    },
    followUpAnalytics: {
      totalFollowUps,
      completedFollowUps,
      pendingFollowUps,
      overdueFollowUps,
      todaysScheduledFollowUps
    },
    sipAnalytics,
    staffAnalytics: {
      totalEmployees,
      staffBreakdown
    },
    portfolioSummary: {
      totalInvestedAmount: portfolioSummary.totalInvestedAmount,
      currentPortfolioValue: portfolioSummary.currentPortfolioValue,
      absoluteReturns: portfolioSummary.absoluteReturns,
      hasSufficientValuation: portfolioSummary.hasSufficientValuation,
      allocation: portfolioSummary.allocation
    },
    charts: {
      sipsByCategory,
      clientsByStatus,
      followUpsByStatus,
      leadSummary
    },
    recentActivity
  });
});

router.get('/staff', requireAuth, (req, res) => {
  const db = getDb();
  const refDate = todayIST();
  syncSipAndFollowupStatuses(db, refDate);

  const employeeId = req.user.role === 'admin' && req.query.employeeId
    ? Number(req.query.employeeId)
    : req.user.employeeId;

  if (!employeeId) {
    return res.status(400).json({ error: 'No employee profile linked to this account' });
  }

  const fromDate = req.query.from || startOfMonthIST(refDate);
  const toDate = req.query.to || refDate;

  const assignedClients = db
    .prepare(
      `SELECT c.id, c.client_code, c.full_name, c.mobile, c.client_status, c.kyc_status, c.last_contacted_at,
              (SELECT COALESCE(SUM(s.sip_amount), 0) FROM sips s WHERE s.client_id = c.id AND s.sip_status IN ('Active', 'Ending Soon')) AS monthly_sip
       FROM clients c
       WHERE c.assigned_employee_id = ? AND c.is_deleted = 0
       ORDER BY c.full_name ASC`
    )
    .all(employeeId);

  const todaysFollowUps = db
    .prepare(
      `SELECT f.*, c.full_name AS client_name, c.mobile AS client_mobile
       FROM follow_ups f JOIN clients c ON c.id = f.client_id
       WHERE f.assigned_employee_id = ? AND c.is_deleted = 0
         AND (f.follow_up_date = ? OR f.status = 'Overdue') AND f.status != 'Completed'
       ORDER BY CASE WHEN f.status = 'Overdue' THEN 0 ELSE 1 END, f.follow_up_date ASC`
    )
    .all(employeeId, refDate);

  const assignedTasks = db
    .prepare(
      `SELECT t.*, c.full_name AS client_name
       FROM tasks t LEFT JOIN clients c ON c.id = t.client_id
       WHERE (t.assigned_employee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = ?))
         AND t.status IN ('To Do', 'Pending', 'In Progress', 'Rejected / Rework Required', 'Submitted for Review')
       ORDER BY t.due_date ASC`
    )
    .all(employeeId, employeeId);

  const sipSummary = getSipMonitoringSummary(db, { employeeId, refDate });

  const dailyActivities = db
    .prepare(
      `SELECT cl.*, c.full_name AS client_name
       FROM communication_logs cl LEFT JOIN clients c ON c.id = cl.client_id
       WHERE cl.employee_id = ?
       ORDER BY cl.occurred_at DESC
       LIMIT 15`
    )
    .all(employeeId);

  const completedInRange = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM follow_ups
       WHERE assigned_employee_id = ? AND status = 'Completed' AND follow_up_date >= ? AND follow_up_date <= ?`
    )
    .get(employeeId, fromDate, toDate).cnt;

  const totalInRange = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM follow_ups
       WHERE assigned_employee_id = ? AND follow_up_date >= ? AND follow_up_date <= ?`
    )
    .get(employeeId, fromDate, toDate).cnt;

  const notContactedCount = assignedClients.filter((c) => !c.last_contacted_at).length;

  return res.json({
    range: { from: fromDate, to: toDate, refDate },
    performance: {
      assignedClientsCount: assignedClients.length,
      notContactedCount,
      todaysFollowUpsCount: todaysFollowUps.length,
      pendingTasksCount: assignedTasks.length,
      completedFollowUpsInRange: completedInRange,
      totalFollowUpsInRange: totalInRange,
      completionRatePct: totalInRange > 0 ? Math.round((completedInRange / totalInRange) * 100) : 0,
      activeSipCount: sipSummary.totalActiveSips,
      monthlySipBook: sipSummary.totalMonthlySipAmount
    },
    assignedClients,
    todaysFollowUps,
    assignedTasks,
    upcomingSipEndings: sipSummary.upcomingEndings,
    dailyActivities
  });
});

module.exports = router;
