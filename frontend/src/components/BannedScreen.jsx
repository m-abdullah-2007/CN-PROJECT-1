import SignalStrip from './SignalStrip.jsx';

export default function BannedScreen({ onLogout }) {
  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-head">
          <div className="wordmark">SecureChat</div>
          <p className="auth-subtitle">Account suspended</p>
        </div>
        <SignalStrip />
        <div className="auth-body">
          <div className="alert alert-danger" role="alert">
            <strong>Your account has been banned by a moderator.</strong>
            <p className="muted-note">
              Real-time messaging is disabled and the connection will not retry.
              Contact a campus administrator if you believe this is a mistake.
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-full" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
