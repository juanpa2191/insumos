import { RouterProvider } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import ThemeCustomization from 'themes';
import { AuthProvider } from 'contexts/AuthContext';
import { ConfirmProvider } from 'contexts/ConfirmContext';
import useAuth from 'hooks/useAuth';
import router from 'routes';
import DateLocalization from 'ui-component/forms/DateLocalization';
import PwaUpdater from 'ui-component/extended/PwaUpdater';

function Toasts() {
  const { themeMode } = useAuth();
  return <ToastContainer position="top-right" autoClose={4000} newestOnTop theme={themeMode === 'dark' ? 'dark' : 'light'} />;
}

export default function App() {
  return (
    <ThemeCustomization>
      <DateLocalization>
        <AuthProvider>
          <ConfirmProvider>
            <RouterProvider router={router} />
            <Toasts />
            <PwaUpdater />
          </ConfirmProvider>
        </AuthProvider>
      </DateLocalization>
    </ThemeCustomization>
  );
}
