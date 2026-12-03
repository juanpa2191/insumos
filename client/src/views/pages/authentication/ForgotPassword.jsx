// Recuperar la contraseña con un código enviado al correo (DEC-004; DESGLOSE_CORREO_ETAPA_C, C4).
// Paso 1: el correo → el servidor responde igual exista o no la cuenta. Paso 2: el código de 6 dígitos y
// la contraseña nueva. Al terminar vuelve al login con el correo escrito (no inicia sesión).
import PropTypes from 'prop-types';
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Link, Stack } from '@mui/material';
import { forgotPasswordAPI, resetPasswordAPI } from 'api/requests/authApi';
import TextInput from 'ui-component/forms/TextInput';
import { NEW_PASSWORD_HELP, NEW_PASSWORD_RULES } from 'utils/passwordRules';
import { apiErrorMessage } from 'services/ToastService';
import AuthCard from './AuthCard';

const EMAIL_RULES = { required: 'El correo es requerido.' };
const CODE_RULES = {
  required: 'El código es requerido.',
  pattern: { value: /^\d{6}$/, message: 'El código tiene 6 dígitos.' }
};
// Área táctil de 44 px (DESIGN_SYSTEM).
const linkSx = { display: 'inline-flex', alignItems: 'center', minHeight: 44 };

function RequestCodeStep({ email, onSent, onHaveCode }) {
  const methods = useForm({ defaultValues: { email } });
  const [error, setError] = useState(null);
  const busy = methods.formState.isSubmitting;

  const onSubmit = methods.handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await forgotPasswordAPI(values.email.trim());
      onSent(values.email.trim(), data.message);
    } catch (err) {
      setError(apiErrorMessage(err, 'No se pudo enviar el código. Intenta de nuevo.'));
    }
  });

  return (
    <FormProvider {...methods}>
      <Box component="form" noValidate onSubmit={onSubmit} sx={{ textAlign: 'left' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}
        <TextInput name="email" label="Correo" type="email" autoComplete="username" rules={EMAIL_RULES} disabled={busy} fullWidth autoFocus />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={busy} sx={{ mt: 3 }}>
          {busy ? 'Enviando…' : 'Enviar código'}
        </Button>
        <Box sx={{ textAlign: 'center', mt: 2 }}>
          <Link component="button" type="button" variant="body2" onClick={() => onHaveCode(methods.getValues('email').trim())} sx={linkSx}>
            Ya tengo un código
          </Link>
        </Box>
      </Box>
    </FormProvider>
  );
}

RequestCodeStep.propTypes = { email: PropTypes.string.isRequired, onSent: PropTypes.func.isRequired, onHaveCode: PropTypes.func.isRequired };

function ResetStep({ email, notice, onDone, onRequestAgain }) {
  const methods = useForm({ defaultValues: { email, code: '', newPassword: '', confirmPassword: '' } });
  const [error, setError] = useState(null);
  const busy = methods.formState.isSubmitting;

  const onSubmit = methods.handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await resetPasswordAPI({ email: values.email.trim(), code: values.code.trim(), newPassword: values.newPassword });
      onDone(values.email.trim(), data.message);
    } catch (err) {
      setError(apiErrorMessage(err, 'No se pudo restablecer la contraseña. Intenta de nuevo.'));
    }
  });

  return (
    <FormProvider {...methods}>
      <Box component="form" noValidate onSubmit={onSubmit} sx={{ textAlign: 'left' }}>
        {notice && !error && (
          <Alert severity="info" sx={{ mb: 2 }}>
            {notice}
          </Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}
        <Stack spacing={2}>
          <TextInput name="email" label="Correo" type="email" autoComplete="username" rules={EMAIL_RULES} disabled={busy} fullWidth />
          <TextInput
            name="code"
            label="Código de 6 dígitos"
            rules={CODE_RULES}
            disabled={busy}
            fullWidth
            autoFocus
            autoComplete="one-time-code"
            helperText="Vence 15 minutos después de pedirlo."
            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6, pattern: '[0-9]*' } }}
          />
          <TextInput
            name="newPassword"
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            rules={NEW_PASSWORD_RULES}
            helperText={NEW_PASSWORD_HELP}
            disabled={busy}
            fullWidth
          />
          <TextInput
            name="confirmPassword"
            label="Repite la contraseña nueva"
            type="password"
            autoComplete="new-password"
            rules={{ required: 'Repite la contraseña nueva.', validate: (value) => value === methods.getValues('newPassword') || 'Las contraseñas no coinciden.' }}
            disabled={busy}
            fullWidth
          />
        </Stack>
        <Button type="submit" variant="contained" size="large" fullWidth disabled={busy} sx={{ mt: 3 }}>
          {busy ? 'Guardando…' : 'Cambiar contraseña'}
        </Button>
        <Box sx={{ textAlign: 'center', mt: 2 }}>
          <Link component="button" type="button" variant="body2" onClick={() => onRequestAgain(methods.getValues('email').trim())} sx={linkSx}>
            Pedir otro código
          </Link>
        </Box>
      </Box>
    </FormProvider>
  );
}

ResetStep.propTypes = {
  email: PropTypes.string.isRequired,
  notice: PropTypes.string,
  onDone: PropTypes.func.isRequired,
  onRequestAgain: PropTypes.func.isRequired
};

export default function ForgotPassword() {
  const location = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState(location.state?.email ?? '');
  const [notice, setNotice] = useState(null);

  const goTo = (nextStep, nextEmail, nextNotice = null) => {
    setEmail(nextEmail);
    setNotice(nextNotice);
    setStep(nextStep);
  };

  return (
    <AuthCard
      title="Recuperar contraseña"
      subtitle={step === 'request' ? 'Escribe tu correo y te enviamos un código para crear una contraseña nueva.' : 'Escribe el código que te llegó al correo y tu contraseña nueva.'}
    >
      {step === 'request' ? (
        <RequestCodeStep key="request" email={email} onSent={(sentTo, message) => goTo('reset', sentTo, message)} onHaveCode={(typed) => goTo('reset', typed)} />
      ) : (
        <ResetStep
          key="reset"
          email={email}
          notice={notice}
          onRequestAgain={(typed) => goTo('request', typed)}
          onDone={(doneEmail, message) => navigate('/login', { replace: true, state: { email: doneEmail, notice: message } })}
        />
      )}
      <Box sx={{ mt: 1 }}>
        <Link component={RouterLink} to="/login" state={{ email }} variant="body2" sx={linkSx}>
          Volver a iniciar sesión
        </Link>
      </Box>
    </AuthCard>
  );
}
