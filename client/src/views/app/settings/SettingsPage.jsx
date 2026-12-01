// Parámetros generales (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Cada parámetro se edita por separado;
// las claves y su rango los define el servidor (settings.constants.js). Sin permiso de edición, solo lectura.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { Button, CircularProgress, Grid, Stack, TextField, Typography } from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import { getSettingsAPI, saveSettingAPI } from 'api/requests/settingsApi';
import useCanDo from 'hooks/useCanDo';
import MainCard from 'ui-component/cards/MainCard';
import LastModifiedCell from 'ui-component/extended/LastModifiedCell';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const HELP = {
  EXPIRY_WARNING_MONTHS: 'Los lotes que vencen dentro de este plazo se muestran con aviso para venderlos pronto. Aplica a todos los productos.'
};

function SettingRow({ setting, canEdit, onSaved }) {
  const [value, setValue] = useState(setting.value);
  const [saving, setSaving] = useState(false);
  const changed = String(value).trim() !== setting.value;
  const range = setting.type === 'integer' ? `Entre ${setting.min} y ${setting.max}.` : '';

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await saveSettingAPI(setting.key, String(value).trim());
      showSuccess(data.message);
      onSaved();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo guardar el parámetro.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Grid container spacing={2} sx={{ alignItems: 'center', py: 1 }}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Typography variant="subtitle1">{setting.name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {HELP[setting.key] ?? ''}
        </Typography>
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
        <TextField
          fullWidth
          size="small"
          label="Valor"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={!canEdit || saving}
          helperText={range}
          slotProps={{ htmlInput: { inputMode: setting.type === 'integer' ? 'numeric' : 'text' } }}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 3 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          {canEdit && (
            <Button variant="contained" onClick={save} disabled={!changed || saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
          )}
          <LastModifiedCell name={setting.updatedByName} date={setting.updatedAt} />
        </Stack>
      </Grid>
    </Grid>
  );
}

SettingRow.propTypes = { setting: PropTypes.object.isRequired, canEdit: PropTypes.bool.isRequired, onSaved: PropTypes.func.isRequired };

export default function SettingsPage() {
  const canDo = useCanDo();
  const [settings, setSettings] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await getSettingsAPI();
      setSettings(data);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudieron cargar los parámetros.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <MainCard icon={SettingsIcon} title="Parámetros" description="Valores generales que cambian el comportamiento del sistema.">
      {loading ? (
        <Stack sx={{ alignItems: 'center', py: 4 }}>
          <CircularProgress />
        </Stack>
      ) : (
        settings.map((setting) => (
          <SettingRow key={`${setting.key}-${setting.value}`} setting={setting} canEdit={canDo('app.settings.edit')} onSaved={load} />
        ))
      )}
    </MainCard>
  );
}
