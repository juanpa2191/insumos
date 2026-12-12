// Layout autenticado (estilo "left-sidebar" de Dandelion): sidebar, header flotante, banda de color
// y el título de la página en el header (sin migas de pan). El menú sale de GET /app/get_menu.
import { useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router-dom';
import { Box, Typography, useMediaQuery } from '@mui/material';
import { getMenuAPI } from 'api/requests/generalApi';
import { apiErrorMessage, showError } from 'services/ToastService';
import { APP_NAME } from 'config';
import { SocketProvider } from 'contexts/SocketContext';
import OfflineNotice from 'ui-component/extended/OfflineNotice';
import Decoration from './Decoration';
import Header from './Header/Header';
import Sidebar from './Sidebar/Sidebar';

// Oculto a la vista pero leído por lectores de pantalla.
const visuallyHidden = { position: 'absolute', width: 1, height: 1, p: 0, m: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };

const findInMenu = (menu, pathname) => {
  for (const group of menu) {
    const item = group.children.find((child) => pathname === child.url || pathname.startsWith(`${child.url}/`));
    if (item) return { group, item };
  }
  return null;
};

export default function MainLayout() {
  const isDesktop = useMediaQuery((theme) => theme.breakpoints.up('lg'));
  const [open, setOpen] = useState(isDesktop);
  const [menu, setMenu] = useState([]);
  const { pathname } = useLocation();
  const matches = useMatches();

  useEffect(() => setOpen(isDesktop), [isDesktop]);

  useEffect(() => {
    getMenuAPI()
      .then(({ data }) => setMenu(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudo cargar el menú.')));
  }, []);

  const routeTitle = [...matches].reverse().find((match) => match.handle?.title)?.handle.title;
  const location = useMemo(() => findInMenu(menu, pathname), [menu, pathname]);
  const title = routeTitle ?? location?.item.title ?? '';

  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);

  return (
    <SocketProvider>
      <Box sx={{ display: 'flex', minHeight: '100vh' }}>
        <Decoration />
        <Sidebar open={open} onClose={() => setOpen(false)} menu={menu} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Header onToggleSidebar={() => setOpen((v) => !v)} title={title} />
          <Box component="main" id="main-content" sx={{ px: { xs: 1, sm: 2, lg: 3 }, pt: 1, pb: 4 }}>
            <OfflineNotice />
            {/* El título visible está en el header (en el teléfono siempre; en pantallas grandes al
                bajar) y en el panel de la página; este h1 queda para lectores de pantalla. */}
            <Typography variant="h1" sx={visuallyHidden}>
              {title}
            </Typography>
            <Outlet />
          </Box>
        </Box>
      </Box>
    </SocketProvider>
  );
}
