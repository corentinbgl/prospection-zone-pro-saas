import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { AuthService } from './auth.service';

export const authenticatedGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.sessionForNavigation().pipe(
    map((state) => (state ? true : router.createUrlTree(['/connexion']))),
    catchError(() => of(router.createUrlTree(['/connexion']))),
  );
};

export const administratorGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const login = router.createUrlTree(['/connexion']);
  const denied = router.createUrlTree(['/403']);
  return auth.restore().pipe(
    switchMap((state) =>
      state
        ? auth.adminAccess().pipe(
            map(() => true as const),
            catchError(() => of(denied)),
          )
        : of(login),
    ),
    catchError(() => of(login)),
  );
};
