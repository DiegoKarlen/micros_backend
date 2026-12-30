import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { ToastContainer } from 'react-toastify';
import { Loading, LoadError } from './components/Feedback';
import { Layout } from './components/Layout';
import { ChooseCompany } from './pages/ChooseCompany';
import { NoAccess, NotFound } from './pages/NoAccess';
import { AddressChanges } from './pages/company/AddressChanges';
import { ChangeLog } from './pages/company/ChangeLog';
import { CompanyData } from './pages/company/CompanyData';
import { Destinations } from './pages/company/Destinations';
import { Invitations } from './pages/company/Invitations';
import { LoadDetails } from './pages/company/LoadDetails';
import { PassengerDetail } from './pages/company/PassengerDetail';
import { Passengers } from './pages/company/Passengers';
import { RouteDetail } from './pages/company/RouteDetail';
import { RouteList } from './pages/company/RouteList';
import { RouteWizard } from './pages/company/RouteWizard';
import { Team } from './pages/company/Team';
import { TripHistory } from './pages/company/TripHistory';
import { Vehicles } from './pages/company/Vehicles';
import { Login } from './pages/public/Login';
import { ForgotPassword, ResetPassword } from './pages/public/Recovery';
import { useSession } from './session/session';
import { SessionProvider } from './session/SessionProvider';

/** Con sesión. Si no hay, va al ingreso y después vuelve a donde quería ir. */
function WithSession() {
  const { open, me, error, retry } = useSession();
  const { pathname } = useLocation();
  if (!open) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (me) return <Outlet />;
  return error ? <LoadError error={error} onRetry={retry} /> : <Loading />;
}

/** Con una empresa elegida (A-04) y siendo su administrador. La API vuelve a controlar todo (A-11). */
function CompanyAdmin() {
  const { me, company } = useSession();
  if (!company && me!.companies.length > 0) return <ChooseCompany />;
  return company?.roles.includes('ADMIN') ? <Layout /> : <NoAccess />;
}

export function App() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route element={<WithSession />}>
            <Route path="/choose-company" element={<ChooseCompany />} />
            <Route element={<CompanyAdmin />}>
              <Route index element={<Navigate to="/vehicles" replace />} />
              <Route path="/routes" element={<RouteList />} />
              <Route path="/routes/new" element={<RouteWizard />} />
              <Route path="/routes/:id" element={<RouteDetail />} />
              <Route path="/routes/:id/edit" element={<RouteWizard />} />
              <Route path="/passengers" element={<Passengers />} />
              <Route path="/passengers/:id" element={<PassengerDetail />} />
              <Route path="/passengers/:id/details" element={<LoadDetails />} />
              <Route path="/passengers/address-changes" element={<AddressChanges />} />
              <Route path="/vehicles" element={<Vehicles />} />
              <Route path="/destinations" element={<Destinations />} />
              <Route path="/team" element={<Team />} />
              <Route path="/invitations" element={<Invitations />} />
              <Route path="/trips" element={<TripHistory />} />
              <Route path="/company" element={<CompanyData />} />
              <Route path="/change-log" element={<ChangeLog />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        <ToastContainer position="bottom-center" autoClose={3500} hideProgressBar />
      </SessionProvider>
    </QueryClientProvider>
  );
}
