// Nota crédito o débito de una cuenta de cobro (docs/specs/DESGLOSE_COBRO_ETAPA2.md): se prepara en
// borrador y se emite. Crédito: "Solo valor" (conceptos con su valor) o "Con devolución" (líneas de la
// cuenta con la cantidad a devolver y si vuelve a existencias, U1). Débito: conceptos. El total lo
// calcula el servidor (DEC-024): se muestra al guardar, en la confirmación de emitir.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm, useFormContext, useWatch } from 'react-hook-form';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { getDocumentAPI, getNoteReasonsAPI, getReturnableLinesAPI, issueNoteAPI, saveNoteAPI } from 'api/requests/billingDocumentsApi';
import useCanDo from 'hooks/useCanDo';
import useConfirm from 'hooks/useConfirm';
import MoneyField from 'ui-component/forms/MoneyField';
import NumberField from 'ui-component/forms/NumberField';
import SwitchField from 'ui-component/forms/SwitchField';
import TextInput from 'ui-component/forms/TextInput';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const TYPE_NAMES = { CREDIT_NOTE: 'Nota crédito', DEBIT_NOTE: 'Nota débito' };
const EMPTY_CONCEPT = { concept: '', amount: '' };

const emptyValues = (type) => ({
  creditKind: type === 'CREDIT_NOTE' ? 'VALUE' : null,
  trrId: '',
  observation: '',
  concepts: [EMPTY_CONCEPT],
  returns: []
});

/** Una fila de devolución por cada línea de la cuenta, con lo que traiga el borrador. */
const returnRows = (returnable, saved = []) =>
  returnable.map((line) => {
    const previous = saved.find((l) => l.sllId === line.sllId);
    return {
      sllId: line.sllId,
      quantity: previous?.quantity ?? null,
      restock: previous ? previous.restock !== false : line.hasLot,
      serIds: previous?.serIds ?? []
    };
  });

