// Parámetros generales (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Cada parámetro se edita por separado;
// las claves, su tipo, su rango y su sección los define el servidor (settings.constants.js). Sección
// "Empresa: cuenta de cobro": los datos que imprime la cuenta de cobro, más el logo, la firma y el QR
// (DESGLOSE_COBRO_ETAPA1). Sin permiso de edición, solo lectura.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { Button, CircularProgress, Divider, Grid, Stack, TextField, Typography } from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import SettingsIcon from '@mui/icons-material/Settings';
import { getSettingsAPI, saveSettingAPI } from 'api/requests/settingsApi';
import useCanDo from 'hooks/useCanDo';
import useDateDraft from 'hooks/useDateDraft';
import MainCard from 'ui-component/cards/MainCard';
import LastModifiedCell from 'ui-component/extended/LastModifiedCell';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { parseDateOnly, toDateOnly } from 'utils/dateValue';
import CompanyImages from './CompanyImages';

const HELP = {
  EXPIRY_WARNING_MONTHS:
    'Los lotes que vencen dentro de este plazo se muestran con aviso para venderlos pronto. Aplica a todos los productos.',
  PAYMENT_TERM_DAYS: 'Se imprime como "Plazo máximo de pago" y define la fecha de vencimiento de la cuenta.',
  CHARGE_ACCOUNT_FIRST_NUMBER:
    'La siguiente cuenta toma el mayor entre este número y la última emitida + 1. Súbelo si emitiste cuentas a mano; nunca reutiliza un número.',
  INVOICE_MAIL_CUTOFF_DATE: 'Solo entran las facturas electrónicas emitidas desde este día.',
  COMPANY_DESCRIPTION: 'Texto del encabezado, junto al logo.',
  CHARGE_ACCOUNT_LEGAL_TEXT: 'Garantías, devoluciones y aspectos legales, al final de la cuenta.'
};

const COMPANY = 'Empresa: cuenta de cobro';

/** Fecha escrita → lo que se guarda: "AAAA-MM-DD", '' si está vacía o 'invalid' si está a medias. */
const toStoredDate = (date) => (date === null ? '' : (toDateOnly(date) ?? 'invalid'));

function DateValue({ value, onChange, disabled }) {
  const [date, setDraft] = useDateDraft(value, toStoredDate, parseDateOnly);
  return (
    <DatePicker
      label="Valor"
      value={date}
      onChange={(next) => {
        setDraft(next);
        onChange(toStoredDate(next));
      }}
      disabled={disabled}
      slotProps={{ textField: { fullWidth: true, size: 'small', error: value === 'invalid' } }}
    />
  );
}

DateValue.propTypes = { value: PropTypes.string.isRequired, onChange: PropTypes.func.isRequired, disabled: PropTypes.bool.isRequired };

const GENERAL = 'General';

function SettingRow({ setting, canEdit, onSaved }) {
  const [value, setValue] = useState(setting.value);
  const [saving, setSaving] = useState(false);
  const changed = String(value).trim() !== setting.value;
  const isText = setting.type === 'text';
  let range = '';
  if (setting.type === 'integer') range = `Entre ${setting.min} y ${setting.max}.`;
  else if (isText) range = `${String(value).length} de ${setting.maxLength}${setting.required ? '' : ' · opcional'}`;
  const isDate = setting.type === 'date';
  const incomplete = isDate && (value === '' || value === 'invalid');
  const wide = isText && setting.multiline;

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
      <Grid size={{ xs: 12, md: wide ? 12 : 6 }}>
        <Typography variant="subtitle1">{setting.name}</Typography>
        <Typography variant="body2" color="text.secondary">
          {HELP[setting.key] ?? ''}
        </Typography>
      </Grid>
      <Grid size={{ xs: 12, sm: isText ? 12 : 6, md: wide ? 9 : 3 }}>
        {isDate ? (
          <DateValue value={value} onChange={setValue} disabled={!canEdit || saving} />
        ) : (
          <TextField
            fullWidth
            size="small"
            label="Valor"
            value={value}
            onChange={(e) => setValue(isText ? e.target.value.slice(0, setting.maxLength) : e.target.value)}
            disabled={!canEdit || saving}
            helperText={range}
            multiline={wide}
            minRows={wide ? 3 : undefined}
            slotProps={{ htmlInput: { inputMode: setting.type === 'integer' ? 'numeric' : 'text' } }}
          />
        )}
      </Grid>
      <Grid size={{ xs: 12, sm: isText ? 12 : 6, md: 3 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          {canEdit && (
            <Button variant="contained" onClick={save} disabled={!changed || incomplete || saving}>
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

  const canEdit = canDo('app.settings.edit');
  const groups = [...settings.reduce((map, s) => map.set(s.group ?? GENERAL, [...(map.get(s.group ?? GENERAL) ?? []), s]), new Map())];

  return (
    <MainCard
      icon={SettingsIcon}
      title="Parámetros"
      description="Valores generales que cambian el comportamiento del sistema."
      hideTitleOnMobile
    >
      {loading ? (
        <Stack sx={{ alignItems: 'center', py: 4 }}>
          <CircularProgress />
        </Stack>
      ) : (
        groups.map(([group, rows]) => (
          <Stack key={group} sx={{ mb: 3 }}>
            <Typography variant="h5" sx={{ mb: 0.5 }}>
              {group}
            </Typography>
            <Divider sx={{ mb: 1 }} />
            {rows.map((setting) => (
              <SettingRow key={`${setting.key}-${setting.value}`} setting={setting} canEdit={canEdit} onSaved={load} />
            ))}
            {group === COMPANY && (
              <>
                <Typography variant="subtitle1" sx={{ mt: 2 }}>
                  Imágenes de la cuenta de cobro
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  PNG o JPG de hasta 500 KB.
                </Typography>
                <CompanyImages canEdit={canEdit} />
              </>
            )}
          </Stack>
        ))
      )}
    </MainCard>
  );
}
