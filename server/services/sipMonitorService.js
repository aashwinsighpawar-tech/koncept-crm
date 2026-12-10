const { todayIST, addDays, daysBetween } = require('../utils/dates');
const { runNotificationSweep } = require('./notificationService');

function syncSipAndFollowupStatuses(db, refDate = todayIST()) {
  const windowEnd = addDays(refDate, 30);

  db.exec('BEGIN;');
  try {
    // 1. Scheduled SIP end dates past refDate -> Ended (units remain retained; never marked redeemed automatically)
    db.prepare(
      `UPDATE sips
       SET sip_status = 'Ended', updated_at = datetime('now')
       WHERE sip_status IN ('Active', 'Ending Soon') AND sip_end_date < ?`
    ).run(refDate);

    // 2. Active SIPs ending within 30 days (including today) -> Ending Soon
    db.prepare(
      `UPDATE sips
       SET sip_status = 'Ending Soon', updated_at = datetime('now')
       WHERE sip_status = 'Active' AND sip_end_date >= ? AND sip_end_date <= ?`
    ).run(refDate, windowEnd);

    // 3. Pending/Scheduled follow-ups before today -> Overdue
    db.prepare(
      `UPDATE follow_ups
       SET status = 'Overdue', updated_at = datetime('now')
       WHERE status IN ('Pending', 'Scheduled') AND follow_up_date < ?`
    ).run(refDate);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  runNotificationSweep(db, refDate);
}

function getSipMonitoringSummary(db, { employeeId = null, refDate = todayIST() } = {}) {
  const scopeSql = employeeId ? ' AND s.assigned_employee_id = ?' : '';
  const params = employeeId ? [employeeId] : [];

  const rows = db
    .prepare(
      `SELECT s.*, c.full_name AS client_name, e.full_name AS employee_name
       FROM sips s
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN employees e ON e.id = s.assigned_employee_id
       WHERE c.is_deleted = 0 ${scopeSql}`
    )
    .all(...params);

  let totalActiveSips = 0;
  let totalMonthlySipAmount = 0;
  let endingToday = 0;
  let endingWithin5Days = 0;
  let endingWithin10Days = 0;
  let endingWithin15Days = 0;
  let endingWithin30Days = 0;
  let expiredOrDiscontinued = 0;
  let failedOrBounced = 0;

  const upcomingEndings = [];

  for (const s of rows) {
    const isRunning = s.sip_status === 'Active' || s.sip_status === 'Ending Soon';
    if (isRunning) {
      totalActiveSips += 1;
      const monthlyEq =
        s.sip_frequency === 'Quarterly'
          ? s.sip_amount / 3
          : s.sip_frequency === 'Weekly'
            ? s.sip_amount * 4.33
            : s.sip_frequency === 'Fortnightly'
              ? s.sip_amount * 2
              : s.sip_frequency === 'Daily'
                ? s.sip_amount * 22
                : s.sip_amount;
      totalMonthlySipAmount += monthlyEq;

      const diff = daysBetween(refDate, s.sip_end_date);
      if (diff === 0) endingToday += 1;
      if (diff >= 0 && diff <= 5) endingWithin5Days += 1;
      if (diff >= 0 && diff <= 10) endingWithin10Days += 1;
      if (diff >= 0 && diff <= 15) endingWithin15Days += 1;
      if (diff >= 0 && diff <= 30) {
        endingWithin30Days += 1;
        upcomingEndings.push({ ...s, days_to_end: diff });
      }
    }

    if (s.sip_status === 'Ended' || s.sip_status === 'Stopped') {
      expiredOrDiscontinued += 1;
    }
    if (s.sip_status === 'Failed/Bounced') {
      failedOrBounced += 1;
    }
  }

  upcomingEndings.sort((a, b) => a.days_to_end - b.days_to_end);

  return {
    refDate,
    totalActiveSips,
    totalMonthlySipAmount: Math.round(totalMonthlySipAmount),
    endingToday,
    endingWithin5Days,
    endingWithin10Days,
    endingWithin15Days,
    endingWithin30Days,
    expiredOrDiscontinued,
    failedOrBounced,
    upcomingEndings
  };
}

module.exports = {
  syncSipAndFollowupStatuses,
  getSipMonitoringSummary
};
