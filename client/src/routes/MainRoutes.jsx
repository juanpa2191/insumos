// Rutas protegidas: hijas lazy bajo PrivateRoute y MainLayout. El path de cada página es el mismo
// pag_url de tbl_pages (CRUD_STANDARD, paso 7); el sidebar sale de la BD, no de aquí.
import { lazy } from 'react';
import { Navigate } from 'react-router-dom';
import MainLayout from 'layout/MainLayout';
import Loadable from 'ui-component/extended/Loadable';
import NotFound from 'views/pages/errors/NotFound';
import ErrorBoundary from './ErrorBoundary';
import PrivateRoute from './PrivateRoute';
import RequirePermission from './RequirePermission';

const DashboardPage = Loadable(lazy(() => import('views/dashboard/DashboardPage')));
const UserPage = Loadable(lazy(() => import('views/security/users/UserPage')));
const ProfilePage = Loadable(lazy(() => import('views/security/profiles/ProfilePage')));

const guarded = (permission, element) => <RequirePermission permission={permission}>{element}</RequirePermission>;

const MainRoutes = {
  path: '/',
  element: (
    <PrivateRoute>
      <MainLayout />
    </PrivateRoute>
  ),
  errorElement: <ErrorBoundary />,
  children: [
    { index: true, element: <Navigate to="/dashboard" replace /> },
    { path: 'dashboard', element: guarded('app.dashboard.view', <DashboardPage />), handle: { title: 'Inicio' } },
    { path: 'security/users', element: guarded('security.users.view', <UserPage />), handle: { title: 'Usuarios' } },
    { path: 'security/profiles', element: guarded('security.profiles.view', <ProfilePage />), handle: { title: 'Perfiles' } },
    { path: '*', element: <NotFound />, handle: { title: 'Página no encontrada' } }
  ]
};

export default MainRoutes;
