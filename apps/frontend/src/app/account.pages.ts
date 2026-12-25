import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import type { ActiveSession, SearchJob } from '@prospection/shared';
import { finalize, firstValueFrom } from 'rxjs';
import { SearchApi } from './search/search-api';
import { AuthService, requestError } from './auth.service';
import { ConfirmDialog, type ConfirmDialogData } from './design/confirm-dialog';
import { PasswordToggle } from './design/password-toggle';
import {
  ErrorState,
  Icon,
  LoadingState,
  NotificationToast,
  PageHeader,
  StatCard,
  StatusBadge,
} from './design/primitives';
import { ThemeSelect } from './design/theme';
import { DashboardWidget } from './crm/dashboard-widget';
import { BillingApi } from './billing/billing-api';

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, DatePipe, Icon, PageHeader, StatCard, StatusBadge, DashboardWidget],
  templateUrl: './dashboard.page.html',
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  protected readonly billing = inject(BillingApi);
  private readonly searches = inject(SearchApi);
  protected readonly history = signal<SearchJob[]>([]);
  protected readonly launch = computed(
    () => this.billing.account()?.modules.some((m) => m.audience) ?? false,
  );
  protected readonly credits = computed(() => {
    const account = this.billing.account();
    return account?.usage.find(
      (q) => q.code === (account.plan.code === 'DECOUVERTE' ? 'EXPORT_MONTH' : 'PROSPECT_MONTH'),
    );
  });
  protected readonly rowsExported = computed(
    () => this.billing.account()?.usage.find((q) => q.code === 'EXPORT_MONTH')?.used ?? 0,
  );
  constructor() {
    effect(() => {
      const org = this.billing.org();
      this.history.set([]);
      if (org)
        void firstValueFrom(this.searches.history())
          .then((rows) => {
            if (this.billing.org() === org) this.history.set(rows.slice(0, 5));
          })
          .catch(() => undefined);
    });
  }
  protected readonly roles = {
    OWNER: 'Propriétaire',
    MANAGER: 'Responsable',
    SALES: 'Commercial',
    VIEWER: 'Lecture seule',
  };
}

