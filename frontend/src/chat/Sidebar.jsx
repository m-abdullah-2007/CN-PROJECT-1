import { useState } from 'react';
import { Link } from 'react-router-dom';

export default function Sidebar({ state, user, onSelect, onNewDm, onLogout }) {
  const [dmName, setDmName] = useState('');

  const convs = state.order.map((id) => state.conversations[id]);
  const channels = convs.filter((c) => c.type === 'channel');
  const dms = convs.filter((c) => c.type === 'dm');
  const online = Object.entries(state.presence).filter(([, p]) => p.online);

  const Item = ({ c, prefix }) => {
    const unread = state.active === c.id ? 0 : Math.max(0, c.last_seq - c.last_read_seq);
    return (
      <div
        className={`conv ${state.active === c.id ? 'active' : ''}`}
        onClick={() => onSelect(c.id)}
      >
        <span>{prefix}{c.name}</span>
        {unread > 0 && <span className="badge">{unread}</span>}
      </div>
    );
  };

  return (
    <div className="sidebar">
      <div>
        <b>{user.username}</b> <span className="sub">({user.role})</span>
        <div className="sub">connection: {state.status}</div>
      </div>

      <div>
        <h4>Channels</h4>
        {channels.map((c) => <Item key={c.id} c={c} prefix="# " />)}
        <Link to="/channels/new" className="sub">+ create / join channels</Link>
      </div>

      <div>
        <h4>Direct messages</h4>
        {dms.map((c) => <Item key={c.id} c={c} prefix="@ " />)}
        <form
          className="row"
          onSubmit={(e) => { e.preventDefault(); onNewDm(dmName); setDmName(''); }}
        >
          <input
            placeholder="username"
            value={dmName}
            onChange={(e) => setDmName(e.target.value)}
          />
          <button>DM</button>
        </form>
      </div>

      <div>
        <h4>Online</h4>
        {online.length === 0 && <div className="sub">nobody else</div>}
        {online.map(([id, p]) => (
          <div key={id}><span className="dot" />{p.username}</div>
        ))}
      </div>

      <div style={{ marginTop: 'auto' }} className="sub">
        <Link to="/password">Change password</Link>
        {user.role === 'admin' && <> | <Link to="/admin">Admin</Link></>}
        {' | '}
        <a href="#logout" onClick={(e) => { e.preventDefault(); onLogout(); }}>Log out</a>
      </div>
    </div>
  );
}
