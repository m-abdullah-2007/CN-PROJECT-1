import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, explain } from '../api.js';

export default function Register() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/register', { method: 'POST', body: { username, password } });
      navigate('/login');
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Create account</h2>
      <div className="field">
        <label>Username (3 to 32: letters, digits, underscore)</label>
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
      </div>
      <div className="field">
        <label>Password (at least 8 characters)</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {error && <div className="error">{error}</div>}
      <button disabled={busy}>Register</button>
      <p className="sub">Already registered? <Link to="/login">Log in</Link></p>
    </form>
  );
}
