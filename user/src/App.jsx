import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider, useSession } from '@sentra/shared';
import Layout from './Layout.jsx';
import Challan from './pages/Challan.jsx';
import Challans from './pages/Challans.jsx';
import Dispute from './pages/Dispute.jsx';
import Disputes from './pages/Disputes.jsx';
import Login from './pages/Login.jsx';
import NotFound from './pages/NotFound.jsx';
import Pay from './pages/Pay.jsx';
import Profile from './pages/Profile.jsx';
import Vehicles from './pages/Vehicles.jsx';

/** Every page but the sign-in needs a session. The server checks on each request whose data is asked for. */
function SignedInOnly() {
  const session = useSession();
  const { pathname, search } = useLocation();
  if (!session || session.ask_face) return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  return <Outlet />;
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<SignedInOnly />}>
            <Route element={<Layout />}>
              <Route index element={<Challans />} />
              <Route path="challans/:id" element={<Challan />} />
              <Route path="challans/:id/pay" element={<Pay />} />
              <Route path="challans/:id/dispute" element={<Dispute />} />
              <Route path="disputes" element={<Disputes />} />
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="profile" element={<Profile />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}
