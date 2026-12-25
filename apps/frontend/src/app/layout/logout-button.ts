import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, requestError } from '../auth.service';
import { ErrorState, Icon } from '../design/primitives';

@Component({
  selector: 'app-logout-button',
  imports: [ErrorState, Icon],
  template: `
    <button class="button quiet" type="button" [disabled]="pending()" (click)="logout()">
      <app-icon name="log-out" />Se déconnecter
    </button>
    @if (error()) {
      <app-error-state [message]="error()" />
    }
  `,
})
export class LogoutButton {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly pending = signal(false);
  protected readonly error = signal('');

  protected logout(): void {
    this.pending.set(true);
    this.error.set('');
    this.auth
      .logout()
      .pipe(finalize(() => this.pending.set(false)))
      .subscribe({
        next: () => void this.router.navigateByUrl('/connexion'),
        error: (error: unknown) => {
          this.error.set(requestError(error, 'La déconnexion a échoué. Vérifiez votre session.'));
          this.auth.restore().subscribe({ error: () => undefined });
        },
      });
  }
}
