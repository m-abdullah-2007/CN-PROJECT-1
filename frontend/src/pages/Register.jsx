import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { explain } from '../api.js';
import { useAuth } from '../auth.jsx';
import SignalStrip from '../components/SignalStrip.jsx';

export default function Register() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await register(username.trim(), password);
      navigate('/');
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
    <div className="auth-shell">
      <div className="auth-card">
        <header className="auth-head">
          <div className="wordmark">SecureChat</div>
          <p className="auth-subtitle">Campus real-time messaging</p>
        </header>
        <SignalStrip />
        <form className="auth-body" onSubmit={submit} noValidate>
          <h1 className="auth-title">Create account</h1>

          <div className="field">
            <label htmlFor="reg-username">Username</label>
            <input
              id="reg-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              required
              aria-invalid={Boolean(fieldErrors.username)}
            />
            <div className="field-hint">3–32 characters: letters, digits, or underscore</div>
            {fieldErrors.username && (
              <div className="field-error">{fieldErrors.username}</div>
            )}
          </div>

          <div className="field">
            <label htmlFor="reg-password">Password</label>
            <input
              id="reg-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
              aria-invalid={Boolean(fieldErrors.password)}
            />
            <div className="field-hint">At least 8 characters</div>
            {fieldErrors.password && (
              <div className="field-error">{fieldErrors.password}</div>
            )}
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              {error}
            </div>
          )}

          <button className="btn btn-primary btn-full" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>

          <p className="auth-footer">
            Already registered? <Link to="/login">Log in</Link>
          </p>
        </form>
      </div>
    </div>
  );
}
