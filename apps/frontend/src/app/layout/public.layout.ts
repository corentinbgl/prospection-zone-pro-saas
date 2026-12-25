import { DOCUMENT } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../auth.service';
import { Brand, Icon } from '../design/primitives';
import { ThemeSelect } from '../design/theme';
import { LogoutButton } from './logout-button';

@Component({
  selector: 'app-public-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, Brand, Icon, ThemeSelect, LogoutButton],
  templateUrl: './public-layout.html',
  host: { '(document:keydown.escape)': 'closeMenu(true)' },
})
export class PublicLayout implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly menu = signal(false);
  private readonly document = inject(DOCUMENT);

  ngOnInit(): void {
    this.auth.restore().subscribe({ error: () => undefined });
  }
  protected closeMenu(restoreFocus = false): void {
    const wasOpen = this.menu();
    this.menu.set(false);
    if (restoreFocus && wasOpen) this.document.getElementById('public-menu-toggle')?.focus();
  }
}
