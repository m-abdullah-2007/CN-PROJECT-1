import { useRef, useState } from 'react';

export default function Composer({ disabled, onSend, onTyping }) {
  const [text, setText] = useState('');
  const last = useRef(0);

  const change = (e) => {
    setText(e.target.value);
    const now = Date.now();
    if (now - last.current > 2000) { // typing indicator at most once every 2 seconds
      last.current = now;
      onTyping();
    }
  };

  const submit = (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    onSend(body);
    setText('');
  };

  return (
    <form className="composer" onSubmit={submit}>
      <input
        value={text}
        onChange={change}
        maxLength={2000}
        placeholder="Message..."
        disabled={disabled}
      />
      <button disabled={disabled}>Send</button>
    </form>
  );
}
