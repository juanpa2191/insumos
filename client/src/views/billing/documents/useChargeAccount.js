// Emitir la cuenta de cobro de una venta y descargar su PDF (DESGLOSE_COBRO_ETAPA1). Lo usan la venta y
// el listado de cuentas de cobro.
import { useState } from 'react';
import { getDocumentPdfAPI, issueChargeAccountAPI } from 'api/requests/billingDocumentsApi';
import useConfirm from 'hooks/useConfirm';
import { blobErrorMessage, saveBlobResponse } from 'utils/download';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function useChargeAccount() {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  /** Descarga el PDF con el nombre que envía el servidor ("CUENTA DE COBRO N.6325 - CLIENTE.pdf"). */
  const downloadPdf = async (bdoId, numberText) => {
    setBusy(true);
    try {
      saveBlobResponse(await getDocumentPdfAPI(bdoId), `cuenta_de_cobro_${numberText ?? bdoId}.pdf`);
    } catch (err) {
      showError(await blobErrorMessage(err, 'No se pudo generar el PDF de la cuenta de cobro.'));
    } finally {
      setBusy(false);
    }
  };

  /** Pide confirmación, emite y descarga el PDF. Devuelve lo emitido, o null si no se emitió. */
  const issue = async (sale) => {
    const ok = await confirm({
      title: `¿Emitir la cuenta de cobro de ${sale.number}?`,
      message: 'Toma el siguiente número y copia la venta tal como está. Para corregirla después, hay que anularla y emitir otra.',
      confirmText: 'Emitir'
    });
    if (!ok) return null;
    setBusy(true);
    let issued = null;
    try {
      issued = (await issueChargeAccountAPI(sale.salId, newIdempotencyKey())).data;
      showSuccess(`${issued.message} ${issued.numberText}.`);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo emitir la cuenta de cobro.'));
    } finally {
      setBusy(false);
    }
    if (issued) await downloadPdf(issued.bdoId, issued.numberText);
    return issued;
  };

  return { busy, issue, downloadPdf };
}
