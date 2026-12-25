import { Component, input, signal } from '@angular/core';
import { Icon } from './primitives';

@Component({
  selector: 'app-password-toggle',
  imports: [Icon],
  template: `
    <button
      class="password-toggle"
      type="button"
      [attr.aria-label]="label()"
      [attr.aria-pressed]="visible()"
      (click)="toggle()"
    >
      <app-icon [name]="visible() ? 'eye-off' : 'eye'" />
    </button>
  `,
})
export class PasswordToggle {
  readonly field = input.required<HTMLInputElement>();
  readonly label = input('Afficher le mot de passe');
  protected readonly visible = signal(false);

  protected toggle(): void {
    this.visible.update((shown) => !shown);
    this.field().type = this.visible() ? 'text' : 'password';
  }
}
