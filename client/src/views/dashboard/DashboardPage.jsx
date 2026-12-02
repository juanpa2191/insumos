// Inicio: con admin.products.priceHistory, la variación de precios de los productos comprados.
// Los módulos se abren desde el menú lateral.
import useCanDo from 'hooks/useCanDo';
import PriceChangesCard from './components/PriceChangesCard';

export default function DashboardPage() {
  const canDo = useCanDo();
  return canDo('admin.products.priceHistory') ? <PriceChangesCard /> : null;
}
