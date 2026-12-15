// Íconos del menú: tbl_pages.pag_icon guarda el nombre; aquí se registra el componente.
// Un módulo nuevo con un ícono nuevo lo agrega aquí.
import Badge from '@mui/icons-material/Badge';
import Category from '@mui/icons-material/Category';
import Dashboard from '@mui/icons-material/Dashboard';
import Folder from '@mui/icons-material/Folder';
import Home from '@mui/icons-material/Home';
import Inventory2 from '@mui/icons-material/Inventory2';
import LocalOffer from '@mui/icons-material/LocalOffer';
import LocalShipping from '@mui/icons-material/LocalShipping';
import Medication from '@mui/icons-material/Medication';
import Payments from '@mui/icons-material/Payments';
import People from '@mui/icons-material/People';
import PointOfSale from '@mui/icons-material/PointOfSale';
import ReceiptLong from '@mui/icons-material/ReceiptLong';
import Route from '@mui/icons-material/Route';
import Science from '@mui/icons-material/Science';
import Security from '@mui/icons-material/Security';
import Settings from '@mui/icons-material/Settings';
import ShoppingCart from '@mui/icons-material/ShoppingCart';
import Storefront from '@mui/icons-material/Storefront';
import ViewInAr from '@mui/icons-material/ViewInAr';
import Warehouse from '@mui/icons-material/Warehouse';

const MENU_ICONS = {
  Badge,
  Category,
  Dashboard,
  Folder,
  Home,
  Inventory2,
  LocalOffer,
  LocalShipping,
  Medication,
  Payments,
  People,
  PointOfSale,
  ReceiptLong,
  Route,
  Science,
  Security,
  Settings,
  ShoppingCart,
  Storefront,
  ViewInAr,
  Warehouse
};

export const menuIcon = (name) => MENU_ICONS[name] ?? Folder;
