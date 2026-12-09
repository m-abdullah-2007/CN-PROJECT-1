import { Link } from 'react-router-dom';
import { BackIcon } from './Icons.jsx';
import SignalStrip from './SignalStrip.jsx';

export default function PageShell({ title, backTo = '/', backLabel = 'Back to chat', actions, children }) {
  return (
    <div className="page-shell">
      <header className="page-header">
        <div className="page-header-left">
          {backTo && (
            <Link to={backTo} className="btn btn-ghost btn-sm">
              <BackIcon />
              <span>{backLabel}</span>
            </Link>
          )}
          <h1 className="page-title">{title}</h1>
        </div>
        {actions && <div className="page-header-actions">{actions}</div>}
      </header>
      <SignalStrip />
      <main className="page-content">{children}</main>
    </div>
  );
}
