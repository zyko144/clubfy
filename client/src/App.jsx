import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { Spinner } from './components/ui.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Onboarding from './pages/Onboarding.jsx';
import ClubLayout from './components/ClubLayout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Teams from './pages/Teams.jsx';
import TeamDetail from './pages/TeamDetail.jsx';
import Members from './pages/Members.jsx';
import MemberDetail from './pages/MemberDetail.jsx';
import InvitePage from './pages/InvitePage.jsx';
import ComingSoon from './pages/ComingSoon.jsx';
import Planning from './pages/Planning.jsx';
import EventDetail from './pages/EventDetail.jsx';
import Payments from './pages/Payments.jsx';
import Verification from './pages/Verification.jsx';
import Documents from './pages/Documents.jsx';
import News from './pages/News.jsx';
import Notifications from './pages/Notifications.jsx';
import { PlatformQueue, PlatformClub } from './pages/PlatformAdmin.jsx';
import Welcome from './pages/Welcome.jsx';
import { JoinHome, JoinFlow } from './pages/JoinClub.jsx';
import JoinRequests from './pages/JoinRequests.jsx';
import { GlowBackground } from './components/flow.jsx';
import { ChatList, ChatRoom } from './pages/Chat.jsx';
import { LiquidFilters } from './components/LiquidNav.jsx';

function RequireAuth({ children }) {
  const { loading, user } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="center-screen"><Spinner /></div>;
  if (!user) return <Navigate to={loc.pathname === '/' ? '/' : `/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return children;
}

function Home() {
  const { loading, user, clubs } = useAuth();
  if (loading) return <div className="center-screen"><Spinner /></div>;
  if (!user) return <Welcome />;
  if (clubs.length) return <Navigate to={`/c/${(clubs.find((c) => c.role === 'admin') ?? clubs[0]).id}`} replace />;
  if (user.is_platform_admin) return <Navigate to="/admin" replace />;
  return <Navigate to={user.account_type === 'manager' ? '/onboarding' : '/join'} replace />;
}

export default function App() {
  return (
    <>
    <GlowBackground />
    <LiquidFilters />
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/" element={<Home />} />
      <Route path="/join" element={<RequireAuth><JoinHome /></RequireAuth>} />
      <Route path="/join/new" element={<RequireAuth><JoinFlow /></RequireAuth>} />
      <Route path="/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><PlatformQueue /></RequireAuth>} />
      <Route path="/admin/clubs/:id" element={<RequireAuth><PlatformClub /></RequireAuth>} />
      <Route path="/c/:clubId" element={<RequireAuth><ClubLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="teams" element={<Teams />} />
        <Route path="teams/:teamId" element={<TeamDetail />} />
        <Route path="members" element={<Members />} />
        <Route path="members/:memberId" element={<MemberDetail />} />
        <Route path="planning" element={<Planning />} />
        <Route path="planning/:eventId" element={<EventDetail />} />
        <Route path="payments" element={<Payments />} />
        <Route path="documents" element={<Documents />} />
        <Route path="news" element={<News />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="verification" element={<Verification />} />
        <Route path="requests" element={<JoinRequests />} />
        <Route path="chat" element={<ChatList />} />
        <Route path="chat/:roomId" element={<ChatRoom />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
