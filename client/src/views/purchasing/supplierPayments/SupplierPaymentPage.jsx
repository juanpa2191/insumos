// Pagos a proveedores (docs/specs/SPEC_PAGOS_PROVEEDORES.md), aparte de Compras. Tres pestañas en la URL
// (?tab=): Facturas (qué se ha pagado y qué no), Por proveedor (cuánto se le debe a cada uno) y Pagos (todos,
// con sus soportes). ?supId= abre Facturas con ese proveedor.
import { useCallback, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Tab, Tabs } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PaymentsIcon from '@mui/icons-material/Payments';
import useCanDo from 'hooks/useCanDo';
import MainCard from 'ui-component/cards/MainCard';
import InvoicesTab from './components/InvoicesTab';
import PaymentDetailDialog from './components/PaymentDetailDialog';
import PaymentDialog from './components/PaymentDialog';
import PaymentsTab from './components/PaymentsTab';
import SuppliersTab from './components/SuppliersTab';

const TABS = [
  { value: 'invoices', label: 'Facturas' },
  { value: 'suppliers', label: 'Por proveedor' },
  { value: 'payments', label: 'Pagos' }
];

export default function SupplierPaymentPage() {
  const canDo = useCanDo();
  const canCreate = canDo('purchasing.supplierPayments.create');
  const editor = useRef(null);
  const detail = useRef(null);
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((item) => item.value === params.get('tab')) ? params.get('tab') : 'invoices';
  const supId = Number.parseInt(params.get('supId') ?? '', 10) || undefined;
  const [refreshKey, setRefreshKey] = useState(0);
  const onChanged = useCallback(() => setRefreshKey((key) => key + 1), []);
  const onPay = useCallback((invoice) => editor.current.newItem(invoice), []);
  const onShow = useCallback((payment) => detail.current.show(payment), []);
  const onOpenSupplier = useCallback((id) => setParams({ tab: 'invoices', supId: String(id) }), [setParams]);

  return (
    <MainCard
      icon={PaymentsIcon}
      title="Pagos a proveedores"
      description="Qué facturas de compra están pagadas, cuánto se debe y el comprobante de cada pago."
      hideTitleOnMobile
      actions={
        canCreate && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => editor.current.newItem()}>
            Registrar pago
          </Button>
        )
      }
    >
      <Tabs
        value={tab}
        onChange={(_e, next) => setParams({ tab: next }, { replace: true })}
        aria-label="Vistas de los pagos"
        variant="fullWidth"
        sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { px: 0.5 } }}
      >
        {TABS.map((item) => (
          <Tab key={item.value} value={item.value} label={item.label} />
        ))}
      </Tabs>
      {tab === 'invoices' && (
        <InvoicesTab key={supId ?? 'all'} supId={supId} refreshKey={refreshKey} canCreate={canCreate} onPay={onPay} onShow={onShow} />
      )}
      {tab === 'suppliers' && <SuppliersTab refreshKey={refreshKey} onOpen={onOpenSupplier} />}
      {tab === 'payments' && <PaymentsTab refreshKey={refreshKey} onShow={onShow} />}
      <PaymentDialog ref={editor} onSaved={onChanged} />
      <PaymentDetailDialog ref={detail} onChanged={onChanged} />
    </MainCard>
  );
}
