import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, explain } from '../api.js';
import { useAuth } from '../auth.jsx';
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
    dispatch({ type: 'SET_HISTORY', cid, list });
  }, []);

  // Socket lifecycle
  useEffect(() => {
    let alive = true;
    loadConversations().catch((e) => setBanner(explain(e)));

    const sock = new ChatSocket({
      getLastSeen: () => lastSeenMap(stateRef.current),
      onStatus: async (status) => {
        dispatch({ type: 'STATUS', status });
        if (status === 'banned') setBanner('Your account was banned by a moderator.');
        if (status === 'online') loadConversations().catch(() => {});
        if (status === 'auth') {
          // token expired or invalid: re-check the session, then reconnect or log in again
          const u = await refresh().catch(() => null);
          if (!alive) return;
          if (u) sock.connect(); else navigate('/login');
        }
      },
      onEvent: (ev) => {
        switch (ev.type) {
          case 'message.new':
            if (!stateRef.current.conversations[ev.conversation_id])
              loadConversations().catch(() => {});
            dispatch({ type: 'MESSAGE_NEW', msg: ev.message, me: user.id });
            break;
          case 'message.ack':  dispatch({ type: 'ACK', ...ev });     break;
          case 'message.deleted': dispatch({ type: 'DELETED', ...ev }); break;
          case 'receipt':      dispatch({ type: 'RECEIPT', ...ev });  break;
          case 'presence':     dispatch({ type: 'PRESENCE', ...ev }); break;
          case 'typing':       dispatch({ type: 'TYPING', ...ev });   break;
          case 'error':        setBanner(ev.message);                 break;
          default: break;
        }
      },
    });

    socketRef.current = sock;
    sock.connect();

    const onOnline = () => sock.reconnectNow();
    const onFocus  = () => setFocusTick((n) => n + 1);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    const tick = setInterval(() => dispatch({ type: 'TICK' }), 1000);

    return () => {
      alive = false;
      clearInterval(tick);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
      sock.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Send a read receipt when the open conversation has unread messages and the window is focused
  useEffect(() => {
    const cid  = state.active;
    const conv = cid && state.conversations[cid];
    if (!conv || !document.hasFocus()) return;
    if (conv.last_seq > conv.last_read_seq) {
      if (socketRef.current?.send({ type: 'read', conversation_id: cid, seq: conv.last_seq })) {
        dispatch({ type: 'MARK_READ', cid, seq: conv.last_seq });
      }
    }
  }, [state.active, state.conversations, focusTick]);

  const select = async (cid) => {
    dispatch({ type: 'SET_ACTIVE', cid });
    if (!stateRef.current.messages[cid]) {
      try { await loadHistory(cid); } catch (e) { setBanner(explain(e)); }
    }
  };

  const newDm = async (username) => {
    if (!username.trim()) return;
    try {
      const conv = await api('/dms', { method: 'POST', body: { username: username.trim() } });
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
      type: 'ADD_PENDING', cid,
      msg: {
        client_msg_id, conversation_id: cid, body,
        sender_id: user.id, sender: user.username,
        created_at: new Date().toISOString(), local_ts: Date.now(),
      },
    });
  };

  const del = async (messageId) => {
    try { await api(`/admin/messages/${messageId}`, { method: 'DELETE' }); }
    catch (e) { setBanner(explain(e)); }
  };

  const loadOlder = () => {
    const cid  = state.active;
    const list = state.messages[cid] || [];
    const first = list.find((m) => m.seq != null);
    if (first) loadHistory(cid, first.seq).catch((e) => setBanner(explain(e)));
  };

  const conv = state.active ? state.conversations[state.active] : null;
  const typing = conv ? Object.values(state.typing[conv.id] || {}).map((t) => t.username) : [];
  const statusClass = state.status === 'online' ? '' : state.status === 'banned' ? 'bad' : 'warn';

  return (
    <div className="app">
      <Sidebar
        state={state}
        user={user}
        onSelect={select}
        onNewDm={newDm}
        onLogout={async () => {
          socketRef.current?.close();
          await logout();
          navigate('/login');
        }}
      />
      <div className="main">
        {state.status !== 'online' && (
          <div className={`banner ${statusClass}`}>Connection: {state.status}</div>
        )}
        {banner && (
          <div className="banner bad" onClick={() => setBanner('')}>
            {banner} (click to dismiss)
          </div>
        )}
        <div className="header">
          {conv ? `${conv.type === 'dm' ? '@' : '#'}${conv.name}` : 'Secure Chat'}
        </div>
        <MessagePane
          conv={conv}
          messages={conv ? state.messages[conv.id] || [] : []}
          me={user.id}
          isAdmin={user.role === 'admin'}
          typingNames={typing}
          onDelete={del}
          onLoadOlder={loadOlder}
        />
        {conv && (
          <Composer
            disabled={state.status === 'banned'}
            onSend={send}
            onTyping={() => socketRef.current?.send({ type: 'typing', conversation_id: conv.id })}
          />
        )}
      </div>
    </div>
  );
}