const formImports = [
  ReactiveFormsModule,
  MatButtonModule,
  MatCardModule,
  MatFormFieldModule,
  MatInputModule,
  PageHeader,
  ErrorState,
  NotificationToast,
];

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: formImports,
  templateUrl: './profile.page.html',
})
export class ProfilePage {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly user = this.auth.current()?.user;
  protected readonly organization = computed(() => this.auth.current()?.activeOrganization);
  protected readonly pending = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly form = this.fb.group({
    firstName: [this.user?.firstName ?? '', [Validators.required, Validators.maxLength(100)]],
    lastName: [this.user?.lastName ?? '', [Validators.required, Validators.maxLength(100)]],
    phone: [this.user?.phone ?? '', Validators.pattern(/^(?=.*\d)[\d()+. -]{3,32}$/)],
  });

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.pending()) return;
    this.error.set('');
    this.notice.set('');
    this.pending.set(true);
    const { firstName, lastName, phone } = this.form.getRawValue();
    this.auth
      .updateProfile({ firstName, lastName, phone: phone || null })
      .pipe(finalize(() => this.pending.set(false)))
      .subscribe({
        next: () => this.notice.set('Profil enregistré.'),
        error: (error: unknown) =>
          this.error.set(requestError(error, 'Vérifiez les informations du profil.')),
      });
  }
}

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [...formImports, DatePipe, RouterLink, ThemeSelect, LoadingState, PasswordToggle],
  templateUrl: './settings.page.html',
})
export class SettingsPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  protected readonly organization = computed(() => this.auth.current()?.activeOrganization);
  protected readonly sessions = signal<ActiveSession[]>([]);
  protected readonly sessionsReady = signal(false);
  protected readonly sessionsError = signal('');
  protected readonly revoking = signal<string | null>(null);
  protected readonly passwordPending = signal(false);
  protected readonly passwordError = signal('');
  protected readonly passwordNotice = signal('');
  protected readonly orgPending = signal(false);
  protected readonly orgError = signal('');
  protected readonly orgNotice = signal('');
  protected readonly passwordForm = this.fb.group({
    currentPassword: ['', [Validators.required, Validators.maxLength(128)]],
    password: ['', [Validators.required, Validators.minLength(15), Validators.maxLength(128)]],
  });
  protected readonly orgForm = this.fb.group({
    name: [this.organization()?.name ?? '', [Validators.required, Validators.maxLength(150)]],
    siret: [this.organization()?.siret ?? '', Validators.pattern(/^[0-9]{14}$/)],
  });

  constructor() {
    let previousId: string | undefined;
    effect(() => {
      const org = this.organization();
      if (org?.id === previousId) return;
      previousId = org?.id;
      this.orgForm.reset({ name: org?.name ?? '', siret: org?.siret ?? '' });
      this.orgError.set('');
      this.orgNotice.set('');
    });
  }

  ngOnInit(): void {
    this.loadSessions();
  }

  private confirm(data: ConfirmDialogData, action: () => void): void {
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((accepted) => {
        if (accepted === true) action();
      });
  }

  protected confirmPasswordChange(): void {
    this.passwordForm.markAllAsTouched();
    if (this.passwordForm.invalid || this.passwordPending()) return;
    this.confirm(
      {
        title: 'Modifier le mot de passe',
        description: 'Les autres sessions ouvertes seront révoquées.',
        confirm: 'Confirmer la modification',
      },
      () => this.changePassword(),
    );
  }

  protected confirmRevoke(session: ActiveSession): void {
    if (this.revoking()) return;
    this.confirm(
      {
        title: session.current ? 'Fermer cette session' : 'Révoquer la session',
        description: session.current
          ? 'Votre navigateur reviendra à la page de connexion.'
          : 'Cette session devra se reconnecter.',
        confirm: 'Confirmer la fermeture',
      },
      () => this.revoke(session),
    );
  }

  private loadSessions(): void {
    this.sessionsError.set('');
    this.auth.sessions().subscribe({
      next: (sessions) => {
        this.sessions.set(sessions);
        this.sessionsReady.set(true);
      },
      error: (error: unknown) =>
        this.sessionsError.set(requestError(error, 'Impossible de charger les sessions.')),
    });
  }

  private revoke(session: ActiveSession): void {
    if (this.revoking()) return;
    this.revoking.set(session.id);
    this.sessionsError.set('');
    this.auth
      .revoke(session)
      .pipe(finalize(() => this.revoking.set(null)))
      .subscribe({
        next: () => {
          if (session.current) void this.router.navigateByUrl('/connexion');
          else this.sessions.update((items) => items.filter((item) => item.id !== session.id));
        },
        error: (error: unknown) =>
          this.sessionsError.set(requestError(error, 'Impossible de révoquer cette session.')),
      });
  }

  private changePassword(): void {
    this.passwordForm.markAllAsTouched();
    if (this.passwordForm.invalid || this.passwordPending()) return;
    const { currentPassword, password } = this.passwordForm.getRawValue();
    this.passwordError.set('');
    this.passwordNotice.set('');
    this.passwordPending.set(true);
    this.auth
      .changePassword(currentPassword, password)
      .pipe(finalize(() => this.passwordPending.set(false)))
      .subscribe({
        next: () => {
          this.passwordForm.reset();
          this.passwordNotice.set('Mot de passe modifié. Les autres sessions ont été révoquées.');
          this.loadSessions();
        },
        error: (error: unknown) =>
          this.passwordError.set(
            requestError(
              error,
              'Vérifiez votre mot de passe actuel et les critères du nouveau mot de passe.',
            ),
          ),
      });
  }

  protected updateOrganization(): void {
    this.orgForm.markAllAsTouched();
    const organization = this.organization();
    if (!organization || this.orgForm.invalid || this.orgPending()) return;
    const { name, siret } = this.orgForm.getRawValue();
    this.orgError.set('');
    this.orgNotice.set('');
    this.orgPending.set(true);
    this.auth
      .updateOrganization(organization.id, { name, siret: siret || null })
      .pipe(finalize(() => this.orgPending.set(false)))
      .subscribe({
        next: () => this.orgNotice.set('Organisation enregistrée.'),
        error: (error: unknown) =>
          this.orgError.set(
            requestError(error, 'Vérifiez les informations de l’organisation et vos permissions.'),
          ),
      });
  }
}
