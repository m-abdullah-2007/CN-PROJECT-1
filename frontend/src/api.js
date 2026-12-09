// Relative URLs only. The HttpOnly cookie is sent automatically (same origin).
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });

  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON error page (for example an Nginx 502 HTML page) */
  }

  if (!res.ok || !json?.ok) {
    const errorObj = json?.error;
    const err = new Error(errorObj?.message || res.statusText || 'Request failed');
    err.status = res.status;
    err.code = errorObj?.code;
    err.fieldErrors = extractFieldErrors(errorObj?.details);

    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
    throw err;
  }

  return json.data;
}

function extractFieldErrors(details) {
  if (!Array.isArray(details)) return {};
  const map = {};
  for (const item of details) {
    if (!item || typeof item !== 'object') continue;
    const field =
      item.field ||
      (Array.isArray(item.loc) ? String(item.loc[item.loc.length - 1]) : null);
    const message = item.message || item.msg;
    if (field && message && !map[field]) {
      map[field] = String(message).replace(/^Value error,\s*/i, '');
    }
  }
  return map;
}

export function explain(err) {
  if (!err) return 'Request failed. Please try again.';
  if (err.status === 429) return 'Too many tries. Wait a minute, then try again.';
  if (err.status === 401) return err.message || 'Please log in to continue.';
  if (err.status === 403) {
    if (err.code === 'banned') return err.message || 'This account is banned.';
    return "You don't have permission for that.";
  }
  if (err.status === 404) return err.message || 'That item could not be found.';
  if (err.status >= 500) return 'The server hit an error. Wait a moment and try again.';
  return err.message || 'Request failed. Please check your input and try again.';
}
