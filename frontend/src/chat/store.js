export const initialState = {
  conversations: {}, // id -> conversation
  order: [],
  messages: {},      // conversation id -> messages sorted by seq
  hasMore: {},       // conversation id -> boolean
  presence: {},      // user id -> { username, online }
  typing: {},        // conversation id -> { user id -> { username, until } }
  status: 'connecting',
  active: null,
};

const rank = (m) => m.seq ?? Number.MAX_SAFE_INTEGER;
const sortMsgs = (list) =>
  list.slice().sort((a, b) => rank(a) - rank(b) || (a.local_ts ?? 0) - (b.local_ts ?? 0));

function upsert(list = [], msg) {
  let i = msg.client_msg_id
    ? list.findIndex((m) => m.client_msg_id === msg.client_msg_id)
    : -1;
  if (i === -1 && msg.seq != null) {
    i = list.findIndex((m) => m.seq === msg.seq);
  }
  const next = list.slice();
  if (i >= 0) {
    next[i] = { ...next[i], ...msg, state: 'sent' };
  } else {
    next.push({ ...msg, state: 'sent' });
  }
  return sortMsgs(next);
}

// Highest seq held per loaded conversation, sent to the server as `sync` after reconnect.
export function lastSeenMap(state) {
  const out = {};
  for (const [cid, list] of Object.entries(state.messages)) {
    const seqs = list.map((m) => m.seq).filter((s) => s != null);
    out[cid] = seqs.length ? Math.max(...seqs) : 0;
  }
  return out;
}

export function reducer(state, action) {
  switch (action.type) {
    case 'SET_CONVERSATIONS': {
      const conversations = {};
      const order = [];
      for (const c of action.list) {
        const old = state.conversations[c.id];
        conversations[c.id] = {
          ...c,
          last_seq: Math.max(c.last_seq, old?.last_seq ?? 0),
          last_read_seq: Math.max(c.last_read_seq ?? 0, old?.last_read_seq ?? 0),
        };
        order.push(c.id);
      }
      return { ...state, conversations, order };
    }
    case 'SET_HISTORY': {
      let list = state.messages[action.cid] || [];
      for (const m of action.list) {
        list = upsert(list, m);
      }
      return {
        ...state,
        messages: { ...state.messages, [action.cid]: list },
        hasMore: {
          ...state.hasMore,
          [action.cid]: action.list.length >= (action.limit || 50),
        },
      };
    }
    case 'ADD_PENDING': {
      const list = [
        ...(state.messages[action.cid] || []),
        { ...action.msg, state: 'sending', seq: null },
      ];
      return {
        ...state,
        messages: { ...state.messages, [action.cid]: sortMsgs(list) },
      };
    }
    case 'MESSAGE_NEW': {
      const { msg, me } = action;
      const cid = msg.conversation_id;
      const conv = state.conversations[cid];
      const conversations = conv
        ? {
            ...state.conversations,
            [cid]: {
              ...conv,
              last_seq: Math.max(conv.last_seq, msg.seq),
              last_read_seq:
                msg.sender_id === me
                  ? Math.max(conv.last_read_seq, msg.seq)
                  : conv.last_read_seq,
            },
          }
        : state.conversations;
      return {
        ...state,
        conversations,
        messages: { ...state.messages, [cid]: upsert(state.messages[cid], msg) },
      };
    }
    case 'ACK': {
      const list = (state.messages[action.conversation_id] || []).map((m) =>
        m.client_msg_id === action.client_msg_id
          ? { ...m, id: action.id, seq: action.seq, state: 'sent' }
          : m
      );
      return {
        ...state,
        messages: { ...state.messages, [action.conversation_id]: sortMsgs(list) },
      };
    }
    case 'DELETED': {
      const list = (state.messages[action.conversation_id] || []).map((m) =>
        m.id === action.message_id ? { ...m, deleted: true, body: null } : m
      );
      return {
        ...state,
        messages: { ...state.messages, [action.conversation_id]: list },
      };
    }
    case 'RECEIPT': {
      const conv = state.conversations[action.conversation_id];
      if (!conv || conv.type !== 'dm' || conv.peer?.id !== action.user_id) {
        return state;
      }
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [conv.id]: {
            ...conv,
            peer_delivered_seq: Math.max(
              conv.peer_delivered_seq ?? 0,
              action.delivered_seq ?? 0
            ),
            peer_read_seq: Math.max(conv.peer_read_seq ?? 0, action.read_seq ?? 0),
          },
        },
      };
    }
    case 'MARK_READ': {
      const conv = state.conversations[action.cid];
      if (!conv) return state;
      return {
        ...state,
        conversations: {
          ...state.conversations,
          [action.cid]: {
            ...conv,
            last_read_seq: Math.max(conv.last_read_seq, action.seq),
          },
        },
      };
    }
    case 'PRESENCE':
      return {
        ...state,
        presence: {
          ...state.presence,
          [action.user_id]: { username: action.username, online: action.online },
        },
      };
    case 'TYPING': {
      const forConv = { ...(state.typing[action.conversation_id] || {}) };
      forConv[action.user_id] = { username: action.username, until: Date.now() + 3000 };
      return {
        ...state,
        typing: { ...state.typing, [action.conversation_id]: forConv },
      };
    }
    case 'TICK': {
      const now = Date.now();
      const typing = {};
      for (const [cid, users] of Object.entries(state.typing)) {
        const kept = Object.fromEntries(
          Object.entries(users).filter(([, v]) => v.until > now)
        );
        if (Object.keys(kept).length) typing[cid] = kept;
      }
      return { ...state, typing };
    }
    case 'STATUS':
      return { ...state, status: action.status };
    case 'SET_ACTIVE':
      return { ...state, active: action.cid };
    default:
      return state;
  }
}
