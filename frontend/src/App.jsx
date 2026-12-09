import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import CreateChannel from './pages/CreateChannel.jsx';
import Admin from './pages/Admin.jsx';
import ChatPage from './chat/ChatPage.jsx';

// Client-side guard for UX only; the backend enforces 401 and 403.
function Guard({ children, admin = false }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="loading-screen" role="status">
        <span>Loading session…</span>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/" element={<Guard><ChatPage /></Guard>} />
      <Route path="/password" element={<Guard><ChangePassword /></Guard>} />
      <Route path="/channels/new" element={<Guard><CreateChannel /></Guard>} />
      <Route path="/admin" element={<Guard admin><Admin /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
