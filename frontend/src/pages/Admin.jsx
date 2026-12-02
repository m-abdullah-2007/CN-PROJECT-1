import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, explain } from '../api.js';

export default function Admin() {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setUsers(await api('/admin/users')); // a normal user would get 403 here
    } catch (e) {
      setError(explain(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const patch = async (id, body) => {
    setError('');
    try {
      await api(`/admin/users/${id}`, { method: 'PATCH', body });
      load();
    } catch (e) {
      setError(explain(e));
    }
  };

  return (
    <div className="card wide">
      <h2>Admin: users</h2>
      {error && <div className="error">{error}</div>}
      <table>
        <thead>
          <tr>
            <th>ID</th><th>User</th><th>Role</th><th>Status</th><th>Online</th><th></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.id}</td>
              <td>{u.username}</td>
              <td>{u.role}</td>
              <td>{u.is_banned ? 'banned' : 'active'}</td>
              <td>{u.online ? 'yes' : 'no'}</td>
              <td className="row">
                {u.is_banned
                  ? <button onClick={() => patch(u.id, { is_banned: false })}>Unban</button>
                  : <button className="danger" onClick={() => patch(u.id, { is_banned: true })}>Ban</button>}
                <button className="secondary"
                  onClick={() => patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}>
                  {u.role === 'admin' ? 'Demote' : 'Make admin'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sub"><Link to="/">Back to chat</Link></p>
    </div>
  );
}
