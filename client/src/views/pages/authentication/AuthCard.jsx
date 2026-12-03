// Tarjeta de las pantallas públicas (login, recuperar contraseña), con el diseño de Dandelion.
import PropTypes from 'prop-types';
import { Box, Paper, Stack, Typography } from '@mui/material';
import { APP_NAME } from 'config';

export default function AuthCard({ title, subtitle, children }) {
  return (
    <Paper sx={{ width: '100%', maxWidth: 440, p: { xs: 3, sm: 5 }, textAlign: 'center', boxShadow: 12 }}>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', justifyContent: 'center', mb: 3 }}>
        <Box component="img" src="/images/logo.svg" alt="" sx={{ width: 34 }} />
        <Typography variant="h4" component="span" sx={{ fontWeight: 600 }}>
          {APP_NAME}
        </Typography>
      </Stack>
      <Typography variant="h1" sx={{ fontSize: '1.5rem', fontWeight: 700, color: 'primary.dark', mb: 0.5 }}>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        {subtitle}
      </Typography>
      {children}
    </Paper>
  );
}

AuthCard.propTypes = { title: PropTypes.string.isRequired, subtitle: PropTypes.node, children: PropTypes.node };
