import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, explain } from '../api.js';

export default function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setDone(false);
    try {
      await api('/auth/password', { method: 'PUT', body: { current_password: current, new_password: next } });
      setDone(true);
      setCurrent('');
      setNext('');
    } catch (err) {
      setError(explain(err));
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>Change password</h2>
      <div className="field">
        <label>Current password</label>
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </div>
      <div className="field">
        <label>New password (at least 8 characters)</label>
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required />
      </div>
      {error && <div className="error">{error}</div>}
      {done && <div className="info">Password changed.</div>}
      <button>Change password</button>
      <p className="sub"><Link to="/">Back to chat</Link></p>
    </form>
  );
}
