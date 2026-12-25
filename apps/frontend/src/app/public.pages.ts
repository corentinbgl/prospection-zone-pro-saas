import { Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { type Observable, finalize } from 'rxjs';
import { AuthService, requestError } from './auth.service';
import { PasswordToggle } from './design/password-toggle';
import { Icon } from './design/primitives';

const formImports = [
  ReactiveFormsModule,
  MatButtonModule,
  MatCardModule,
  MatFormFieldModule,
  MatInputModule,
  RouterLink,
  PasswordToggle,
  Icon,
];

@Component({
  selector: 'app-credentials-page',
  standalone: true,
  imports: formImports,
  templateUrl: './credentials.page.html',
})
export class CredentialsPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly register = inject(ActivatedRoute).snapshot.data['register'] === true;
  protected readonly pending = signal(false);
  protected readonly notice = signal('');
  protected readonly error = signal('');
  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(this.register ? 15 : 1),
        Validators.maxLength(128),
      ],
    ],
    firstName: ['', this.register ? [Validators.required, Validators.maxLength(100)] : []],
    lastName: ['', this.register ? [Validators.required, Validators.maxLength(100)] : []],
    organizationName: ['', this.register ? [Validators.required, Validators.maxLength(150)] : []],
  });

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.pending()) return;

    const data = this.form.getRawValue();
    this.pending.set(true);
    this.error.set('');
    const request: Observable<unknown> = this.register
      ? this.auth.register(data)
      : this.auth.login({ email: data.email, password: data.password });
    request.pipe(finalize(() => this.pending.set(false))).subscribe({
      next: () => {
        this.form.controls.password.reset();
        if (this.register) {
          this.notice.set(
            'Si votre inscription peut être traitée, vous recevrez un lien de vérification par email.',
          );
        } else {
          void this.router.navigateByUrl('/app/dashboard');
        }
      },
      error: (error: unknown) =>
        this.error.set(
          requestError(
            error,
            this.register
              ? 'Vérifiez les informations saisies puis réessayez.'
              : 'Identifiants invalides ou adresse email à vérifier.',
          ),
        ),
    });
  }
}

type RecoveryMode = 'verify' | 'forgot' | 'reset';

@Component({
  selector: 'app-recovery-page',
  standalone: true,
  imports: formImports,
  templateUrl: './recovery.page.html',
})
export class RecoveryPage {
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly mode: RecoveryMode = this.route.snapshot.data['mode'];
  protected readonly title = {
    verify: 'Vérifier mon adresse email',
    forgot: 'Mot de passe oublié',
    reset: 'Choisir un nouveau mot de passe',
  }[this.mode];
  protected readonly notice = signal('');
  protected readonly error = signal('');
  protected readonly pending = signal(false);
  protected readonly completed = signal(false);
  protected readonly emailForm = this.fb.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
  });
  protected readonly passwordForm = this.fb.group({
    password: ['', [Validators.required, Validators.minLength(15), Validators.maxLength(128)]],
  });
  protected readonly token = signal(this.getToken());

  private getToken(): string | null {
    const fragment = this.route.snapshot.fragment;
    if (!fragment) return null;
    const token = new URLSearchParams(fragment).get('token');
    this.location.replaceState(
      this.mode === 'verify' ? '/verification-email' : '/reinitialisation-mot-de-passe',
    );
    return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }

  protected verify(): void {
    const token = this.token();
    if (!token || this.pending()) return;
    this.run(
      this.auth.verifyEmail(token),
      'Votre adresse email est vérifiée.',
      'Ce lien est invalide, expiré ou déjà utilisé.',
    );
  }

  protected requestAnotherVerification(): void {
    this.token.set(null);
    this.error.set('');
  }

  protected sendEmail(): void {
    this.emailForm.markAllAsTouched();
    if (this.emailForm.invalid || this.pending()) return;
    const endpoint = this.mode === 'verify' ? 'resend-verification' : 'forgot-password';
    this.run(
      this.auth.requestEmail(this.emailForm.getRawValue().email, endpoint),
      'Si la demande peut être traitée, vous recevrez un lien par email.',
      'La demande a échoué. Vérifiez l’adresse email.',
    );
  }

  protected reset(): void {
    this.passwordForm.markAllAsTouched();
    const token = this.token();
    if (!token || this.passwordForm.invalid || this.pending()) return;
    this.run(
      this.auth.resetPassword(token, this.passwordForm.getRawValue().password),
      'Votre mot de passe a été réinitialisé. Vous pouvez vous reconnecter.',
      'Le lien est invalide, expiré ou déjà utilisé, ou le mot de passe ne respecte pas les critères.',
    );
  }

  private run(
    request: ReturnType<AuthService['verifyEmail']>,
    message: string,
    failure: string,
  ): void {
    this.pending.set(true);
    this.error.set('');
    request.pipe(finalize(() => this.pending.set(false))).subscribe({
      next: () => {
        this.passwordForm.reset();
        this.completed.set(true);
        this.notice.set(message);
      },
      error: (error: unknown) => this.error.set(requestError(error, failure)),
    });
  }
}
