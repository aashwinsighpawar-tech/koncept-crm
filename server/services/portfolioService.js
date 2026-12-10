function computeXirr(cashflows) {
  if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
  const hasPositive = cashflows.some((c) => c.amount > 0);
  const hasNegative = cashflows.some((c) => c.amount < 0);
  if (!hasPositive || !hasNegative) return null;

  const sorted = [...cashflows].sort((a, b) => a.date.localeCompare(b.date));
  const t0 = new Date(sorted[0].date).getTime();
  const points = sorted.map((c) => ({
    years: (new Date(c.date).getTime() - t0) / (365 * 86400000),
    amount: Number(c.amount)
  }));

  let rate = 0.12;
  for (let i = 0; i < 60; i++) {
    let f = 0;
    let df = 0;
    for (const p of points) {
      const base = 1 + rate;
      if (base <= 0) return null;
      const factor = Math.pow(base, -p.years);
      f += p.amount * factor;
      df -= p.years * p.amount * Math.pow(base, -p.years - 1);
    }
    if (Math.abs(f) < 1e-6) {
      return Number((rate * 100).toFixed(2));
    }
    if (Math.abs(df) < 1e-10) break;
    const nextRate = rate - f / df;
    if (!Number.isFinite(nextRate) || nextRate <= -0.99 || nextRate > 10) break;
    rate = nextRate;
  }
  return null;
}

function getPortfolioOverview(db, { clientId = null, employeeId = null } = {}) {
  const filters = ['c.is_deleted = 0'];
  const params = [];
  if (clientId) {
    filters.push('f.client_id = ?');
    params.push(Number(clientId));
  }
  if (employeeId) {
    filters.push('c.assigned_employee_id = ?');
    params.push(Number(employeeId));
  }

  const folios = db
    .prepare(
      `SELECT f.*, m.scheme_name, m.amc_name, m.category, m.sub_category, m.latest_nav, m.nav_date,
              c.full_name AS client_name
       FROM folios f
       JOIN clients c ON c.id = f.client_id
       JOIN mutual_fund_schemes m ON m.id = f.scheme_id
       WHERE ${filters.join(' AND ')}
       ORDER BY f.current_value DESC NULLS LAST, f.invested_amount DESC NULLS LAST`
    )
    .all(...params);

  let totalInvested = 0;
  let totalCurrentValue = 0;
  let investedFoliosCount = 0;
  let valuedFoliosCount = 0;

  const allocationMap = {
    Equity: 0,
    Debt: 0,
    Hybrid: 0,
    Other: 0
  };

  for (const f of folios) {
    if (f.invested_amount !== null && f.invested_amount !== undefined) {
      totalInvested += Number(f.invested_amount);
      investedFoliosCount += 1;
    }
    if (f.current_value !== null && f.current_value !== undefined) {
      const val = Number(f.current_value);
      totalCurrentValue += val;
      valuedFoliosCount += 1;
      if (f.category === 'Equity' || f.category === 'Index/ETF') {
        allocationMap.Equity += val;
      } else if (f.category === 'Debt' || f.category === 'Liquid') {
        allocationMap.Debt += val;
      } else if (f.category === 'Hybrid') {
        allocationMap.Hybrid += val;
      } else {
        allocationMap.Other += val;
      }
    }
  }

  const hasSufficientValuation = folios.length > 0 && valuedFoliosCount === folios.length && investedFoliosCount === folios.length;

  const absoluteReturns = hasSufficientValuation ? Number((totalCurrentValue - totalInvested).toFixed(2)) : null;
  const absoluteReturnPct =
    hasSufficientValuation && totalInvested > 0
      ? Number((((totalCurrentValue - totalInvested) / totalInvested) * 100).toFixed(2))
      : null;

  // Build cashflows for XIRR only if verified transactions + current valuations exist
  const txFilters = ['c.is_deleted = 0'];
  const txParams = [];
  if (clientId) {
    txFilters.push('pt.client_id = ?');
    txParams.push(Number(clientId));
  }
  if (employeeId) {
    txFilters.push('c.assigned_employee_id = ?');
    txParams.push(Number(employeeId));
  }

  const transactions = db
    .prepare(
      `SELECT pt.* FROM portfolio_transactions pt
       JOIN clients c ON c.id = pt.client_id
       WHERE ${txFilters.join(' AND ')}
       ORDER BY pt.tx_date ASC`
    )
    .all(...txParams);

  let xirr = null;
  if (hasSufficientValuation && transactions.length > 0 && totalCurrentValue > 0) {
    const cashflows = transactions.map((t) => {
      const isInflowToClient = t.tx_type === 'Redemption' || t.tx_type === 'Dividend Payout' || t.tx_type === 'Switch Out';
      return {
        date: t.tx_date,
        amount: isInflowToClient ? Math.abs(t.amount) : -Math.abs(t.amount)
      };
    });
    const latestValDate = folios
      .map((f) => f.valuation_date)
      .filter(Boolean)
      .sort()
      .pop();
    if (latestValDate) {
      cashflows.push({ date: latestValDate, amount: totalCurrentValue });
      xirr = computeXirr(cashflows);
    }
  }

  // Monthly cumulative transaction growth series (only from real recorded transactions)
  const monthlyMap = new Map();
  let runningInvested = 0;
  for (const t of transactions) {
    const month = t.tx_date.slice(0, 7);
    const delta =
      t.tx_type === 'Redemption' || t.tx_type === 'Switch Out' ? -Number(t.amount) : Number(t.amount);
    runningInvested += delta;
    monthlyMap.set(month, Math.max(0, Number(runningInvested.toFixed(2))));
  }
  const growthSeries = Array.from(monthlyMap.entries()).map(([month, netInvested]) => ({
    month,
    netInvested
  }));

  const allocationPct =
    totalCurrentValue > 0
      ? {
          equity: Number(((allocationMap.Equity / totalCurrentValue) * 100).toFixed(1)),
          debt: Number(((allocationMap.Debt / totalCurrentValue) * 100).toFixed(1)),
          hybrid: Number(((allocationMap.Hybrid / totalCurrentValue) * 100).toFixed(1)),
          other: Number(((allocationMap.Other / totalCurrentValue) * 100).toFixed(1)),
          values: allocationMap
        }
      : null;

  return {
    dataAvailable: folios.length > 0,
    hasSufficientValuation,
    valuationNote: !folios.length
      ? 'No verified folio holdings recorded yet.'
      : !hasSufficientValuation
        ? 'Partial valuation/cost data: returns and XIRR are withheld until all folios have verified cost and valuation data.'
        : xirr === null
          ? 'Absolute returns verified. XIRR requires full cashflow transaction history and valuation date.'
          : 'Verified from recorded folio valuations and transaction cashflows.',
    totalInvestedAmount: investedFoliosCount > 0 ? Number(totalInvested.toFixed(2)) : null,
    currentPortfolioValue: valuedFoliosCount > 0 ? Number(totalCurrentValue.toFixed(2)) : null,
    absoluteReturns,
    absoluteReturnPct,
    xirr,
    allocation: allocationPct,
    folios,
    growthSeries,
    transactionCount: transactions.length
  };
}

module.exports = {
  computeXirr,
  getPortfolioOverview
};
