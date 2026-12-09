import { useState } from 'react';
import { api, explain } from '../api.js';
import PageShell from '../components/PageShell.jsx';

export default function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFieldErrors({});
    setDone(false);
    try {
      await api('/auth/password', {
        method: 'PUT',
        body: { current_password: current, new_password: next },
      });
      setDone(true);
      setCurrent('');
      setNext('');
    } catch (err) {
      setFieldErrors(err.fieldErrors || {});
      if (!err.fieldErrors || Object.keys(err.fieldErrors).length === 0) {
        setError(explain(err));
      } else {
        setError('Check the highlighted fields and try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title="Change password">
      <div className="panel panel-narrow">
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="pw-current">Current password</label>
            <input
              id="pw-current"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
              aria-invalid={Boolean(fieldErrors.current_password)}
            />
            {fieldErrors.current_password && (
              <div className="field-error">{fieldErrors.current_password}</div>
            )}
          </div>

          <div className="field">
            <label htmlFor="pw-next">New password</label>
            <input
              id="pw-next"
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              required
              aria-invalid={Boolean(fieldErrors.new_password)}
            />
            <div className="field-hint">At least 8 characters</div>
            {fieldErrors.new_password && (
              <div className="field-error">{fieldErrors.new_password}</div>
            )}
          </div>

          {error && <div className="alert alert-danger" role="alert">{error}</div>}
          {done && <div className="alert alert-ok" role="status">Password updated.</div>}

          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Updating…' : 'Change password'}
          </button>
        </form>
      </div>
    </PageShell>
  );
}
