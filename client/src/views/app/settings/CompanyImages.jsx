// Logo, firma y QR de pago de la empresa para la cuenta de cobro (DESGLOSE_COBRO_ETAPA1, U1 y P3): PNG o
// JPG de hasta 500 KB, con vista previa. El servidor verifica el tipo real del archivo.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Card, CardContent, CircularProgress, Grid, Stack, Typography } from '@mui/material';
import ImageIcon from '@mui/icons-material/Image';
import { deleteCompanyImageAPI, getCompanyImageAPI, getCompanyImagesAPI, saveCompanyImageAPI } from 'api/requests/settingsApi';
import useConfirm from 'hooks/useConfirm';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const MAX_BYTES = 512000;
const TYPES = ['image/png', 'image/jpeg'];
const HELP = {
  LOGO: 'Arriba a la izquierda, en cada página.',
  SIGNATURE: 'Sobre el nombre de quien emite. Mejor con fondo blanco o transparente.',
  PAYMENT_QR: 'Abajo, en cada página: el QR de la cuenta bancaria para pagar.'
};

const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

function ImageCard({ image, canEdit, onChanged }) {
  const confirm = useConfirm();
  const input = useRef(null);
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!image.loaded) {
      setUrl(null);
      return undefined;
    }
    let objectUrl = null;
    let current = true;
    getCompanyImageAPI(image.key)
      .then(({ data }) => {
        if (!current) return;
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => current && setUrl(null));
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.key, image.loaded, image.updatedAt]);

  const upload = async (file) => {
    if (!file) return;
    if (!TYPES.includes(file.type)) {
      showError('La imagen debe ser PNG o JPG.');
      return;
    }
    if (file.size > MAX_BYTES) {
      showError('La imagen debe pesar máximo 500 KB.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await saveCompanyImageAPI(image.key, await readAsDataUrl(file));
      showSuccess(data.message);
      onChanged();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo guardar la imagen.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: `¿Quitar ${image.name.toLowerCase()}?`, message: 'La cuenta de cobro saldrá sin esta imagen.', confirmText: 'Quitar' });
    if (!ok) return;
    setBusy(true);
    try {
      showSuccess((await deleteCompanyImageAPI(image.key)).data.message);
      onChanged();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo quitar la imagen.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="subtitle1">{image.name}</Typography>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
          {HELP[image.key]}
        </Typography>
        <Box
          sx={{
            height: 120,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: '#FFFFFF',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            mb: 1.5
          }}
        >
          {url ? (
            <Box component="img" src={url} alt={image.name} sx={{ maxWidth: '100%', maxHeight: 112, objectFit: 'contain' }} />
          ) : (
            <Stack sx={{ alignItems: 'center', color: 'grey.500' }}>
              {busy ? <CircularProgress size={24} /> : <ImageIcon />}
              <Typography variant="caption">{image.loaded ? 'Cargando…' : 'Sin imagen'}</Typography>
            </Stack>
          )}
        </Box>
        {canEdit && (
          <Stack direction="row" spacing={1}>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg"
              hidden
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button variant="contained" size="small" onClick={() => input.current.click()} disabled={busy} sx={{ flex: 1 }}>
              {image.loaded ? 'Cambiar' : 'Subir'}
            </Button>
            {image.loaded && (
              <Button color="error" size="small" onClick={remove} disabled={busy}>
                Quitar
              </Button>
            )}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

ImageCard.propTypes = {
  image: PropTypes.shape({ key: PropTypes.string, name: PropTypes.string, loaded: PropTypes.bool, updatedAt: PropTypes.string }).isRequired,
  canEdit: PropTypes.bool.isRequired,
  onChanged: PropTypes.func.isRequired
};

export default function CompanyImages({ canEdit }) {
  const [images, setImages] = useState([]);

  const load = useCallback(async () => {
    try {
      setImages((await getCompanyImagesAPI()).data);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudieron cargar las imágenes.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Grid container spacing={2} sx={{ py: 1 }}>
      {images.map((image) => (
        <Grid key={image.key} size={{ xs: 12, sm: 4 }}>
          <ImageCard image={image} canEdit={canEdit} onChanged={load} />
        </Grid>
      ))}
    </Grid>
  );
}

CompanyImages.propTypes = { canEdit: PropTypes.bool.isRequired };
