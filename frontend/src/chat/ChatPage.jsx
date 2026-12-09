import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, explain } from '../api.js';
import { useAuth } from '../auth.jsx';
import BannedScreen from '../components/BannedScreen.jsx';
import { BackIcon, HashIcon, LockIcon } from '../components/Icons.jsx';
import SignalStrip from '../components/SignalStrip.jsx';
import Composer from './Composer.jsx';
import MessagePane from './MessagePane.jsx';
import Sidebar from './Sidebar.jsx';
import { ChatSocket } from './socket.js';
import { initialState, lastSeenMap, reducer } from './store.js';

export default function ChatPage() {
  const { user, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const socketRef = useRef(null);
  const [banner, setBanner] = useState('');
  const [focusTick, setFocusTick] = useState(0);

  const loadConversations = useCallback(async () => {
    const list = await api('/conversations');
    dispatch({ type: 'SET_CONVERSATIONS', list });
    return list;
  }, []);

  const loadHistory = useCallback(async (cid, before) => {
    const q = before ? `&before=${before}` : '';
    const list = await api(`/conversations/${cid}/messages?limit=50${q}`);
    dispatch({ type: 'SET_HISTORY', cid, list, limit: 50 });
  }, []);

  useEffect(() => {
    let alive = true;
    loadConversations().catch((e) => setBanner(explain(e)));

    const sock = new ChatSocket({
      getLastSeen: () => lastSeenMap(stateRef.current),
      onStatus: async (status) => {
        dispatch({ type: 'STATUS', status });
        if (status === 'online') {
          loadConversations().catch(() => { });
        }
        if (status === 'auth') {
          const u = await refresh().catch(() => null);
          if (!alive) return;
          if (u) sock.connect();
          else navigate('/login');
        }
      },
      onEvent: (ev) => {
        switch (ev.type) {
          case 'message.new':
            if (!stateRef.current.conversations[ev.conversation_id]) {
              loadConversations().catch(() => { });
            }
            dispatch({ type: 'MESSAGE_NEW', msg: ev.message, me: user.id });
            break;
          case 'message.ack':
            dispatch({ ...ev, type: 'ACK' });
            break;
          case 'message.deleted':
            dispatch({ ...ev, type: 'DELETED' });
            break;
          case 'receipt':
            dispatch({ ...ev, type: 'RECEIPT' });
            break;
          case 'presence':
            dispatch({ ...ev, type: 'PRESENCE' });
            break;
          case 'typing':
            dispatch({ ...ev, type: 'TYPING' });
            break;
          case 'error':
            setBanner(ev.message);
            break;
          default:
            break;
        }
      },
    });

    socketRef.current = sock;
    sock.connect();

    const onOnline = () => sock.reconnectNow();
    const onFocus = () => setFocusTick((n) => n + 1);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    const tick = window.setInterval(() => dispatch({ type: 'TICK' }), 1000);

    return () => {
      alive = false;
      window.clearInterval(tick);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
      sock.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const cid = state.active;
    const conv = cid && state.conversations[cid];
    if (!conv || document.visibilityState === 'hidden') return;
    if (conv.last_seq > conv.last_read_seq) {
      if (socketRef.current?.send({ type: 'read', conversation_id: cid, seq: conv.last_seq })) {
        dispatch({ type: 'MARK_READ', cid, seq: conv.last_seq });
      }
    }
  }, [state.active, state.conversations, focusTick]);

  const handleLogout = async () => {
    socketRef.current?.close();
    await logout();
    navigate('/login');
  };

  if (state.status === 'banned') {
    return <BannedScreen onLogout={handleLogout} />;
  }

  const select = async (cid) => {
    setBanner('');
    dispatch({ type: 'SET_ACTIVE', cid });
    if (cid && !stateRef.current.messages[cid]) {
      try {
        await loadHistory(cid);
      } catch (e) {
        setBanner(explain(e));
      }
    }
  };

  const newDm = async (username) => {
    if (!username.trim()) return;
    setBanner('');
    try {
      const conv = await api('/dms', {
        method: 'POST',
        body: { username: username.trim() },
      });
      await loadConversations();
      select(conv.id);
    } catch (e) {
      setBanner(explain(e));
    }
  };

  const send = (body) => {
    const cid = state.active;
    if (!cid) return;
    const client_msg_id = socketRef.current.sendMessage(cid, body);
    dispatch({
      type: 'ADD_PENDING',
      cid,
      msg: {
        client_msg_id,
        conversation_id: cid,
        body,
        sender_id: user.id,
        sender: user.username,
        created_at: new Date().toISOString(),
        local_ts: Date.now(),
      },
    });
  };

  const del = async (messageId) => {
    setBanner('');
    const cid = stateRef.current.active;
    try {
      await api(`/admin/messages/${messageId}`, { method: 'DELETE' });
      if (cid) {
        dispatch({ type: 'DELETED', conversation_id: cid, message_id: messageId });
      }
    } catch (e) {
      setBanner(explain(e));
    }
  };

  const loadOlder = async () => {
    const cid = state.active;
    const list = state.messages[cid] || [];
    const first = list.find((m) => m.seq != null);
    if (first) {
      try {
        await loadHistory(cid, first.seq);
      } catch (e) {
        setBanner(explain(e));
      }
    }
  };

  const conv = state.active ? state.conversations[state.active] : null;
  const typing = conv
    ? Object.values(state.typing[conv.id] || {}).map((t) => t.username)
    : [];
  const convLabel = conv ? `${conv.type === 'dm' ? '@' : '#'}${conv.name}` : '';

  return (
    <div className={`chat-shell ${conv ? 'has-active' : 'no-active'}`}>
      <Sidebar
        state={state}
        user={user}
        onSelect={select}
        onNewDm={newDm}
        onLogout={handleLogout}
      />

      <main className="chat-main">
        <header className="chat-header">
          <div className="chat-header-left">
            {conv && (
              <button
                type="button"
                className="btn btn-ghost btn-sm mobile-back"
                onClick={() => dispatch({ type: 'SET_ACTIVE', cid: null })}
              >
                <BackIcon />
                <span>Back</span>
              </button>
            )}
            <div className="chat-header-title">
              {conv ? (
                <>
                  {conv.type === 'channel' && (
                    <span className="chat-header-icon">
                      {conv.visibility === 'private' ? <LockIcon /> : <HashIcon />}
                    </span>
                  )}
                  <span>{conv.type === 'dm' ? `@${conv.name}` : conv.name}</span>
                </>
              ) : (
                <span>Dispatch</span>
              )}
            </div>
          </div>

          <div className="chat-header-actions">
            {conv?.description && (
              <span className="chat-header-desc">{conv.description}</span>
            )}
            {user.role === 'admin' && (
              <Link to="/admin" className="btn btn-secondary btn-sm header-admin-link">
                Admin
              </Link>
            )}
          </div>
        </header>

        <SignalStrip />

        {banner && (
          <div className="inline-banner" role="alert">
            <span>{banner}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setBanner('')}
            >
              Dismiss
            </button>
          </div>
        )}

        <MessagePane
          conv={conv}
          messages={conv ? state.messages[conv.id] || [] : []}
          hasMore={conv ? Boolean(state.hasMore[conv.id]) : false}
          me={user.id}
          isAdmin={user.role === 'admin'}
          typingNames={typing}
          onDelete={del}
          onLoadOlder={loadOlder}
        />

        {conv && (
          <Composer
            channelName={convLabel}
            disabled={state.status === 'banned'}
            onSend={send}
            onTyping={() =>
              socketRef.current?.send({ type: 'typing', conversation_id: conv.id })
            }
          />
        )}
      </main>
    </div>
  );
}
