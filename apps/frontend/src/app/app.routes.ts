import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'app',
    data: { noindex: true },
    loadChildren: () => import('./layout/client.routes').then((routes) => routes.clientRoutes),
  },
  {
    path: 'admin',
    data: { noindex: true },
    loadChildren: () => import('./layout/admin.routes').then((routes) => routes.adminRoutes),
  },
  {
    path: '',
    loadChildren: () => import('./marketing/public.routes').then((routes) => routes.publicRoutes),
  },
];
