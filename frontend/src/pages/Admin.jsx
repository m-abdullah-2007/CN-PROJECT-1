import { useCallback, useEffect, useState } from 'react';
import { api, explain } from '../api.js';
import { useAuth } from '../auth.jsx';
import PageShell from '../components/PageShell.jsx';

export default function Admin() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      setUsers(await api('/admin/users'));
    } catch (e) {
      setError(explain(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (id, body) => {
    setError('');
    setBusyId(id);
    try {
      await api(`/admin/users/${id}`, { method: 'PATCH', body });
      await load();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageShell title="Administration">
      <section className="panel">
        <div className="panel-head-row">
          <h2 className="section-heading">Users ({users.length})</h2>
        </div>

        {error && <div className="alert alert-danger" role="alert">{error}</div>}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>Online</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === me.id;
                const isBusy = busyId === u.id;
                return (
                  <tr key={u.id}>
                    <td className="mono">{u.id}</td>
                    <td className="cell-strong">
                      {u.username}
                      {isSelf && <span className="muted-note"> (you)</span>}
                    </td>
                    <td>
                      <span className={`tag ${u.role === 'admin' ? 'tag-signal' : ''}`}>
                        {u.role}
                      </span>
                    </td>
                    <td>
                      <span className={`tag ${u.is_banned ? 'tag-danger' : 'tag-ok'}`}>
                        {u.is_banned ? 'Banned' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <span className="inline-icon">
                        <span
                          className={`presence-dot ${u.online ? 'is-online' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{u.online ? 'Online' : 'Offline'}</span>
                      </span>
                    </td>
                    <td>
                      {isSelf ? (
                        <span className="muted-note">Current account</span>
                      ) : (
                        <div className="row-actions">
                          {u.is_banned ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={isBusy}
                              onClick={() => patch(u.id, { is_banned: false })}
                            >
                              Unban user
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={isBusy}
                              onClick={() => patch(u.id, { is_banned: true })}
                            >
                              Ban user
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() =>
                              patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })
                            }
                          >
                            {u.role === 'admin' ? 'Set as user' : 'Make admin'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </PageShell>
  );
}
