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
const ProductPage = Loadable(lazy(() => import('views/admin/products/ProductPage')));
const CategoryPage = Loadable(lazy(() => import('views/admin/categories/CategoryPage')));
const BrandPage = Loadable(lazy(() => import('views/admin/brands/BrandPage')));
const LaboratoryPage = Loadable(lazy(() => import('views/admin/laboratories/LaboratoryPage')));
const PresentationPage = Loadable(lazy(() => import('views/admin/presentations/PresentationPage')));
const PharmaceuticalFormPage = Loadable(lazy(() => import('views/admin/pharmaceuticalForms/PharmaceuticalFormPage')));
const AdministrationRoutePage = Loadable(lazy(() => import('views/admin/administrationRoutes/AdministrationRoutePage')));
const CustomerPage = Loadable(lazy(() => import('views/partners/customers/CustomerPage')));
const SupplierPage = Loadable(lazy(() => import('views/partners/suppliers/SupplierPage')));
const PurchasePage = Loadable(lazy(() => import('views/purchasing/purchases/PurchasePage')));
const SupplierPaymentPage = Loadable(lazy(() => import('views/purchasing/supplierPayments/SupplierPaymentPage')));
const SalePage = Loadable(lazy(() => import('views/sales/sales/SalePage')));
const ChargeAccountPage = Loadable(lazy(() => import('views/billing/documents/ChargeAccountPage')));
const StockPage = Loadable(lazy(() => import('views/inventory/stock/StockPage')));
const SettingsPage = Loadable(lazy(() => import('views/app/settings/SettingsPage')));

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
    { path: 'app/settings', element: guarded('app.settings.view', <SettingsPage />), handle: { title: 'Parámetros' } },
    { path: 'admin/products', element: guarded('admin.products.view', <ProductPage />), handle: { title: 'Productos' } },
    { path: 'partners/customers', element: guarded('partners.customers.view', <CustomerPage />), handle: { title: 'Clientes' } },
    { path: 'partners/suppliers', element: guarded('partners.suppliers.view', <SupplierPage />), handle: { title: 'Proveedores' } },
    { path: 'purchasing/purchases', element: guarded('purchasing.purchases.view', <PurchasePage />), handle: { title: 'Compras' } },
    {
      path: 'purchasing/supplierPayments',
      element: guarded('purchasing.supplierPayments.view', <SupplierPaymentPage />),
      handle: { title: 'Pagos a proveedores' }
    },
    { path: 'sales/sales', element: guarded('sales.sales.view', <SalePage />), handle: { title: 'Ventas' } },
    {
      path: 'billing/documents',
      element: guarded('billing.documents.view', <ChargeAccountPage />),
      handle: { title: 'Documentos de cobro' }
    },
    { path: 'inventory/stock', element: guarded('inventory.stock.view', <StockPage />), handle: { title: 'Existencias' } },
    { path: 'admin/categories', element: guarded('admin.categories.view', <CategoryPage />), handle: { title: 'Categorías' } },
    { path: 'admin/brands', element: guarded('admin.brands.view', <BrandPage />), handle: { title: 'Marcas' } },
    { path: 'admin/laboratories', element: guarded('admin.laboratories.view', <LaboratoryPage />), handle: { title: 'Laboratorios' } },
    {
      path: 'admin/presentations',
      element: guarded('admin.presentations.view', <PresentationPage />),
      handle: { title: 'Presentaciones' }
    },
    {
      path: 'admin/pharmaceuticalForms',
      element: guarded('admin.pharmaceuticalForms.view', <PharmaceuticalFormPage />),
      handle: { title: 'Formas farmacéuticas' }
    },
    {
      path: 'admin/administrationRoutes',
      element: guarded('admin.administrationRoutes.view', <AdministrationRoutePage />),
      handle: { title: 'Vías de administración' }
    },
    { path: '*', element: <NotFound />, handle: { title: 'Página no encontrada' } }
  ]
};

export default MainRoutes;
