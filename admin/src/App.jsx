import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider, useSession } from '@sentra/shared';
import Layout from './Layout.jsx';
import Challan from './pages/Challan.jsx';
import Challans from './pages/Challans.jsx';
import Disputes from './pages/Disputes.jsx';
import Live from './pages/Live.jsx';
import Login from './pages/Login.jsx';
import Model from './pages/Model.jsx';
import NotFound from './pages/NotFound.jsx';
import Overview from './pages/Overview.jsx';
import Papers from './pages/Papers.jsx';
import Review from './pages/Review.jsx';
import Vehicle from './pages/Vehicle.jsx';
import Vehicles from './pages/Vehicles.jsx';

/** Every page but the sign-in needs a session. The server checks the token again on each request. */
function OfficersOnly() {
  const { pathname, search } = useLocation();
  return useSession() ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname + search }} />;
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<OfficersOnly />}>
            <Route element={<Layout />}>
              <Route index element={<Overview />} />
              <Route path="live/:source?" element={<Live />} />
              <Route path="review/:id?" element={<Review />} />
              <Route path="challans" element={<Challans />} />
              <Route path="challans/:id" element={<Challan />} />
              <Route path="disputes/:id?" element={<Disputes />} />
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="vehicles/papers" element={<Papers />} />
              <Route path="vehicles/:plate" element={<Vehicle />} />
              <Route path="model" element={<Model />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}
