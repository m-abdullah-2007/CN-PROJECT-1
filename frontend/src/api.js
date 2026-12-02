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
    /* non-JSON error page (for example an Nginx 502) */
  }
  if (!res.ok || !json?.ok) {
    const err = new Error(json?.error?.message || res.statusText || 'Request failed');
    err.status = res.status; // 400, 401, 403, 404, 429, 500, 502 ...
    err.code = json?.error?.code;
    throw err;
  }
  return json.data;
}

export function explain(err) {
  if (err.status === 429) return 'Too many attempts. Please wait a minute and try again.';
  if (err.status === 401) return err.message || 'Please log in.';
  if (err.status === 403) return err.message || 'You are not permitted to do that.';
  if (err.status >= 500) return 'Server error. Please try again later.';
  return err.message || 'Something went wrong.';
}
