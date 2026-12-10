export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, isFormData = false } = options;
  const headers = {};
  if (!isFormData && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers,
    body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined
  });

  if (res.status === 204) return null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      err.details = data.details;
      throw err;
    }
    return data;
  }

  if (!res.ok) {
    throw new Error(`Request failed (${res.status})`);
  }
  return res;
}

export function formatINR(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return '₹' + Math.round(Number(value)).toLocaleString('en-IN');
}

export function formatDateIN(dateStr) {
  if (!dateStr) return '—';
  return dateStr.slice(0, 10);
}
