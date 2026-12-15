// Correos leídos del buzón de facturas (SPEC_FACTURAS_CORREO): qué pasó con cada uno, para responder "¿por qué
// no llegó la factura?", y la última revisión. A pantalla completa en el teléfono. Se monta al abrir.
import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Stack,
  TablePagination,
  Typography,
  useMediaQuery
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';
import { getMailStatusAPI, paginationInvoiceMailsAPI } from 'api/requests/receivedInvoicesApi';
import useServerList from 'hooks/useServerList';
import { fDateTime } from 'utils/formatDate';
import { apiErrorMessage, showError } from 'services/ToastService';

const RESULT_COLORS = { RECEIVED: 'success', UNREADABLE: 'error', OTHER_BUYER: 'warning', BEFORE_CUTOFF: 'info' };

function MailStatus({ status }) {
  if (!status) return null;
  if (!status.configured) {
    return <Alert severity="warning">El correo de facturas no está configurado: todavía no llega ninguna factura por correo.</Alert>;
  }
  if (status.lastError) {
    return (
      <Alert severity="error">
        {status.lastError} Última revisión con error: {fDateTime(status.lastErrorAt)}.
      </Alert>
    );
  }
  return (
    <Typography variant="body2" color="text.secondary">
      {status.lastSuccessAt
        ? `Última revisión: ${fDateTime(status.lastSuccessAt)}.`
        : 'Aún no se revisa el correo desde que arrancó el servidor.'}
    </Typography>
  );
}

MailStatus.propTypes = { status: PropTypes.object };

function MailItem({ mail }) {
  return (
    <Stack spacing={0.5} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Typography variant="subtitle2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {mail.subject || '(sin asunto)'}
        </Typography>
        <Chip size="small" color={RESULT_COLORS[mail.result] ?? 'default'} label={mail.resultName} sx={{ flexShrink: 0 }} />
      </Stack>
      {mail.detail && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {mail.detail}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {[mail.from, mail.receivedAt && fDateTime(mail.receivedAt)].filter(Boolean).join(' · ')}
      </Typography>
    </Stack>
  );
}

MailItem.propTypes = { mail: PropTypes.object.isRequired };

export default function InvoiceMailsDialog({ onClose, onCheck, checking, canCheck }) {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [status, setStatus] = useState(null);
  const list = useServerList(paginationInvoiceMailsAPI, { defaultSort: 'receivedAt', defaultOrder: -1 });
  const { reload } = list;

  // Al abrir y al terminar cada revisión.
  useEffect(() => {
    if (checking) return;
    getMailStatusAPI()
      .then(({ data }) => setStatus(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudo consultar el estado del correo.')));
  }, [checking]);

  const check = async () => {
    await onCheck();
    reload();
  };

  return (
    <Dialog open onClose={onClose} fullScreen={isMobile} fullWidth maxWidth="md">
      <DialogTitle sx={{ pr: 6 }}>
        Correos leídos
        <IconButton aria-label="Cerrar" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 1 }}
        >
          <Box sx={{ minWidth: 0 }}>
            <MailStatus status={status} />
          </Box>
          {canCheck && (
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={check}
              disabled={checking || !status?.configured}
              sx={{ flexShrink: 0 }}
            >
              {checking ? 'Revisando…' : 'Revisar ahora'}
            </Button>
          )}
        </Stack>
        {(list.loading || checking) && <LinearProgress />}
        {list.rows.map((mail) => (
          <MailItem key={mail.imaId} mail={mail} />
        ))}
        {!list.loading && list.total === 0 && (
          <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            Todavía no se ha leído ningún correo.
          </Typography>
        )}
        {list.total > list.rowsPerPage && (
          <TablePagination
            component="div"
            count={list.total}
            page={list.page}
            rowsPerPage={list.rowsPerPage}
            rowsPerPageOptions={[]}
            onPageChange={(_e, page) => list.setPage(page)}
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

InvoiceMailsDialog.propTypes = {
  onClose: PropTypes.func.isRequired,
  onCheck: PropTypes.func.isRequired,
  checking: PropTypes.bool.isRequired,
  canCheck: PropTypes.bool.isRequired
};
