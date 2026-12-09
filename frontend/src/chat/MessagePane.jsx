import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TrashIcon } from '../components/Icons.jsx';

function formatStatus(m, conv) {
  if (m.state === 'sending') return 'Sending…';
  if (conv.type === 'dm') {
    if ((conv.peer_read_seq ?? 0) >= m.seq) return '✓✓ Read';
    if ((conv.peer_delivered_seq ?? 0) >= m.seq) return '✓✓ Delivered';
  }
  return '✓ Sent';
}

function formatTime(iso) {
  if (!iso) return '';
  const normalized = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`;
  return new Date(normalized).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function MessagePane({
  conv,
  messages,
  hasMore,
  me,
  isAdmin,
  typingNames,
  onDelete,
  onLoadOlder,
}) {
  const scrollerRef = useRef(null);
  const bottomRef = useRef(null);
  const prevConvIdRef = useRef(null);
  const scrollRestoreRef = useRef(null);
  const loadingOlderRef = useRef(false);
  const [confirmId, setConfirmId] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const triggerLoadOlder = async () => {
    if (!hasMore || loadingOlderRef.current) return;
    const el = scrollerRef.current;
    if (!el) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    scrollRestoreRef.current = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    };
    try {
      await onLoadOlder();
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || !conv) return;

    if (prevConvIdRef.current !== conv.id) {
      prevConvIdRef.current = conv.id;
      scrollRestoreRef.current = null;
      setConfirmId(null);
      bottomRef.current?.scrollIntoView({ block: 'end' });
      return;
    }

    if (scrollRestoreRef.current) {
      const { scrollHeight, scrollTop } = scrollRestoreRef.current;
      scrollRestoreRef.current = null;
      el.scrollTop = el.scrollHeight - scrollHeight + scrollTop;
      return;
    }

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const last = messages[messages.length - 1];
    if (distanceFromBottom < 140 || last?.sender_id === me) {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [conv, messages, me]);

  useEffect(() => {
    setConfirmId(null);
  }, [conv?.id]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || !hasMore || loadingOlderRef.current) return;
    if (el.scrollTop <= 24 && messages.length > 0) {
      triggerLoadOlder();
    }
  };

  if (!conv) {
    return (
      <div className="empty-pane">
        <p className="empty-title">No conversation selected</p>
        <p className="muted-note">
          Pick a channel or direct message from the list, or start a new one.
        </p>
      </div>
    );
  }

  let typingLabel = '';
  if (typingNames.length === 1) {
    typingLabel = `${typingNames[0]} is typing…`;
  } else if (typingNames.length > 1) {
    typingLabel = `${typingNames.join(', ')} are typing…`;
  }

  return (
    <>
      <div
        className="messages-scroll"
        ref={scrollerRef}
        onScroll={handleScroll}
      >
        <div className="messages-stream">
          {hasMore && (
            <div className="load-older-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loadingOlder}
                onClick={triggerLoadOlder}
              >
                {loadingOlder ? 'Loading older messages…' : 'Load older messages'}
              </button>
            </div>
          )}

          {messages.length === 0 && (
            <p className="empty-thread">No messages here yet. Send the first one below.</p>
          )}

          {messages.map((m) => {
            const own = m.sender_id === me;
            const isConfirming = confirmId === m.id;
            return (
              <article
                key={m.client_msg_id || m.id}
                className={`msg-row ${own ? 'is-own' : 'is-other'} ${m.deleted ? 'is-tombstone' : ''} ${m.state === 'sending' ? 'is-pending' : ''}`}
              >
                <div className="msg-bubble">
                  <div className="msg-meta">
                    <span className="msg-sender">{own ? 'You' : m.sender}</span>
                    <span className="msg-time mono">{formatTime(m.created_at)}</span>
                    {own && !m.deleted && (
                      <span className="msg-receipt">{formatStatus(m, conv)}</span>
                    )}
                  </div>

                  <div className="msg-body">
                    {m.deleted ? 'Message removed by a moderator' : m.body}
                  </div>

                  {isAdmin && m.id && !m.deleted && (
                    <div className="msg-admin-bar">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger btn-xs"
                            onClick={() => {
                              setConfirmId(null);
                              onDelete(m.id);
                            }}
                          >
                            Delete message
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => setConfirmId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs msg-delete-trigger"
                          onClick={() => setConfirmId(m.id)}
                          aria-label={`Delete message from ${m.sender}`}
                        >
                          <TrashIcon />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className={`typing-bar ${typingLabel ? 'is-visible' : ''}`} aria-live="polite">
        <span>{typingLabel}</span>
      </div>
    </>
  );
}
