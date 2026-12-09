import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HashIcon, LockIcon, PlusIcon, SearchIcon } from '../components/Icons.jsx';
import SignalStrip from '../components/SignalStrip.jsx';

export default function Sidebar({ state, user, onSelect, onNewDm, onLogout }) {
  const [query, setQuery] = useState('');
  const [dmName, setDmName] = useState('');

  const q = query.trim().toLowerCase();
  const convs = state.order.map((id) => state.conversations[id]).filter(Boolean);
  const channels = convs.filter(
    (c) => c.type === 'channel' && (!q || (c.name || '').toLowerCase().includes(q))
  );
  const dms = convs.filter(
    (c) => c.type === 'dm' && (!q || (c.name || '').toLowerCase().includes(q))
  );
  const online = Object.entries(state.presence).filter(([, p]) => p.online);

  const renderItem = (c) => {
    const active = state.active === c.id;
    const unread = active ? 0 : Math.max(0, c.last_seq - c.last_read_seq);
    const peerOnline = c.type === 'dm' && c.peer && state.presence[c.peer.id]?.online;

    return (
      <button
        key={c.id}
        type="button"
        className={`conv-item ${active ? 'is-active' : ''}`}
        onClick={() => onSelect(c.id)}
      >
        <span className="conv-item-label">
          {c.type === 'channel' ? (
            c.visibility === 'private' ? <LockIcon /> : <HashIcon />
          ) : (
            <span className={`presence-dot ${peerOnline ? 'is-online' : ''}`} aria-hidden="true" />
          )}
          <span className="conv-item-name">{c.name}</span>
        </span>
        {unread > 0 && <span className="unread-badge">{unread}</span>}
      </button>
    );
  };

  return (
    <aside className="rail" aria-label="Conversations">
      <div className="rail-head">
        <div className="wordmark">SecureChat</div>
        <div className="user-pill">
          <span className="user-pill-name">{user.username}</span>
          {user.role === 'admin' && <span className="tag tag-signal">Admin</span>}
        </div>
      </div>

      <div className="mobile-strip-wrap">
        <SignalStrip />
      </div>

      <div className="rail-search">
        <span className="rail-search-icon"><SearchIcon /></span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search channels and DMs"
          aria-label="Search channels and direct messages"
        />
      </div>

      <div className="rail-scroll">
        <section className="rail-section">
          <div className="rail-section-head">
            <h2>Channels</h2>
            <Link to="/channels/new" className="rail-action-link">
              <PlusIcon />
              <span>Channels</span>
            </Link>
          </div>
          {channels.length === 0 ? (
            <p className="rail-empty">
              {q ? 'No matching channels.' : 'No channels joined yet.'}
            </p>
          ) : (
            <div className="conv-list">{channels.map(renderItem)}</div>
          )}
        </section>

        <section className="rail-section">
          <div className="rail-section-head">
            <h2>Direct messages</h2>
          </div>
          {dms.length === 0 ? (
            <p className="rail-empty">
              {q ? 'No matching direct messages.' : 'No direct messages yet.'}
            </p>
          ) : (
            <div className="conv-list">{dms.map(renderItem)}</div>
          )}
          <form
            className="dm-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!dmName.trim()) return;
              onNewDm(dmName);
              setDmName('');
            }}
          >
            <input
              className="input-sm"
              placeholder="Username for DM"
              value={dmName}
              onChange={(e) => setDmName(e.target.value)}
              aria-label="Username for direct message"
            />
            <button type="submit" className="btn btn-secondary btn-sm">
              Start DM
            </button>
          </form>
        </section>

        <section className="rail-section">
          <div className="rail-section-head">
            <h2>Online ({online.length})</h2>
          </div>
          {online.length === 0 ? (
            <p className="rail-empty">No other users online.</p>
          ) : (
            <ul className="online-list">
              {online.map(([id, p]) => (
                <li key={id}>
                  <span className="presence-dot is-online" aria-hidden="true" />
                  <span>{p.username}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <footer className="rail-footer">
        <Link to="/password">Change password</Link>
        {user.role === 'admin' && <Link to="/admin">Admin</Link>}
        <button type="button" className="link-button" onClick={onLogout}>
          Log out
        </button>
      </footer>
    </aside>
  );
}
