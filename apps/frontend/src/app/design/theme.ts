import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, Injectable, inject, input, signal } from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';
export const themeStorageKey = 'pz-theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly view = this.document.defaultView;
  private readonly media = this.view?.matchMedia('(prefers-color-scheme: dark)');
  private readonly selected = signal<ThemePreference>(this.read());
  readonly preference = this.selected.asReadonly();

  constructor() {
    this.apply();
    const update = () => this.apply();
    this.media?.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', update));
  }

  set(preference: ThemePreference): void {
    this.selected.set(preference);
    try {
      if (preference === 'system') this.view?.localStorage.removeItem(themeStorageKey);
      else this.view?.localStorage.setItem(themeStorageKey, preference);
    } catch {
      /* The active tab can still use the chosen theme. */
    }
    this.apply();
  }

  private read(): ThemePreference {
    try {
      const preference = this.view?.localStorage.getItem(themeStorageKey);
      if (preference === 'dark' || preference === 'light') return preference;
    } catch {
      /* Use the system preference when storage is disabled. */
    }
    return 'system';
  }

  private apply(): void {
    const preference = this.selected();
    this.document.documentElement.dataset['theme'] =
      preference === 'system' ? (this.media?.matches ? 'dark' : 'light') : preference;
  }
}

@Component({
  selector: 'app-theme-select',
  template: `
    <label class="theme-select">
      <span>{{ compact() ? 'Thème' : 'Apparence' }}</span>
      <select aria-label="Thème" [value]="theme.preference()" (change)="change($event)">
        <option value="light">Clair</option>
        <option value="dark">Sombre</option>
        <option value="system">Système</option>
      </select>
    </label>
  `,
})
export class ThemeSelect {
  protected readonly theme = inject(ThemeService);
  readonly compact = input(false);

  protected change(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === 'light' || value === 'dark' || value === 'system') this.theme.set(value);
  }
}
