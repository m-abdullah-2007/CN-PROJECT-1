import { useHeartbeat } from '../hooks/useHeartbeat.js';

export default function SignalStrip() {
  const { state, hostname, latencyMs, statusCode } = useHeartbeat();

  let label = 'Checking connection';
  if (state === 'up') {
    label = `Connected to ${hostname} · ${latencyMs} ms`;
  } else if (state === 'degraded') {
    label = 'Server up, database unreachable';
  } else if (state === 'down') {
    label = statusCode
      ? `Can't reach the server (${statusCode})`
      : "Can't reach the server";
  }

  return (
    <div
      className={`signal-strip signal-${state}`}
      role="status"
      aria-live="polite"
    >
      <span className="signal-dot" aria-hidden="true" />
      <span className="signal-text">{label}</span>
    </div>
  );
}
