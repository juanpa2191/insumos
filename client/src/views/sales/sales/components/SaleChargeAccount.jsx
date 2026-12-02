// Cuenta de cobro de una venta despachada (SPEC_COBRO, etapa 1): si la tiene, su número y "Descargar PDF";
// si no, "Emitir cuenta de cobro" (con el permiso), que emite y descarga el PDF.
import PropTypes from 'prop-types';
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import useCanDo from 'hooks/useCanDo';
import useChargeAccount from 'views/billing/documents/useChargeAccount';

export default function SaleChargeAccount({ sale, disabled = false, onIssued }) {
  const canDo = useCanDo();
  const { busy, issue, downloadPdf } = useChargeAccount();
  const account = sale.chargeAccount;
  if (sale.state !== 'DISPATCHED') return null;
  if (!account && !canDo('billing.documents.issue')) return null;
  const fullOnPhone = { width: { xs: '100%', sm: 'auto' } };

  return (
    <Card variant="outlined">
      <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: 1, minWidth: 0 }}>
            <ReceiptLongIcon color="primary" />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2">{account ? `Cuenta de cobro ${account.numberText}` : 'Sin cuenta de cobro'}</Typography>
              <Typography variant="caption" color="text.secondary">
                {account ? 'Emitida. Para corregirla, anúlala en Cuentas de cobro.' : 'Emítela para enviarle al cliente el PDF.'}
              </Typography>
            </Box>
          </Stack>
          {account ? (
            <Button variant="outlined" startIcon={<PictureAsPdfIcon />} onClick={() => downloadPdf(account.bdoId, account.numberText)} disabled={busy} sx={fullOnPhone}>
              {busy ? 'Generando…' : 'Descargar PDF'}
            </Button>
          ) : (
            <Button
              variant="contained"
              startIcon={<ReceiptLongIcon />}
              onClick={async () => {
                if (await issue(sale)) onIssued();
              }}
              disabled={busy || disabled}
              sx={fullOnPhone}
            >
              {busy ? 'Emitiendo…' : 'Emitir cuenta de cobro'}
            </Button>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

SaleChargeAccount.propTypes = {
  sale: PropTypes.shape({
    salId: PropTypes.number,
    number: PropTypes.string,
    state: PropTypes.string,
    chargeAccount: PropTypes.shape({ bdoId: PropTypes.number, numberText: PropTypes.string })
  }).isRequired,
  disabled: PropTypes.bool,
  onIssued: PropTypes.func.isRequired
};
