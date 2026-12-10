const { todayIST, addDays, daysBetween, startOfMonthIST } = require('../utils/dates');
const { decryptText } = require('../utils/crypto');

function computeApplicationAgeAndPriority(app, refDate = todayIST()) {
  const endRef = app.status === 'Done' && app.date_done ? app.date_done : refDate;
  const ageDays = Math.max(0, daysBetween(app.date_submitted, endRef));

  let priority = 'LOW';
  if (app.status === 'Pending' || app.status === 'Half Done' || app.status === 'In Progress' || app.status === 'Stuck') {
    if (ageDays >= 7 && Number(app.amount || 0) >= 50000) priority = 'CRITICAL';
    else if (ageDays >= 5 || app.status === 'Stuck') priority = 'HIGH';
    else if (ageDays >= 3) priority = 'MEDIUM';
  }

  return {
    ...app,
    age_days: ageDays,
    priority
  };
}

function getPeriodRange(period = 'month', refDate = todayIST()) {
  if (period === 'today') return { from: refDate, to: refDate };
  if (period === 'week') {
    const d = new Date(`${refDate}T00:00:00Z`);
    const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
    return { from: addDays(refDate, -dow), to: refDate };
  }
  if (period === 'quarter') {
    const [y, m] = refDate.split('-').map(Number);
    const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(qStartMonth).padStart(2, '0')}-01`, to: refDate };
  }
  if (period === 'all') return { from: '1900-01-01', to: '2999-12-31' };
  return { from: startOfMonthIST(refDate), to: refDate };
}

function getClientMasterAudit(db) {
  const clients = db
    .prepare(
      `SELECT c.id, c.client_code, c.full_name, c.pan_masked, c.family_tag, c.master_status,
              c.primary_rep_label, c.assigned_employee_id, c.historical_sip_amount, c.last_contacted_at,
              e.full_name AS assigned_employee_name,
              (SELECT COALESCE(SUM(a.amount), 0) FROM applications a WHERE a.client_id = c.id AND a.action_type IN ('Purchase', 'SIP - Start', 'Redemption', 'Switch')) AS app_volume,
              (SELECT COUNT(*) FROM applications a WHERE a.client_id = c.id) AS app_count
       FROM clients c
       LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE c.is_deleted = 0
       ORDER BY c.client_code ASC`
    )
    .all();

  const byStatus = {};
  const byRep = {};
  const familyCounts = {};
  const missingPan = [];
  const orphanClients = [];

  for (const c of clients) {
    const st = c.master_status || 'Active';
    byStatus[st] = (byStatus[st] || 0) + 1;

    const rep = c.primary_rep_label || c.assigned_employee_name || 'Direct';
    byRep[rep] = (byRep[rep] || 0) + 1;

    if (c.family_tag && c.family_tag.trim() && c.family_tag.trim().toLowerCase() !== 'solo') {
      const ft = c.family_tag.trim();
      familyCounts[ft] = (familyCounts[ft] || 0) + 1;
    }

    if (!c.pan_masked) {
      missingPan.push({
        id: c.id,
        client_code: c.client_code,
        full_name: c.full_name,
        primary_rep: rep,
        master_status: st,
        app_volume: c.app_volume
      });
    }

    const isOrphan = !c.assigned_employee_id && (!c.primary_rep_label || c.primary_rep_label === 'Direct' || c.primary_rep_label === 'Walk-in' || c.primary_rep_label === 'Unknown');
    if (isOrphan) {
      orphanClients.push({
        id: c.id,
        client_code: c.client_code,
        full_name: c.full_name,
        master_status: st,
        app_count: c.app_count,
        value_at_stake: c.app_volume,
        historical_sip_amount: c.historical_sip_amount || 0
      });
    }
  }

  orphanClients.sort((a, b) => (b.value_at_stake + b.historical_sip_amount) - (a.value_at_stake + a.historical_sip_amount));

  return {
    totalClients: clients.length,
    byStatus: Object.entries(byStatus).map(([label, count]) => ({ label, count })),
    byPrimaryRep: Object.entries(byRep).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    familyCount: Object.keys(familyCounts).length,
    soloCount: clients.filter((c) => !c.family_tag || !c.family_tag.trim() || c.family_tag.trim().toLowerCase() === 'solo').length,
    families: Object.entries(familyCounts).map(([family_tag, member_count]) => ({ family_tag, member_count })).sort((a, b) => b.member_count - a.member_count),
    missingPanCount: missingPan.length,
    missingPan,
    orphanCount: orphanClients.length,
    orphanClients
  };
}

function summarizeFlowWindow(apps, fromDate, toDate) {
  let applicationsIn = 0;
  let businessAmount = 0;
  let redemptionsAmount = 0;

  for (const a of apps) {
    if (a.date_submitted >= fromDate && a.date_submitted <= toDate) {
      applicationsIn += 1;
      if (a.action_type === 'Purchase' || a.action_type === 'SIP - Start') {
        businessAmount += Number(a.amount || 0);
      } else if (a.action_type === 'Redemption') {
        redemptionsAmount += Number(a.amount || 0);
      }
    }
  }
  return {
    applicationsIn,
    businessAmount,
    redemptionsAmount,
    netFlow: businessAmount - redemptionsAmount
  };
}

function getProductivityDashboard(db, { period = 'month', refDate = todayIST() } = {}) {
  const { from, to } = getPeriodRange(period, refDate);
  const weekRange = getPeriodRange('week', refDate);
  const monthRange = getPeriodRange('month', refDate);

  const rawApps = db
    .prepare(
      `SELECT a.*, c.full_name AS client_name, c.client_code, c.family_tag, c.master_status, c.primary_rep_label, c.assigned_employee_id
       FROM applications a
       JOIN clients c ON c.id = a.client_id
       WHERE c.is_deleted = 0`
    )
    .all();

  const apps = rawApps.map((a) => computeApplicationAgeAndPriority(a, refDate));
  const activities = db
    .prepare(
      `SELECT act.*, c.full_name AS client_name, c.client_code, c.master_status
       FROM activities act
       JOIN clients c ON c.id = act.client_id
       WHERE c.is_deleted = 0`
    )
    .all();

  const clients = db
    .prepare(
      `SELECT c.*, e.full_name AS assigned_employee_name
       FROM clients c
       LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE c.is_deleted = 0`
    )
    .all();

  // Pending backlog
  const openApps = apps.filter((a) => a.status !== 'Done' && a.status !== 'Rejected');
  const oldestPendingDays = openApps.length ? Math.max(...openApps.map((a) => a.age_days)) : 0;
  const valueAtStake = openApps.reduce((s, a) => s + Number(a.amount || 0), 0);

  const firmOverview = {
    today: summarizeFlowWindow(apps, refDate, refDate),
    week: summarizeFlowWindow(apps, weekRange.from, weekRange.to),
    month: summarizeFlowWindow(apps, monthRange.from, monthRange.to),
    pendingBacklog: {
      count: openApps.length,
      oldestDays: oldestPendingDays,
      valueAtStake
    },
    newClientsThisMonth: clients.filter((c) => c.registration_date >= monthRange.from && c.registration_date <= monthRange.to).length
  };

  // Sales Productivity (per active Sales rep + Director direct wins)
  const salesEmps = db
    .prepare(
      `SELECT e.id, e.full_name, e.employee_code, e.team_role
       FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE e.status = 'active' AND e.team_role IN ('sales', 'director')
       ORDER BY CASE WHEN e.team_role = 'sales' THEN 0 ELSE 1 END, e.full_name ASC`
    )
    .all();

  const salesProductivity = salesEmps.map((rep) => {
    const firstName = rep.full_name.split(' ')[0].toLowerCase();
    const repApps = apps.filter(
      (a) =>
        a.date_submitted >= from &&
        a.date_submitted <= to &&
        (a.collected_by_employee_id === rep.id || (a.collected_by_label || '').toLowerCase().startsWith(firstName))
    );

    const uniqueClients = new Set(repApps.map((a) => a.client_id)).size;
    const sips = repApps.filter((a) => a.action_type === 'SIP - Start');
    const lumpsums = repApps.filter((a) => a.action_type === 'Purchase');

    const repActivitiesInPeriod = activities.filter(
      (ac) =>
        ac.activity_date >= from &&
        ac.activity_date <= to &&
        (ac.employee_id === rep.id || (ac.rep_label || '').toLowerCase().startsWith(firstName))
    );

    const pipelineItemsAdded = repActivitiesInPeriod.filter(
      (ac) => ac.activity_type === 'Pipeline update' && (ac.outcome === 'Interested' || ac.outcome === 'Needs more info')
    ).length;

    const conversions = repActivitiesInPeriod.filter((ac) => ac.outcome === 'Converted').length;

    const overdueFollowUps = activities.filter(
      (ac) =>
        (ac.employee_id === rep.id || (ac.rep_label || '').toLowerCase().startsWith(firstName)) &&
        ac.next_follow_up_date &&
        ac.next_follow_up_date < refDate &&
        ac.outcome !== 'Converted' &&
        ac.outcome !== 'Not Interested'
    ).length;

    return {
      employee_id: rep.id,
      rep_name: rep.full_name,
      team_role: rep.team_role,
      clients_served: uniqueClients,
      sips_collected_count: sips.length,
      sip_monthly_added: sips.reduce((s, a) => s + Number(a.amount || 0), 0),
      lumpsums_collected_count: lumpsums.length,
      lumpsum_total: lumpsums.reduce((s, a) => s + Number(a.amount || 0), 0),
      pipeline_items_added: pipelineItemsAdded,
      conversions,
      overdue_followups: overdueFollowUps
    };
  });

  // Ops Executive Productivity
  const opsEmps = db
    .prepare(
      `SELECT e.id, e.full_name, e.employee_code
       FROM employees e
       JOIN users u ON u.id = e.user_id
       WHERE e.status = 'active' AND e.team_role = 'ops'
       ORDER BY e.full_name ASC`
    )
    .all();

  const opsProductivity = opsEmps.map((exec) => {
    const firstName = exec.full_name.split(' ')[0].toLowerCase();
    const assigned = apps.filter(
      (a) =>
        a.date_submitted >= from &&
        a.date_submitted <= to &&
        (a.executed_by_employee_id === exec.id || (a.executed_by_label || '').toLowerCase().startsWith(firstName))
    );
    const completed = assigned.filter((a) => a.status === 'Done');
    const pendingAllTime = apps.filter(
      (a) =>
        (a.executed_by_employee_id === exec.id || (a.executed_by_label || '').toLowerCase().startsWith(firstName)) &&
        a.status === 'Pending'
    );
    const stuckAllTime = apps.filter(
      (a) =>
        (a.executed_by_employee_id === exec.id || (a.executed_by_label || '').toLowerCase().startsWith(firstName)) &&
        a.status === 'Stuck'
    );
    const halfDoneAllTime = apps.filter(
      (a) =>
        (a.executed_by_employee_id === exec.id || (a.executed_by_label || '').toLowerCase().startsWith(firstName)) &&
        a.status === 'Half Done'
    );

    const avgAgePending = pendingAllTime.length
      ? Number((pendingAllTime.reduce((s, a) => s + a.age_days, 0) / pendingAllTime.length).toFixed(1))
      : 0;
    const oldestPending = pendingAllTime.length ? Math.max(...pendingAllTime.map((a) => a.age_days)) : 0;

    return {
      employee_id: exec.id,
      exec_name: exec.full_name,
      applications_assigned: assigned.length,
      completed: completed.length,
      completion_pct: assigned.length > 0 ? Number(((completed.length / assigned.length) * 100).toFixed(1)) : 0,
      avg_age_pending: avgAgePending,
      oldest_pending_days: oldestPending,
      still_pending: pendingAllTime.length,
      half_done: halfDoneAllTime.length,
      stuck_count: stuckAllTime.length
    };
  });

  // Red Flags Panel (Prompt 4C)
  const pendingOver7Days = openApps.filter((a) => a.age_days >= 7);

  const cutoff30 = addDays(refDate, -30);
  const lastActivityByClient = new Map();
  for (const ac of activities) {
    const prev = lastActivityByClient.get(ac.client_id);
    if (!prev || ac.activity_date > prev) lastActivityByClient.set(ac.client_id, ac.activity_date);
  }

  const activeNoActivity30 = clients.filter((c) => {
    if ((c.master_status || 'Active') !== 'Active') return false;
    const lastAct = lastActivityByClient.get(c.id) || c.last_contacted_at;
    return !lastAct || lastAct < cutoff30;
  });

  const orphanHighValue = clients
    .map((c) => {
      const vol = apps
        .filter((a) => a.client_id === c.id && (a.action_type === 'Purchase' || a.action_type === 'SIP - Start'))
        .reduce((s, a) => s + Number(a.amount || 0), 0);
      return { ...c, total_business: vol };
    })
    .filter((c) => !c.assigned_employee_id && (!c.primary_rep_label || c.primary_rep_label === 'Direct') && c.total_business >= 100000);

  const familyNetMonth = new Map();
  for (const a of apps) {
    if (!a.family_tag || a.date_submitted < monthRange.from || a.date_submitted > monthRange.to) continue;
    const delta =
      a.action_type === 'Purchase' || a.action_type === 'SIP - Start'
        ? Number(a.amount || 0)
        : a.action_type === 'Redemption'
          ? -Number(a.amount || 0)
          : 0;
    familyNetMonth.set(a.family_tag, (familyNetMonth.get(a.family_tag) || 0) + delta);
  }
  const negativeFlowFamilies = Array.from(familyNetMonth.entries())
    .filter(([, net]) => net < 0)
    .map(([family_tag, net_flow]) => ({ family_tag, net_flow }));

  return {
    period,
    range: { from, to, refDate },
    firmOverview,
    salesProductivity,
    opsProductivity,
    redFlags: {
      pendingOver7Days: pendingOver7Days.slice(0, 15),
      activeNoActivity30: activeNoActivity30.slice(0, 15),
      orphanHighValue,
      negativeFlowFamilies
    }
  };
}

function getClient360Data(db, clientId, { includeFullPan = false, refDate = todayIST() } = {}) {
  const client = db
    .prepare(
      `SELECT c.*, e.full_name AS assigned_employee_name
       FROM clients c
       LEFT JOIN employees e ON e.id = c.assigned_employee_id
       WHERE c.id = ? AND c.is_deleted = 0`
    )
    .get(Number(clientId));

  if (!client) return null;

  const { pan_encrypted, pan_hash, ...restClient } = client;
  const formattedClient = {
    ...restClient,
    pan_number: includeFullPan && pan_encrypted ? decryptText(pan_encrypted) : client.pan_masked || null
  };

  const apps = db
    .prepare(
      `SELECT * FROM applications WHERE client_id = ? ORDER BY date_submitted DESC, id DESC`
    )
    .all(client.id)
    .map((a) => computeApplicationAgeAndPriority(a, refDate));

  const activities = db
    .prepare(
      `SELECT * FROM activities WHERE client_id = ? ORDER BY activity_date DESC, id DESC`
    )
    .all(client.id);

  let totalInvested = 0;
  let totalRedeemed = 0;
  let doneApps = 0;
  let pendingApps = 0;
  let stuckApps = 0;

  for (const a of apps) {
    if (a.action_type === 'Purchase' || a.action_type === 'SIP - Start') totalInvested += Number(a.amount || 0);
    if (a.action_type === 'Redemption') totalRedeemed += Number(a.amount || 0);
    if (a.status === 'Done') doneApps += 1;
    else if (a.status === 'Stuck') stuckApps += 1;
    else if (a.status !== 'Rejected') pendingApps += 1;
  }

  const lastActivityDate = activities.length ? activities[0].activity_date : (client.last_contacted_at || null);
  const lastAppDate = apps.length ? apps[0].date_submitted : null;
  const lastTouch = [lastActivityDate, lastAppDate].filter(Boolean).sort().pop() || null;
  const daysSinceLastTouch = lastTouch ? daysBetween(lastTouch, refDate) : null;

  // Family Overview (all clients sharing same family_tag)
  let familyMembers = [];
  if (client.family_tag && client.family_tag.trim()) {
    const members = db
      .prepare(
        `SELECT id, client_code, full_name, master_status, primary_rep_label, last_contacted_at
         FROM clients WHERE family_tag = ? AND is_deleted = 0 ORDER BY full_name ASC`
      )
      .all(client.family_tag.trim());

    familyMembers = members.map((m) => {
      const mApps = db.prepare('SELECT action_type, amount, date_submitted FROM applications WHERE client_id = ?').all(m.id);
      const mActs = db.prepare('SELECT activity_date FROM activities WHERE client_id = ? ORDER BY activity_date DESC LIMIT 1').all(m.id);
      const inv = mApps.filter((x) => x.action_type === 'Purchase' || x.action_type === 'SIP - Start').reduce((s, x) => s + Number(x.amount || 0), 0);
      const red = mApps.filter((x) => x.action_type === 'Redemption').reduce((s, x) => s + Number(x.amount || 0), 0);
      return {
        id: m.id,
        client_code: m.client_code,
        full_name: m.full_name,
        master_status: m.master_status,
        primary_rep: m.primary_rep_label,
        net_position: inv - red,
        last_touch: mActs[0]?.activity_date || m.last_contacted_at || null
      };
    });
  }

  // Risk Signals (Phase 5B — all 6 signals)
  const riskSignals = [];
  const cutoff30 = addDays(refDate, -30);
  const cutoff60 = addDays(refDate, -60);

  // 1. Redemption > 50k in last 30d with no new investment
  const recentRedemptions = apps
    .filter((a) => a.action_type === 'Redemption' && a.date_submitted >= cutoff30)
    .reduce((s, a) => s + Number(a.amount || 0), 0);
  const recentInvestments = apps
    .filter((a) => (a.action_type === 'Purchase' || a.action_type === 'SIP - Start') && a.date_submitted >= cutoff30)
    .reduce((s, a) => s + Number(a.amount || 0), 0);
  if (recentRedemptions > 50000 && recentInvestments === 0) {
    riskSignals.push({
      severity: 'CRITICAL',
      title: 'Net outflow — possible exit',
      explanation: `Redeemed ₹${recentRedemptions.toLocaleString('en-IN')} in the last 30 days with zero new investment.`,
      suggestedAction: 'Immediate retention call'
    });
  }

  // 2. SIP-STOP + Redemption of same fund within 7 days
  const sipStops = apps.filter((a) => a.action_type === 'SIP - Stop');
  const redemptions = apps.filter((a) => a.action_type === 'Redemption');
  let fullExitPair = false;
  for (const st of sipStops) {
    for (const rd of redemptions) {
      if (
        st.scheme_name &&
        rd.scheme_name &&
        st.scheme_name.toLowerCase() === rd.scheme_name.toLowerCase() &&
        Math.abs(daysBetween(st.date_submitted, rd.date_submitted)) <= 7
      ) {
        fullExitPair = true;
        break;
      }
    }
    if (fullExitPair) break;
  }
  if (fullExitPair) {
    riskSignals.push({
      severity: 'CRITICAL',
      title: 'Full fund exit pattern',
      explanation: 'SIP-Stop and Redemption submitted on the same scheme within 7 days.',
      suggestedAction: 'Retention call to understand goal/performance concern'
    });
  }

  // 3. Active with no activity in 60+ days
  if ((client.master_status || 'Active') === 'Active' && (!lastActivityDate || lastActivityDate < cutoff60)) {
    riskSignals.push({
      severity: 'HIGH',
      title: 'Relationship cooling',
      explanation: lastActivityDate
        ? `No sales activity recorded since ${lastActivityDate} (60+ days).`
        : 'Client is marked Active but has zero recorded sales touches.',
      suggestedAction: 'Schedule portfolio check-in call'
    });
  }

  // 4. Prospect > 30 days with no recent activity
  if (client.master_status === 'Prospect' && client.registration_date < cutoff30 && (!lastActivityDate || lastActivityDate < cutoff30)) {
    riskSignals.push({
      severity: 'MEDIUM',
      title: 'Pipeline rotting',
      explanation: 'Prospect added over 30 days ago with no recent activity in the last 30 days.',
      suggestedAction: 'Follow up or mark Not Interested'
    });
  }

  // 5. 3+ pending applications with age > 10 days
  const oldPendingCount = apps.filter((a) => a.status !== 'Done' && a.status !== 'Rejected' && a.age_days > 10).length;
  if (oldPendingCount >= 3) {
    riskSignals.push({
      severity: 'HIGH',
      title: 'Service breakdown risk',
      explanation: `${oldPendingCount} applications have remained pending for more than 10 days.`,
      suggestedAction: 'Clear execution backlog with Ops team'
    });
  }

  // 6. Orphan high-value client
  const netPos = totalInvested - totalRedeemed;
  const isOrphan = !client.assigned_employee_id && (!client.primary_rep_label || client.primary_rep_label === 'Direct');
  if (isOrphan && (totalInvested > 100000 || netPos > 100000)) {
    riskSignals.push({
      severity: 'HIGH',
      title: 'Orphan high-value client',
      explanation: `No Primary Rep assigned despite ₹${Math.max(totalInvested, netPos).toLocaleString('en-IN')} in client business.`,
      suggestedAction: 'Assign relationship owner immediately'
    });
  }

  return {
    client: formattedClient,
    summary: {
      totalApplications: apps.length,
      doneApps,
      pendingApps,
      stuckApps,
      totalInvested,
      totalRedeemed,
      netPosition: netPos,
      lastActivityDate,
      lastAppDate,
      daysSinceLastTouch
    },
    applicationsTimeline: apps,
    activitiesTimeline: activities,
    familyOverview: familyMembers,
    riskSignals
  };
}

module.exports = {
  computeApplicationAgeAndPriority,
  getPeriodRange,
  getClientMasterAudit,
  getProductivityDashboard,
  getClient360Data
};
