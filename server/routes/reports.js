const express = require('express');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const config = require('../config');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { todayIST, startOfMonthIST } = require('../utils/dates');
const { syncSipAndFollowupStatuses, getSipMonitoringSummary } = require('../services/sipMonitorService');
const { computeApplicationAgeAndPriority, getProductivityDashboard } = require('../services/crmAnalyticsService');
const { logAudit } = require('../services/auditService');

const router = express.Router();

function buildReportPayload(db, user, type, query) {
  const refDate = todayIST();
  syncSipAndFollowupStatuses(db, refDate);
  const fromDate = query.from || startOfMonthIST(refDate);
  const toDate = query.to || refDate;
  const isStaff = user.role !== 'admin';
  const empId = isStaff ? user.employeeId : (query.employeeId ? Number(query.employeeId) : null);

  if (type === 'clients') {
    const where = ['c.is_deleted = 0'];
    const params = [];
    if (empId) {
      where.push('c.assigned_employee_id = ?');
      params.push(empId);
    }
    const rows = db
      .prepare(
        `SELECT c.client_code, c.full_name, c.mobile, c.email, c.pan_masked, c.kyc_status,
                c.client_status, c.risk_profile, c.registration_date, c.last_contacted_at,
                e.full_name AS relationship_manager,
                (SELECT COUNT(*) FROM sips s WHERE s.client_id = c.id AND s.sip_status IN ('Active', 'Ending Soon')) AS active_sips,
                (SELECT COALESCE(SUM(s.sip_amount), 0) FROM sips s WHERE s.client_id = c.id AND s.sip_status IN ('Active', 'Ending Soon')) AS monthly_sip_inr
         FROM clients c LEFT JOIN employees e ON e.id = c.assigned_employee_id
         WHERE ${where.join(' AND ')}
         ORDER BY c.full_name ASC`
      )
      .all(...params);
    return {
      title: 'Client Master Report',
      columns: [
        { key: 'client_code', header: 'Client Code' },
        { key: 'full_name', header: 'Full Name' },
        { key: 'mobile', header: 'Mobile' },
        { key: 'pan_masked', header: 'PAN' },
        { key: 'kyc_status', header: 'KYC Status' },
        { key: 'client_status', header: 'Status' },
        { key: 'risk_profile', header: 'Risk Profile' },
        { key: 'relationship_manager', header: 'RM' },
        { key: 'active_sips', header: 'Active SIPs' },
        { key: 'monthly_sip_inr', header: 'Monthly SIP (INR)' },
        { key: 'last_contacted_at', header: 'Last Contacted' }
      ],
      rows
    };
  }

  if (type === 'sips') {
    const where = ['c.is_deleted = 0'];
    const params = [];
    if (empId) {
      where.push('(s.assigned_employee_id = ? OR c.assigned_employee_id = ?)');
      params.push(empId, empId);
    }
    const rows = db
      .prepare(
        `SELECT c.full_name AS client_name, s.scheme_name_snapshot AS scheme_name, s.folio_reference,
                s.sip_amount, s.sip_frequency, s.sip_start_date, s.sip_end_date, s.next_installment_date,
                s.sip_status, s.end_holding_status, e.full_name AS employee_name
         FROM sips s
         JOIN clients c ON c.id = s.client_id
         LEFT JOIN employees e ON e.id = s.assigned_employee_id
         WHERE ${where.join(' AND ')}
         ORDER BY s.sip_end_date ASC`
      )
      .all(...params);
    return {
      title: 'SIP Monitoring & Renewal Report',
      columns: [
        { key: 'client_name', header: 'Client' },
        { key: 'scheme_name', header: 'Mutual Fund Scheme' },
        { key: 'folio_reference', header: 'Folio' },
        { key: 'sip_amount', header: 'Amount (INR)' },
        { key: 'sip_frequency', header: 'Frequency' },
        { key: 'sip_start_date', header: 'Start Date' },
        { key: 'sip_end_date', header: 'End Date' },
        { key: 'sip_status', header: 'SIP Status' },
        { key: 'end_holding_status', header: 'Holding Status' },
        { key: 'employee_name', header: 'RM' }
      ],
      rows
    };
  }

  if (type === 'followups') {
    const where = ['c.is_deleted = 0', 'f.follow_up_date >= ?', 'f.follow_up_date <= ?'];
    const params = [fromDate, toDate];
    if (empId) {
      where.push('f.assigned_employee_id = ?');
      params.push(empId);
    }
    const rows = db
      .prepare(
        `SELECT c.full_name AS client_name, e.full_name AS employee_name, f.follow_up_date,
                f.purpose, f.status, f.last_contacted_date, f.next_follow_up_date, f.contact_outcome
         FROM follow_ups f
         JOIN clients c ON c.id = f.client_id
         LEFT JOIN employees e ON e.id = f.assigned_employee_id
         WHERE ${where.join(' AND ')}
         ORDER BY f.follow_up_date DESC`
      )
      .all(...params);
    return {
      title: `Follow-up Activity Report (${fromDate} to ${toDate})`,
      columns: [
        { key: 'client_name', header: 'Client' },
        { key: 'employee_name', header: 'RM' },
        { key: 'follow_up_date', header: 'Follow-up Date' },
        { key: 'purpose', header: 'Purpose' },
        { key: 'status', header: 'Status' },
        { key: 'last_contacted_date', header: 'Last Contacted' },
        { key: 'next_follow_up_date', header: 'Next Follow-up' },
        { key: 'contact_outcome', header: 'Outcome' }
      ],
      rows
    };
  }

  if (type === 'employee-performance') {
    const where = empId ? 'WHERE e.id = ?' : "WHERE r.name = 'staff'";
    const params = empId ? [empId] : [];
    const rows = db
      .prepare(
        `SELECT e.employee_code, e.full_name, e.designation, e.status,
                (SELECT COUNT(*) FROM clients c WHERE c.assigned_employee_id = e.id AND c.is_deleted = 0) AS assigned_clients,
                (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status = 'Completed' AND f.follow_up_date >= ? AND f.follow_up_date <= ?) AS completed_followups,
                (SELECT COUNT(*) FROM follow_ups f WHERE f.assigned_employee_id = e.id AND f.status IN ('Pending', 'Scheduled', 'Overdue')) AS pending_followups,
                (SELECT COUNT(*) FROM tasks t WHERE (t.assigned_employee_id = e.id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.employee_id = e.id)) AND t.status IN ('To Do', 'Pending', 'In Progress', 'Rejected / Rework Required')) AS pending_tasks,
                (SELECT COALESCE(SUM(s.sip_amount), 0) FROM sips s WHERE s.assigned_employee_id = e.id AND s.sip_status IN ('Active', 'Ending Soon')) AS active_monthly_sip_inr
         FROM employees e
         JOIN users u ON u.id = e.user_id
         JOIN roles r ON r.id = u.role_id
         ${where}
         ORDER BY assigned_clients DESC`
      )
      .all(fromDate, toDate, ...params);
    return {
      title: `Employee Performance Report (${fromDate} to ${toDate})`,
      columns: [
        { key: 'employee_code', header: 'Code' },
        { key: 'full_name', header: 'Employee Name' },
        { key: 'designation', header: 'Designation' },
        { key: 'status', header: 'Status' },
        { key: 'assigned_clients', header: 'Assigned Clients' },
        { key: 'completed_followups', header: 'Completed Follow-ups' },
        { key: 'pending_followups', header: 'Pending Follow-ups' },
        { key: 'pending_tasks', header: 'Pending Tasks' },
        { key: 'active_monthly_sip_inr', header: 'Monthly SIP Book (INR)' }
      ],
      rows
    };
  }

  if (type === 'leads') {
    const where = ['1=1'];
    const params = [];
    if (empId) {
      where.push('l.assigned_employee_id = ?');
      params.push(empId);
    }
    const rows = db
      .prepare(
        `SELECT l.name, l.phone, l.email, l.lead_source, l.enquiry_date, l.interest_level,
                l.lead_status, l.follow_up_date, l.goal, e.full_name AS employee_name
         FROM leads l LEFT JOIN employees e ON e.id = l.assigned_employee_id
         WHERE ${where.join(' AND ')}
         ORDER BY l.enquiry_date DESC`
      )
      .all(...params);
    return {
      title: 'Lead Pipeline & Conversion Report',
      columns: [
        { key: 'name', header: 'Lead Name' },
        { key: 'phone', header: 'Phone' },
        { key: 'email', header: 'Email' },
        { key: 'lead_source', header: 'Source' },
        { key: 'enquiry_date', header: 'Enquiry Date' },
        { key: 'interest_level', header: 'Interest' },
        { key: 'lead_status', header: 'Status' },
        { key: 'goal', header: 'Goal' },
        { key: 'employee_name', header: 'Assigned RM' }
      ],
      rows
    };
  }

  if (type === 'monthly-business') {
    const sipSum = getSipMonitoringSummary(db, { employeeId: empId, refDate });
    const clientScope = empId ? 'AND assigned_employee_id = ?' : '';
    const scopeParam = empId ? [empId] : [];
    const totalClients = db.prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE is_deleted = 0 ${clientScope}`).get(...scopeParam).cnt;
    const newClients = db.prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE is_deleted = 0 AND registration_date >= ? AND registration_date <= ? ${clientScope}`).get(fromDate, toDate, ...scopeParam).cnt;
    const fuCompleted = db.prepare(`SELECT COUNT(*) AS cnt FROM follow_ups WHERE status = 'Completed' AND follow_up_date >= ? AND follow_up_date <= ? ${empId ? 'AND assigned_employee_id = ?' : ''}`).get(fromDate, toDate, ...scopeParam).cnt;
    const fuOverdue = db.prepare(`SELECT COUNT(*) AS cnt FROM follow_ups WHERE status = 'Overdue' ${empId ? 'AND assigned_employee_id = ?' : ''}`).get(...scopeParam).cnt;
    const leadsConverted = db.prepare(`SELECT COUNT(*) AS cnt FROM leads WHERE lead_status = 'Converted' AND enquiry_date >= ? AND enquiry_date <= ? ${empId ? 'AND assigned_employee_id = ?' : ''}`).get(fromDate, toDate, ...scopeParam).cnt;

    const rows = [
      { metric: 'Reporting Period', value: `${fromDate} to ${toDate}` },
      { metric: 'Total Active Clients', value: totalClients },
      { metric: 'New Clients in Period', value: newClients },
      { metric: 'Active SIP Count', value: sipSum.totalActiveSips },
      { metric: 'Monthly SIP Book (INR)', value: sipSum.totalMonthlySipAmount },
      { metric: 'SIPs Ending Within 30 Days', value: sipSum.endingWithin30Days },
      { metric: 'Failed / Bounced SIPs', value: sipSum.failedOrBounced },
      { metric: 'Follow-ups Completed in Period', value: fuCompleted },
      { metric: 'Current Overdue Follow-ups', value: fuOverdue },
      { metric: 'Leads Converted in Period', value: leadsConverted }
    ];
    return {
      title: `Monthly Business Summary (${fromDate} to ${toDate})`,
      columns: [
        { key: 'metric', header: 'Business Metric' },
        { key: 'value', header: 'Value' }
      ],
      rows
    };
  }

  return null;
}

