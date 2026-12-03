// Login con la tarjeta de Dandelion. Mismo mensaje para cualquier fallo (lo decide el servidor, DEC-003).
// Enlace a recuperar la contraseña (DEC-004); al volver de ahí, el correo llega precargado.
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Navigate, Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Link } from '@mui/material';
import LoginIcon from '@mui/icons-material/Login';
import useAuth from 'hooks/useAuth';
import GenericFormSection from 'ui-component/extended/GenericFormSection';
import { apiErrorMessage } from 'services/ToastService';
import AuthCard from './AuthCard';

const FIELDS = [
  { name: 'email', label: 'Correo', type: 'email', autoComplete: 'username', rules: { required: 'El correo es requerido.' } },
  {
    name: 'password',
    label: 'Contraseña',
    type: 'password',
    autoComplete: 'current-password',
    rules: { required: 'La contraseña es requerida.' }
  }
];

export default function Login() {
  const { login, isLoggedIn, initializing } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const methods = useForm({ defaultValues: { email: location.state?.email ?? '', password: '' } });
  const [error, setError] = useState(null);
  const from = location.state?.from?.pathname || '/dashboard';

  if (!initializing && isLoggedIn) return <Navigate to={from} replace />;

  const onSubmit = methods.handleSubmit(async ({ email, password }) => {
    setError(null);
    try {
      const ok = await login(email.trim(), password);
      if (ok) navigate(from, { replace: true });
      else setError('No se pudo iniciar la sesión. Intenta de nuevo.');
    } catch (err) {
      setError(apiErrorMessage(err, 'No se pudo iniciar la sesión.'));
    }
  });

  return (
    <AuthCard title="Iniciar sesión" subtitle="Ingresa con tu correo y contraseña.">
      <FormProvider {...methods}>
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ textAlign: 'left' }}>
          {location.state?.notice && !error && (
            <Alert severity="success" sx={{ mb: 2 }}>
              {location.state.notice}
            </Alert>
          )}
          {error && (
            <Alert severity="error" sx={{ mb: 2 }} role="alert">
              {error}
            </Alert>
          )}
          <GenericFormSection fields={FIELDS} disabled={methods.formState.isSubmitting} />
          <Button
            type="submit"
            variant="contained"
            size="large"
            fullWidth
            startIcon={<LoginIcon />}
            disabled={methods.formState.isSubmitting}
            sx={{ mt: 3 }}
          >
            {methods.formState.isSubmitting ? 'Ingresando…' : 'Ingresar'}
          </Button>
          <Box sx={{ textAlign: 'center', mt: 2 }}>
            <Link component={RouterLink} to="/forgot-password" state={{ email: methods.getValues('email') }} variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>
              ¿Olvidaste tu contraseña?
            </Link>
          </Box>
        </Box>
      </FormProvider>
    </AuthCard>
  );
}
