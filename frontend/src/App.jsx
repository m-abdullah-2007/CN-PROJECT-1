import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import CreateChannel from './pages/CreateChannel.jsx';
import Admin from './pages/Admin.jsx';
import ChatPage from './chat/ChatPage.jsx';

// The role check here is only for convenience. The backend enforces permissions (401 / 403).
function Guard({ children, admin = false }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="center">Loading...</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login"        element={<Login />} />
      <Route path="/register"     element={<Register />} />
      <Route path="/"             element={<Guard><ChatPage /></Guard>} />
      <Route path="/password"     element={<Guard><ChangePassword /></Guard>} />
      <Route path="/channels/new" element={<Guard><CreateChannel /></Guard>} />
      <Route path="/admin"        element={<Guard admin><Admin /></Guard>} />
      <Route path="*"             element={<Navigate to="/" replace />} />
    </Routes>
  );
}
