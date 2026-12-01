// Diálogo de crear y editar de un catálogo (DEC-021), con la anatomía de ProfileDialog: forwardRef con
// newItem() y editItem(row); clave de idempotencia nueva al abrir para crear, null al editar (DEC-016).
import PropTypes from 'prop-types';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import BaseDialog from 'ui-component/extended/BaseDialog';
import GenericFormSection from 'ui-component/extended/GenericFormSection';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const MasterDialog = forwardRef(function MasterDialog({ api, label, feminine = false, formFields, onSaved }, ref) {
  const { idField } = api;
  const empty = useMemo(() => Object.fromEntries([[idField, 0], ...formFields.map((f) => [f.name, ''])]), [idField, formFields]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const idempotencyKey = useRef(null);
  const methods = useForm({ defaultValues: empty });
  const id = methods.watch(idField);
  // Un campo con editable: false se muestra pero no se cambia al editar (DEC-020).
  const fields = useMemo(() => formFields.map((f) => ({ ...f, disabled: Boolean(id) && f.editable === false })), [formFields, id]);

  useImperativeHandle(ref, () => ({
    newItem() {
      idempotencyKey.current = newIdempotencyKey();
      methods.reset(empty);
      setOpen(true);
    },
    async editItem(row) {
      idempotencyKey.current = null;
      methods.reset({ ...empty, [idField]: row[idField] });
      setOpen(true);
      setLoading(true);
      try {
        const { data } = await api.get(row[idField]);
        methods.reset(Object.fromEntries([[idField, data[idField]], ...formFields.map((f) => [f.name, data[f.name] ?? ''])]));
      } catch (err) {
        showError(apiErrorMessage(err, `No se pudo cargar ${feminine ? 'la' : 'el'} ${label}.`));
        setOpen(false);
      } finally {
        setLoading(false);
      }
    }
  }));

  const onSubmit = methods.handleSubmit(async (values) => {
    try {
      // La misma clave en cada intento de este formulario, también tras corregir un error.
      const { data } = await api.save(values, idempotencyKey.current);
      showSuccess(data.message);
      setOpen(false);
      onSaved();
    } catch (err) {
      showError(apiErrorMessage(err, `No se pudo guardar ${feminine ? 'la' : 'el'} ${label}.`));
    }
  });

  const newTitle = `${feminine ? 'Nueva' : 'Nuevo'} ${label}`;
  return (
    <BaseDialog
      open={open}
      title={id ? `Editar ${label}` : newTitle}
      onClose={() => setOpen(false)}
      onSubmit={onSubmit}
      loading={loading}
      saving={methods.formState.isSubmitting}
    >
      <FormProvider {...methods}>
        <GenericFormSection fields={fields} />
      </FormProvider>
    </BaseDialog>
  );
});

MasterDialog.propTypes = {
  api: PropTypes.object.isRequired,
  label: PropTypes.string.isRequired,
  feminine: PropTypes.bool,
  formFields: PropTypes.array.isRequired,
  onSaved: PropTypes.func.isRequired
};

export default MasterDialog;