function ReturnLine({ index, line }) {
  const { setValue } = useFormContext();
  const serIds = useWatch({ name: `returns.${index}.serIds` }) ?? [];
  const toggleSerial = (serId) => {
    const next = serIds.includes(serId) ? serIds.filter((id) => id !== serId) : [...serIds, serId];
    setValue(`returns.${index}.serIds`, next);
    setValue(`returns.${index}.quantity`, next.length || null);
  };
  const serials = line.serials;

  return (
    <Card variant="outlined">
      <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
          {line.itemCode} · {line.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="p">
          {[
            line.lotNumber && `Lote ${line.lotNumber}`,
            `despachado ${line.dispatched}`,
            line.returned > 0 && `ya devuelto ${line.returned}`,
            `${fMoneyText(line.unitPrice)} c/u`
          ]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
        {line.available === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Ya se devolvió todo lo despachado de esta línea.
          </Typography>
        ) : (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1.5, alignItems: { sm: 'center' } }}>
            {line.tracksSerial ? (
              <Box sx={{ flex: 1 }}>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>
                  Toca los seriales que devuelve ({serIds.length} de {line.available}):
                </Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                  {serials.map((s) => (
                    <Chip
                      key={s.serId}
                      label={s.serial}
                      color={serIds.includes(s.serId) ? 'primary' : 'default'}
                      variant={serIds.includes(s.serId) ? 'filled' : 'outlined'}
                      onClick={() => toggleSerial(s.serId)}
                    />
                  ))}
                </Stack>
              </Box>
            ) : (
              <Box sx={{ width: { xs: '100%', sm: 170 } }}>
                <NumberField
                  name={`returns.${index}.quantity`}
                  label="Cantidad a devolver"
                  min={0}
                  max={line.available}
                  helperText={`Hasta ${line.available}`}
                />
              </Box>
            )}
            {line.hasLot && (
              <SwitchField name={`returns.${index}.restock`} label="Vuelve a existencias" helperText="Apágalo si llegó dañado o vencido." />
            )}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

ReturnLine.propTypes = { index: PropTypes.number.isRequired, line: PropTypes.object.isRequired };

/**
 * target: { type: 'CREDIT_NOTE' | 'DEBIT_NOTE', account: { bdoId, numberText }, noteId?: number } | null.
 * onSaved(result): result = { bdoId, numberText, issued }.
 */
export default function NoteDialog({ target, onClose, onSaved }) {
  const canDo = useCanDo();
  const confirm = useConfirm();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reasons, setReasons] = useState([]);
  const [returnable, setReturnable] = useState([]);
  const [account, setAccount] = useState(null);
  const [noteId, setNoteId] = useState(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const createKey = useRef(null);
  const issueKey = useRef(null);
  const methods = useForm({ defaultValues: emptyValues('CREDIT_NOTE') });
  const { control, handleSubmit, reset, setValue } = methods;
  const concepts = useFieldArray({ control, name: 'concepts' });
  const creditKind = useWatch({ control, name: 'creditKind' });
  const trrId = useWatch({ control, name: 'trrId' });
  const type = target?.type;
  const isReturn = type === 'CREDIT_NOTE' && creditKind === 'RETURN';
  const reason = reasons.find((r) => r.trrId === trrId);

  useEffect(() => {
    if (!target) return;
    createKey.current = newIdempotencyKey();
    issueKey.current = newIdempotencyKey();
    setNoteId(target.noteId ?? null);
    setLoading(true);
    reset(emptyValues(target.type));
    const requests = [
      getNoteReasonsAPI(target.type),
      getDocumentAPI(target.account.bdoId),
      target.type === 'CREDIT_NOTE' ? getReturnableLinesAPI(target.account.bdoId) : Promise.resolve({ data: { lines: [] } }),
      target.noteId ? getDocumentAPI(target.noteId) : Promise.resolve({ data: null })
    ];
    Promise.all(requests)
      .then(([reasonsRes, accountRes, returnableRes, noteRes]) => {
        const lines = returnableRes.data.lines;
        const note = noteRes.data;
        setReasons(reasonsRes.data);
        setAccount(accountRes.data);
        setReturnable(lines);
        if (note) {
          const isConcept = note.creditKind !== 'RETURN';
          reset({
            creditKind: note.creditKind,
            trrId: note.trrId ?? '',
            observation: note.observation ?? '',
            concepts: isConcept ? note.lines.map((l) => ({ concept: l.concept ?? '', amount: l.unitPrice })) : [EMPTY_CONCEPT],
            returns: returnRows(lines, isConcept ? [] : note.lines)
          });
        } else {
          setValue('returns', returnRows(lines));
        }
      })
      .catch((err) => {
        showError(apiErrorMessage(err, 'No se pudo preparar la nota.'));
        closeRef.current();
      })
      .finally(() => setLoading(false));
  }, [target, reset, setValue]);

  const payload = (values) => ({
    bdoId: noteId || undefined,
    parentId: target.account.bdoId,
    type,
    creditKind: type === 'CREDIT_NOTE' ? values.creditKind : null,
    trrId: values.trrId,
    observation: values.observation.trim() || null,
    lines: isReturn
      ? values.returns
          .filter((l) => l.quantity > 0)
          .map((l) => ({ sllId: l.sllId, quantity: l.quantity, restock: Boolean(l.restock), serIds: l.serIds }))
      : values.concepts.map((c) => ({ concept: c.concept.trim(), amount: c.amount }))
  });

  const save = (issue) =>
    handleSubmit(async (values) => {
      const body = payload(values);
      if (!body.lines.length) {
        showError(isReturn ? 'Escribe la cantidad que se devuelve en al menos una línea.' : 'Agrega al menos un concepto.');
        return;
      }
      setSaving(true);
      let saved = null;
      try {
        saved = (await saveNoteAPI(body, createKey.current)).data;
        setNoteId(saved.bdoId);
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo guardar la nota.'));
        setSaving(false);
        return;
      }
      if (!issue) {
        showSuccess(saved.message);
        setSaving(false);
        onSaved({ bdoId: saved.bdoId, numberText: saved.numberText, issued: false });
        return;
      }
      setSaving(false);
      const restockText = isReturn ? ' Lo que vuelve a existencias entra al inventario.' : '';
      const ok = await confirm({
        title: `¿Emitir la ${TYPE_NAMES[type].toLowerCase()} por ${fMoneyText(saved.total)}?`,
        message: `Corrige la cuenta ${target.account.numberText} y toma el siguiente número.${restockText} Después solo se puede anular.`,
        confirmText: 'Emitir'
      });
      if (!ok) {
        showSuccess(saved.message);
        onSaved({ bdoId: saved.bdoId, numberText: saved.numberText, issued: false });
        return;
      }
      setSaving(true);
      try {
        const issued = (await issueNoteAPI(saved.bdoId, issueKey.current)).data;
        showSuccess(`${issued.message} ${issued.numberText}.`);
        onSaved({ bdoId: issued.bdoId, numberText: issued.numberText, issued: true });
      } catch (err) {
        showError(apiErrorMessage(err, 'La nota quedó en borrador: no se pudo emitir.'));
        onSaved({ bdoId: saved.bdoId, numberText: saved.numberText, issued: false });
      } finally {
        setSaving(false);
      }
    })();

  const draftMark = noteId ? ' (borrador)' : '';
  const title = target ? `${TYPE_NAMES[type]}${draftMark} · ${target.account.numberText}` : '';
  const canIssue = canDo('billing.documents.issue');

  return (
    <Dialog
      open={Boolean(target)}
      onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()}
      fullScreen={isMobile}
      fullWidth
      maxWidth="md"
    >
      <DialogTitle sx={{ pr: 6 }}>
        {title}
        <IconButton aria-label="Cerrar" onClick={onClose} disabled={saving} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
        {loading || !target ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress aria-label="Cargando" />
          </Box>
        ) : (
          <FormProvider {...methods}>
            <Stack spacing={2}>
              {account && (
                <Alert severity="info">
                  {account.customerName}. Cuenta {account.numberText} por {fMoneyText(account.total)}
                  {account.netTotal !== account.total && `; con las notas emitidas, ${fMoneyText(account.netTotal)}`}.
                  {type === 'CREDIT_NOTE' && ` La nota crédito no puede superar ${fMoneyText(account.netTotal)}.`}
                </Alert>
              )}
              {type === 'CREDIT_NOTE' && (
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  color="primary"
                  value={creditKind}
                  onChange={(_e, value) => value && setValue('creditKind', value)}
                  aria-label="Clase de nota crédito"
                >
                  <ToggleButton value="VALUE">Solo valor</ToggleButton>
                  <ToggleButton value="RETURN">Con devolución</ToggleButton>
                </ToggleButtonGroup>
              )}
              <Controller
                name="trrId"
                control={control}
                rules={{ required: 'Elige el motivo.' }}
                render={({ field, fieldState }) => (
                  <TextField
                    select
                    fullWidth
                    required
                    label="Motivo"
                    {...field}
                    error={Boolean(fieldState.error)}
                    helperText={fieldState.error?.message}
                  >
                    {reasons.map((r) => (
                      <MenuItem key={r.trrId} value={r.trrId}>
                        {r.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              <TextInput
                name="observation"
                label={reason?.requiresObservation ? 'Explicación' : 'Observación (opcional)'}
                type="textarea"
                minRows={2}
                maxLength={500}
                rules={reason?.requiresObservation ? { validate: (v) => Boolean(v?.trim()) || 'Explica el motivo.' } : undefined}
              />

              {isReturn ? (
                <Stack spacing={1}>
                  <Typography variant="subtitle1">Qué se devuelve</Typography>
                  {returnable.map((line, index) => (
                    <ReturnLine key={line.sllId} index={index} line={line} />
                  ))}
                </Stack>
              ) : (
                <Stack spacing={1.5}>
                  <Typography variant="subtitle1">Conceptos</Typography>
                  {concepts.fields.map((field, index) => (
                    <Stack key={field.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
                      <Box sx={{ flex: 1 }}>
                        <TextInput
                          name={`concepts.${index}.concept`}
                          label="Concepto"
                          maxLength={300}
                          rules={{ validate: (v) => (v?.trim().length ?? 0) >= 3 || 'Escribe el concepto (mínimo 3 caracteres).' }}
                        />
                      </Box>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                        <Box sx={{ width: { xs: '100%', sm: 180 } }}>
                          <MoneyField name={`concepts.${index}.amount`} label="Valor" rules={{ required: 'Escribe el valor.' }} />
                        </Box>
                        <IconButton
                          aria-label="Quitar concepto"
                          onClick={() => concepts.remove(index)}
                          disabled={concepts.fields.length === 1}
                          sx={{ mt: 0.5 }}
                        >
                          <DeleteOutlineIcon />
                        </IconButton>
                      </Stack>
                    </Stack>
                  ))}
                  <Box>
                    <Button startIcon={<AddIcon />} onClick={() => concepts.append(EMPTY_CONCEPT)} disabled={concepts.fields.length >= 20}>
                      Agregar concepto
                    </Button>
                  </Box>
                </Stack>
              )}
            </Stack>
          </FormProvider>
        )}
      </DialogContent>
      <DialogActions
        sx={{
          px: { xs: 2, sm: 3 },
          py: 2,
          flexDirection: { xs: 'column-reverse', sm: 'row' },
          gap: 1,
          '& > :not(style) ~ :not(style)': { ml: { xs: 0, sm: 1 } }
        }}
      >
        <Button color="inherit" onClick={onClose} disabled={saving} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Cancelar
        </Button>
        <Button variant="outlined" onClick={() => save(false)} disabled={loading || saving} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Guardar borrador
        </Button>
        {canIssue && (
          <Button variant="contained" onClick={() => save(true)} disabled={loading || saving} sx={{ width: { xs: '100%', sm: 'auto' } }}>
            {saving ? 'Guardando…' : 'Guardar y emitir'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

NoteDialog.propTypes = {
  target: PropTypes.shape({
    type: PropTypes.oneOf(['CREDIT_NOTE', 'DEBIT_NOTE']).isRequired,
    account: PropTypes.shape({ bdoId: PropTypes.number.isRequired, numberText: PropTypes.string }).isRequired,
    noteId: PropTypes.number
  }),
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired
};
