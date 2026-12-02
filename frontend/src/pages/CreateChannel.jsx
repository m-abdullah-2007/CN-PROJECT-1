import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, explain } from '../api.js';
import { useAuth } from '../auth.jsx';

function AddMember({ channelId, onDone }) {
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');

  const add = async () => {
    try {
      await api(`/channels/${channelId}/members`, { method: 'POST', body: { username: name } });
      setMsg('Added.');
      setName('');
      onDone();
    } catch (e) {
      setMsg(explain(e));
    }
  };

  return (
    <div className="row">
      <input placeholder="add member username" value={name} onChange={(e) => setName(e.target.value)} />
      <button type="button" className="secondary" onClick={add}>Add</button>
      <span className="sub">{msg}</span>
    </div>
  );
}

export default function CreateChannel() {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [error, setError] = useState('');
  const [channels, setChannels] = useState([]);

  const load = useCallback(async () => {
    try {
      setChannels(await api('/channels'));
    } catch (e) {
      setError(explain(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api('/channels', { method: 'POST', body: { name, description, visibility } });
      setName('');
      setDescription('');
      load();
    } catch (err) {
      setError(explain(err));
    }
  };

  const join = async (id) => {
    try {
      await api(`/channels/${id}/join`, { method: 'POST' });
      load();
    } catch (e) {
      setError(explain(e));
    }
  };

  return (
    <div className="card wide">
      <h2>Channels</h2>
      <form onSubmit={submit}>
        <div className="field">
          <label>Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label>Description</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </div>
        <div className="field">
          <label>Visibility</label>
          <select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
            <option value="public">Public</option>
            <option value="private">Private (invite only)</option>
          </select>
        </div>
        {error && <div className="error">{error}</div>}
        <button>Create channel</button>
      </form>

      <h3>Existing channels</h3>
      <table>
        <thead>
          <tr>
            <th>Name</th><th>Description</th><th>Visibility</th><th>Members</th><th></th>
          </tr>
        </thead>
        <tbody>
          {channels.map((c) => (
            <tr key={c.id}>
              <td>#{c.name}</td>
              <td>{c.description}</td>
              <td>{c.visibility}</td>
              <td>{c.member_count}</td>
              <td>
                {c.joined
                  ? <span className="sub">joined</span>
                  : <button type="button" onClick={() => join(c.id)}>Join</button>}
                {c.created_by === user.id && c.visibility === 'private' &&
                  <AddMember channelId={c.id} onDone={load} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sub"><Link to="/">Back to chat</Link></p>
    </div>
  );
}
