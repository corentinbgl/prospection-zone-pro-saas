import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type {
  ActiveSession,
  AuthState,
  OrganizationSummary,
  UserProfile,
} from '@prospection/shared';
import { type Observable, catchError, finalize, of, shareReplay, tap, throwError } from 'rxjs';

export interface Credentials {
  email: string;
  password: string;
}
export interface Registration extends Credentials {
  firstName: string;
  lastName: string;
  organizationName: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly state = signal<AuthState | null>(null);
  private pendingRestore?: Observable<AuthState | null>;
  private verifiedAt = 0;
  readonly current = this.state.asReadonly();

  sessionForNavigation(): Observable<AuthState | null> {
    const session = this.current();
    if (session && Date.now() - this.verifiedAt < 15_000) return of(session);
    return this.restore();
  }

  invalidateVerification(): void {
    this.verifiedAt = 0;
  }

  private setSession(state: AuthState | null): void {
    this.verifiedAt = Date.now();
    this.state.set(state);
  }

  restore(): Observable<AuthState | null> {
    this.pendingRestore ??= this.http.get<AuthState>('/api/auth/me').pipe(
      catchError((error: unknown) =>
        error instanceof HttpErrorResponse && error.status === 401
          ? of(null)
          : throwError(() => error),
      ),
      tap((state) => this.setSession(state)),
      finalize(() => {
        this.pendingRestore = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.pendingRestore;
  }

  register(data: Registration): Observable<void> {
    return this.http.post<void>('/api/auth/register', data);
  }

  login(data: Credentials): Observable<AuthState> {
    return this.http
      .post<AuthState>('/api/auth/login', data)
      .pipe(tap((state) => this.setSession(state)));
  }

  logout(): Observable<void> {
    return this.http.post<void>('/api/auth/logout', {}).pipe(tap(() => this.state.set(null)));
  }

  verifyEmail(token: string): Observable<void> {
    return this.http.post<void>('/api/auth/verify-email', { token });
  }

  requestEmail(
    email: string,
    purpose: 'forgot-password' | 'resend-verification',
  ): Observable<void> {
    return this.http.post<void>(`/api/auth/${purpose}`, { email });
  }

  resetPassword(token: string, password: string): Observable<void> {
    return this.http
      .post<void>('/api/auth/reset-password', { token, password })
      .pipe(tap(() => this.state.set(null)));
  }

  changePassword(currentPassword: string, password: string): Observable<void> {
    return this.http.post<void>('/api/auth/change-password', { currentPassword, password });
  }

  updateProfile(
    profile: Pick<UserProfile, 'firstName' | 'lastName' | 'phone'>,
  ): Observable<UserProfile> {
    return this.http
      .patch<UserProfile>('/api/users/me', profile)
      .pipe(tap((user) => this.state.update((state) => (state ? { ...state, user } : null))));
  }

  sessions(): Observable<ActiveSession[]> {
    return this.http.get<ActiveSession[]>('/api/auth/sessions');
  }

  revoke(session: ActiveSession): Observable<void> {
    return this.http.delete<void>(`/api/auth/sessions/${session.id}`).pipe(
      tap(() => {
        if (session.current) this.state.set(null);
      }),
    );
  }

  organizations(): Observable<OrganizationSummary[]> {
    return this.http.get<OrganizationSummary[]>('/api/organizations');
  }

  selectOrganization(organizationId: string): Observable<AuthState> {
    return this.http
      .patch<AuthState>('/api/auth/active-organization', { organizationId })
      .pipe(tap((state) => this.setSession(state)));
  }

  updateOrganization(
    id: string,
    fields: Pick<OrganizationSummary, 'name' | 'siret'>,
  ): Observable<OrganizationSummary> {
    return this.http
      .patch<OrganizationSummary>(`/api/organizations/${id}`, fields)
      .pipe(
        tap((organization) =>
          this.state.update((state) =>
            state?.activeOrganization?.id === organization.id
              ? { ...state, activeOrganization: organization }
              : state,
          ),
        ),
      );
  }

  adminAccess(): Observable<{ role: 'SUPER_ADMIN' }> {
    return this.http.get<{ role: 'SUPER_ADMIN' }>('/api/admin/access');
  }
}

export function requestError(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0 || error.status >= 500)
      return 'Le service est temporairement indisponible.';
    if (error.status === 429) return 'Trop de tentatives. Réessayez dans quelques minutes.';
  }
  return fallback;
}
