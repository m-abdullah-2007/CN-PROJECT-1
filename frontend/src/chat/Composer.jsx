import { useRef, useState } from 'react';

export default function Composer({ channelName, disabled, onSend, onTyping }) {
  const [text, setText] = useState('');
  const lastTypingRef = useRef(0);

  const handleChange = (e) => {
    setText(e.target.value);
    const now = Date.now();
    if (now - lastTypingRef.current > 2000) {
      lastTypingRef.current = now;
      onTyping();
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || disabled) return;
    onSend(body);
    setText('');
  };

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <input
        value={text}
        onChange={handleChange}
        maxLength={2000}
        placeholder={channelName ? `Message ${channelName}` : 'Write a message'}
        aria-label="Message body"
        disabled={disabled}
      />
      <button type="submit" className="btn btn-primary" disabled={disabled || !text.trim()}>
        Send message
      </button>
    </form>
  );
}
