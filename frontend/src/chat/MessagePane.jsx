import { useEffect, useRef } from 'react';

function ticks(m, conv) {
  if (m.state === 'sending') return 'sending...';
  if (conv.type === 'dm') {
    if ((conv.peer_read_seq ?? 0) >= m.seq) return '\u2713\u2713 read';
    if ((conv.peer_delivered_seq ?? 0) >= m.seq) return '\u2713\u2713 delivered';
  }
  return '\u2713 sent';
}

export default function MessagePane({ conv, messages, me, isAdmin, typingNames, onDelete, onLoadOlder }) {
  const bottom = useRef(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, conv?.id]);

  if (!conv) return <div className="empty">Select a channel or a direct message.</div>;

  return (
    <>
      <div className="messages">
        <button className="secondary" onClick={onLoadOlder}>Load older messages</button>
        {messages.map((m) => (
          <div
            key={m.client_msg_id || m.id}
            className={`msg ${m.deleted ? 'tomb' : ''} ${m.state === 'sending' ? 'pending' : ''}`}
          >
            <div className="meta">
              <b>{m.sender}</b>{' '}
              {m.created_at ? new Date(m.created_at).toLocaleTimeString() : ''}
              {m.sender_id === me && !m.deleted ? ` \u00b7 ${ticks(m, conv)}` : ''}
              {isAdmin && m.id && !m.deleted && (
                <button
                  className="danger"
                  style={{ marginLeft: 8, padding: '0 6px' }}
                  onClick={() => onDelete(m.id)}
                >
                  delete
                </button>
              )}
            </div>
            <div className="text">{m.deleted ? 'message removed by a moderator' : m.body}</div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <div className="typing">
        {typingNames.length ? `${typingNames.join(', ')} typing...` : ''}
      </div>
    </>
  );
}