router.get('/kp-crm-workbook', requireAuth, async (req, res, next) => {
  try {
    const db = getDb();
    const refDate = todayIST();
    const wb = new ExcelJS.Workbook();
    wb.creator = `${config.FIRM_NAME} (${config.FIRM_ARN})`;
    wb.created = new Date();

    const styleHeader = (row) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF063B50' } };
    };

    // Tab 1: Client Master
    const wsMaster = wb.addWorksheet('Client Master');
    wsMaster.addRow([`${config.FIRM_NAME} (ARN: ${config.FIRM_ARN}) — Client Master`]);
    wsMaster.addRow([`Generated: ${refDate}`]);
    wsMaster.addRow([]);
    styleHeader(wsMaster.addRow(['Client Code', 'PAN', 'Client Name', 'Family Tag', 'First Onboarded', 'Primary Rep', 'Status', 'Phone', 'Email', 'App Count', 'Historical SIP (INR)', 'Notes']));
    const clients = db.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM applications a WHERE a.client_id = c.id) AS app_count
       FROM clients c WHERE c.is_deleted = 0 ORDER BY c.client_code ASC`
    ).all();
    for (const c of clients) {
      wsMaster.addRow([c.client_code, c.pan_masked || '', c.full_name, c.family_tag || '', c.registration_date || '', c.primary_rep_label || 'Direct', c.master_status || 'Active', c.mobile || '', c.email || '', c.app_count || 0, c.historical_sip_amount || 0, c.notes || '']);
    }

    // Tab 2: Applications Register
    const wsApps = wb.addWorksheet('Applications Register');
    wsApps.addRow(['Applications Register (End-to-End Submission to Execution)']);
    wsApps.addRow([`Generated: ${refDate}`]);
    wsApps.addRow([]);
    styleHeader(wsApps.addRow(['App ID', 'Date Submitted', 'Client Code', 'Client Name', 'Action Type', 'Fund / Scheme', 'Folio', 'Amount (INR)', 'Frequency', 'Platform', 'Collected By', 'Executed By', 'Status', 'Date Done', 'Age (days)', 'Priority', 'Notes']));
    const apps = db.prepare(
      `SELECT a.*, c.client_code, c.full_name AS client_name
       FROM applications a JOIN clients c ON c.id = a.client_id WHERE c.is_deleted = 0 ORDER BY a.date_submitted DESC, a.id DESC`
    ).all().map((a) => computeApplicationAgeAndPriority(a, refDate));
    for (const a of apps) {
      wsApps.addRow([a.app_code, a.date_submitted, a.client_code, a.client_name, a.action_type, a.scheme_name || '', a.folio_number || '', a.amount || 0, a.frequency, a.platform, a.collected_by_label, a.executed_by_label || '—', a.status, a.date_done || '', a.age_days, a.priority, a.notes || '']);
    }

    // Tab 3: Activities
    const wsAct = wb.addWorksheet('Activities');
    wsAct.addRow(['Sales Activities Log']);
    wsAct.addRow([`Generated: ${refDate}`]);
    wsAct.addRow([]);
    styleHeader(wsAct.addRow(['Activity ID', 'Date', 'Client Code', 'Client Name', 'Rep', 'Mode', 'Activity Type', 'Outcome', 'Next Follow-up Date', 'Notes']));
    const acts = db.prepare(
      `SELECT act.*, c.client_code, c.full_name AS client_name
       FROM activities act JOIN clients c ON c.id = act.client_id WHERE c.is_deleted = 0 ORDER BY act.activity_date DESC, act.id DESC`
    ).all();
    for (const ac of acts) {
      wsAct.addRow([ac.activity_code, ac.activity_date, ac.client_code, ac.client_name, ac.rep_label, ac.mode, ac.activity_type, ac.outcome, ac.next_follow_up_date || '', ac.notes || '']);
    }

    // Tab 4: Productivity Dashboard
    const prod = getProductivityDashboard(db, { period: 'month', refDate });
    const wsProd = wb.addWorksheet('Productivity Dashboard');
    wsProd.addRow(['Koncept Philosophy — Productivity Dashboard (This Month)']);
    wsProd.addRow([]);
    styleHeader(wsProd.addRow(['Sales Rep', 'Clients Served', 'SIPs Collected', 'SIP INR/mo', 'Lumpsums', 'Lumpsum INR', 'Pipeline Added', 'Conversions', 'Overdue Follow-ups']));
    for (const s of prod.salesProductivity) {
      wsProd.addRow([s.rep_name, s.clients_served, s.sips_collected_count, s.sip_monthly_added, s.lumpsums_collected_count, s.lumpsum_total, s.pipeline_items_added, s.conversions, s.overdue_followups]);
    }
    wsProd.addRow([]);
    styleHeader(wsProd.addRow(['Ops Executive', 'Assigned', 'Completed', 'Completion %', 'Avg Age Pending', 'Oldest Pending (d)', 'Still Pending', 'Half Done', 'Stuck']));
    for (const o of prod.opsProductivity) {
      wsProd.addRow([o.exec_name, o.applications_assigned, o.completed, `${o.completion_pct}%`, o.avg_age_pending, o.oldest_pending_days, o.still_pending, o.half_done, o.stuck_count]);
    }

    // Tab 5: Client 360 Summary
    const ws360 = wb.addWorksheet('Client 360 Summary');
    ws360.addRow(['Client 360 Summary']);
    ws360.addRow([]);
    styleHeader(ws360.addRow(['Client Code', 'Client Name', 'Family Tag', 'Primary Rep', 'Status', 'Total Invested (INR)', 'Total Redeemed (INR)', 'Net Position (INR)']));
    for (const c of clients) {
      const cApps = apps.filter((a) => a.client_id === c.id);
      const inv = cApps.filter((a) => a.action_type === 'Purchase' || a.action_type === 'SIP - Start').reduce((s, a) => s + Number(a.amount || 0), 0);
      const red = cApps.filter((a) => a.action_type === 'Redemption').reduce((s, a) => s + Number(a.amount || 0), 0);
      ws360.addRow([c.client_code, c.full_name, c.family_tag || '', c.primary_rep_label || 'Direct', c.master_status || 'Active', inv, red, inv - red]);
    }

    wb.worksheets.forEach((ws) => {
      ws.columns.forEach((col) => {
        col.width = 18;
      });
    });

    logAudit(db, req.user, 'REPORT_GENERATED', 'report', 'kp-crm-workbook', 'Exported 5-tab KP_CRM_v1.xlsx workbook', null, req.clientIp);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="KP_CRM_v1_${todayIST()}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    return next(err);
  }
});

router.get('/:type', requireAuth, async (req, res, next) => {
  try {
    const type = req.params.type;
    const format = String(req.query.format || 'json').toLowerCase();
    const db = getDb();

    if (type === 'employee-performance' && req.user.role !== 'admin' && req.query.employeeId && Number(req.query.employeeId) !== req.user.employeeId) {
      return res.status(403).json({ error: 'Cannot export another employee performance report' });
    }

    const report = buildReportPayload(db, req.user, type, req.query);
    if (!report) return res.status(404).json({ error: 'Unknown report type' });

    logAudit(db, req.user, 'REPORT_GENERATED', 'report', type, `Generated ${type} report (${format.toUpperCase()})`, { format, rowCount: report.rows.length }, req.clientIp);

    if (format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      wb.creator = config.FIRM_NAME;
      wb.created = new Date();
      const ws = wb.addWorksheet('Report');

      ws.addRow([`${config.FIRM_NAME} (${config.FIRM_ARN}) — ${report.title}`]);
      ws.addRow([`Generated on ${new Date().toISOString()} by ${req.user.fullName} (${req.user.role})`]);
      ws.addRow([]);

      const headerRow = ws.addRow(report.columns.map((c) => c.header));
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF063B50' } };

      for (const row of report.rows) {
        ws.addRow(report.columns.map((c) => row[c.key] ?? ''));
      }

      ws.columns.forEach((col) => {
        col.width = 20;
      });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="koncept-${type}-${todayIST()}.xlsx"`);
      await wb.xlsx.write(res);
      return res.end();
    }

    if (format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="koncept-${type}-${todayIST()}.pdf"`);

      const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
      doc.pipe(res);

      doc.fontSize(16).fillColor('#063B50').text(`${config.FIRM_NAME} (${config.FIRM_ARN})`);
      doc.fontSize(12).fillColor('#087F8C').text(report.title);
      doc.fontSize(8).fillColor('#4A6572').text(`Generated: ${new Date().toLocaleString('en-IN')} | Exported by: ${req.user.fullName} (${req.user.role}) | Total rows: ${report.rows.length}`);
      doc.moveDown(0.8);

      const cols = report.columns;
      const usableWidth = doc.page.width - 72;
      const colWidth = usableWidth / cols.length;

      let y = doc.y;
      doc.rect(36, y, usableWidth, 20).fill('#063B50');
      doc.fillColor('#FFFFFF').fontSize(8);
      cols.forEach((c, idx) => {
        doc.text(c.header, 40 + idx * colWidth, y + 5, { width: colWidth - 6, ellipsis: true });
      });
      y += 22;

      doc.fillColor('#0B2733').fontSize(7.5);
      for (let rIdx = 0; rIdx < report.rows.length; rIdx++) {
        if (y > doc.page.height - 50) {
          doc.addPage({ margin: 36, size: 'A4', layout: 'landscape' });
          y = 36;
        }
        if (rIdx % 2 === 1) {
          doc.rect(36, y - 2, usableWidth, 16).fill('#F4F8FA');
          doc.fillColor('#0B2733');
        }
        const row = report.rows[rIdx];
        cols.forEach((c, idx) => {
          const val = row[c.key] === null || row[c.key] === undefined ? '-' : String(row[c.key]);
          doc.text(val, 40 + idx * colWidth, y + 2, { width: colWidth - 6, height: 14, ellipsis: true });
        });
        y += 17;
      }

      doc.end();
      return;
    }

    return res.json(report);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
