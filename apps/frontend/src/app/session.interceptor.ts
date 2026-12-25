import { DOCUMENT } from '@angular/common';
import {
  HttpErrorResponse,
  type HttpEvent,
  HttpRequest,
  HttpResponse,
  type HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { filter, switchMap, tap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api/')) return next(request);

  const document = inject(DOCUMENT);
  const auth = inject(AuthService);
  const apiRequest = request.clone({ withCredentials: true, timeout: request.timeout ?? 15_000 });
  const checkSession = tap<HttpEvent<unknown>>({
    error: (error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) auth.invalidateVerification();
    },
  });
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method))
    return next(apiRequest).pipe(checkSession);

  return next(
    new HttpRequest('GET', '/api/auth/csrf', { withCredentials: true, timeout: 5000 }),
  ).pipe(
    filter((event) => event instanceof HttpResponse),
    switchMap(() => {
      const csrf = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
      if (!csrf) return throwError(() => new Error('Cookie de sécurité indisponible.'));
      return next(apiRequest.clone({ setHeaders: { 'X-XSRF-TOKEN': csrf } }));
    }),
    checkSession,
  );
};
