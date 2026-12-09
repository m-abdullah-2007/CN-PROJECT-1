import { useCallback, useEffect, useState } from 'react';
import { api, explain } from '../api.js';
import { useAuth } from '../auth.jsx';
import { HashIcon, LockIcon } from '../components/Icons.jsx';
import PageShell from '../components/PageShell.jsx';

function AddMember({ channelId, onDone }) {
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [isErr, setIsErr] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setMsg('');
    setIsErr(false);
    try {
      const res = await api(`/channels/${channelId}/members`, {
        method: 'POST',
        body: { username: name.trim() },
      });
      setMsg(`Added ${res.added}`);
      setName('');
      onDone();
    } catch (err) {
      setIsErr(true);
      setMsg(explain(err));
    }
  };

  return (
    <form className="inline-form" onSubmit={add}>
      <input
        className="input-sm"
        placeholder="Username to add"
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Username to add"
      />
      <button type="submit" className="btn btn-secondary btn-sm">Add member</button>
      {msg && (
        <span className={isErr ? 'inline-error' : 'inline-ok'}>{msg}</span>
      )}
    </form>
  );
}

export default function CreateChannel() {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [channels, setChannels] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setChannels(await api('/channels'));
    } catch (e) {
      setError(explain(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await api('/channels', {
        method: 'POST',
        body: { name: name.trim(), description: description.trim(), visibility },
      });
      setName('');
      setDescription('');
      setVisibility('public');
      load();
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

  const join = async (id) => {
    setError('');
    try {
      await api(`/channels/${id}/join`, { method: 'POST' });
      load();
    } catch (e) {
      setError(explain(e));
    }
  };

  return (
    <PageShell title="Channels">
      <div className="stack-lg">
        <section className="panel panel-narrow">
          <h2 className="section-heading">Create a channel</h2>
          <form onSubmit={submit} noValidate>
            <div className="field">
              <label htmlFor="ch-name">Channel name</label>
              <input
                id="ch-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. campus-ops"
                required
                aria-invalid={Boolean(fieldErrors.name)}
              />
              <div className="field-hint">3–32 characters: letters, digits, spaces, - or _</div>
              {fieldErrors.name && (
                <div className="field-error">{fieldErrors.name}</div>
              )}
            </div>

            <div className="field">
              <label htmlFor="ch-desc">Description (optional)</label>
              <input
                id="ch-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
                aria-invalid={Boolean(fieldErrors.description)}
              />
              {fieldErrors.description && (
                <div className="field-error">{fieldErrors.description}</div>
              )}
            </div>

            <div className="field">
              <label htmlFor="ch-vis">Visibility</label>
              <select
                id="ch-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value)}
              >
                <option value="public">Public (anyone can join)</option>
                <option value="private">Private (invite only)</option>
              </select>
            </div>

            {error && <div className="alert alert-danger" role="alert">{error}</div>}

            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create channel'}
            </button>
          </form>
        </section>

        <section className="panel">
          <h2 className="section-heading">Available channels</h2>
          {channels.length === 0 ? (
            <p className="muted-note">No channels exist yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Description</th>
                    <th>Visibility</th>
                    <th>Members</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {channels.map((c) => (
                    <tr key={c.id}>
                      <td className="cell-strong">
                        <span className="inline-icon">
                          {c.visibility === 'private' ? <LockIcon /> : <HashIcon />}
                          <span>{c.name}</span>
                        </span>
                      </td>
                      <td>{c.description || <span className="muted-note">—</span>}</td>
                      <td>{c.visibility}</td>
                      <td className="mono">{c.member_count}</td>
                      <td>
                        <div className="action-stack">
                          {c.joined ? (
                            <span className="tag tag-ok">Joined</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => join(c.id)}
                            >
                              Join channel
                            </button>
                          )}
                          {c.created_by === user.id && c.visibility === 'private' && (
                            <AddMember channelId={c.id} onDone={load} />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </PageShell>
  );
}
