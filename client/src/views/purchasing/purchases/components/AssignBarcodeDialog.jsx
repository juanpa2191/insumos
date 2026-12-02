// "Asignar a un producto" (SPEC_COMPRAS, "Lector"): un código que ningún producto tiene se asocia a uno
// sin salir de la compra. Requiere el permiso de editar productos; el servidor lo vuelve a exigir.
import PropTypes from 'prop-types';
import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { addProductBarcodeAPI } from 'api/requests/productsApi';
import { displayBarcode } from 'utils/barcode';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import ProductSearch from './ProductSearch';

export default function AssignBarcodeDialog({ scan, onClose, onAssigned }) {
  const [product, setProduct] = useState(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setProduct(null);
    onClose();
  };

  const assign = async () => {
    setSaving(true);
    try {
      const { data } = await addProductBarcodeAPI(product.value, scan.raw);
      showSuccess(data.message);
      setProduct(null);
      onAssigned(data.product, scan.raw);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo asignar el código.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(scan)} onClose={(_e, reason) => reason !== 'backdropClick' && !saving && close()} fullWidth maxWidth="xs">
      <DialogTitle>Código sin producto</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="info">
            Ningún producto tiene el código <strong>{displayBarcode(scan?.code)}</strong>. Elige a qué producto pertenece: queda guardado
            para las próximas lecturas.
          </Alert>
          {product ? (
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography sx={{ flex: 1, overflowWrap: 'anywhere' }}>{product.label}</Typography>
              <Button size="small" onClick={() => setProduct(null)} disabled={saving}>
                Cambiar
              </Button>
            </Stack>
          ) : (
            <ProductSearch onSelect={setProduct} label="Buscar el producto" filter={(p) => p.tracksStock} />
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button color="inherit" onClick={close} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={assign} disabled={!product || saving}>
          {saving ? 'Asignando…' : 'Asignar y agregar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

AssignBarcodeDialog.propTypes = {
  scan: PropTypes.shape({ raw: PropTypes.string, code: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onAssigned: PropTypes.func.isRequired
};
