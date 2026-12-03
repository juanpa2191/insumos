// Layout autenticado (estilo "left-sidebar" de Dandelion): sidebar, header flotante, banda de color
// y el título de la página con sus migas sobre la banda. El menú sale de GET /app/get_menu.
import { useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router-dom';
import { Box, Breadcrumbs, Typography, useMediaQuery } from '@mui/material';
import { getMenuAPI } from 'api/requests/generalApi';
import { apiErrorMessage, showError } from 'services/ToastService';
import { APP_NAME } from 'config';
import { SocketProvider } from 'contexts/SocketContext';
import OfflineNotice from 'ui-component/extended/OfflineNotice';
import Decoration from './Decoration';
import Header from './Header/Header';
import Sidebar from './Sidebar/Sidebar';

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
          <Box component="main" id="main-content" sx={{ px: { xs: 1, sm: 2, lg: 3 }, pb: 4 }}>
            <OfflineNotice />
            <Box
              sx={{
                display: { lg: 'flex' },
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                px: 1,
                pt: 1,
                pb: { xs: 2, sm: 3 },
                color: 'brand.contrastText'
              }}
            >
              <Typography variant="h1" sx={{ fontSize: { xs: '1.5rem', sm: '1.75rem' }, fontWeight: 700, mb: { xs: 0, sm: 1, lg: 0 } }}>
                {title}
              </Typography>
              {location && (
                <Breadcrumbs
                  aria-label="Migas de pan"
                  separator="/"
                  sx={{ display: { xs: 'none', sm: 'block' }, color: 'inherit', opacity: 0.9 }}
                >
                  <Typography variant="body2" color="inherit">
                    {APP_NAME}
                  </Typography>
                  <Typography variant="body2" color="inherit">
                    {location.group.title}
                  </Typography>
                  <Typography variant="body2" color="inherit" sx={{ fontWeight: 700 }}>
                    {location.item.title}
                  </Typography>
                </Breadcrumbs>
              )}
            </Box>
            <Outlet />
          </Box>
        </Box>
      </Box>
    </SocketProvider>
  );
}
