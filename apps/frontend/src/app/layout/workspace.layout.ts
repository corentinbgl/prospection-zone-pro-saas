import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import type { OrganizationSummary } from '@prospection/shared';
import { filter, finalize, startWith } from 'rxjs';
import { AuthService, requestError } from '../auth.service';
import { Brand, Breadcrumb, ErrorState, Icon } from '../design/primitives';
import { ThemeSelect } from '../design/theme';
import { CrmBell } from '../crm/notification-bell';
import { BillingApi } from '../billing/billing-api';
import { coreRouteFeature, routeFeatures } from '../billing/billing-access';
import { LogoutButton } from './logout-button';
import { adminNavigation, clientNavigation, type NavigationGroup } from './navigation';

@Component({
  selector: 'app-workspace-frame',
  imports: [
    RouterLink,
    RouterLinkActive,
    Brand,
    Breadcrumb,
    ErrorState,
    Icon,
    ThemeSelect,
    LogoutButton,
    CrmBell,
  ],
  templateUrl: './workspace-frame.html',
  host: { '(document:keydown.escape)': 'closeNavigation(true)' },
})
export class WorkspaceFrame implements OnInit {
  readonly groups = input.required<readonly NavigationGroup[]>();
  readonly admin = input(false);
  protected readonly visibleGroups = computed(() =>
    this.groups()
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          const feature = routeFeatures[item.path];
          return (
            this.admin() ||
            !feature ||
            coreRouteFeature(feature) ||
            this.billing.account()?.modules.some((m) => m.code === feature)
          );
        }),
      }))
      .filter((group) => group.items.length),
  );
  protected readonly auth = inject(AuthService);
  protected readonly billing = inject(BillingApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  protected readonly collapsed = signal(false);
  protected readonly mobileOpen = signal(false);
  protected readonly currentTitle = signal('');
  protected readonly organizations = signal<OrganizationSummary[]>([]);
  protected readonly selecting = signal(false);
  protected readonly error = signal('');

  ngOnInit(): void {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe(() => {
        this.closeNavigation();
        if (!this.admin() && this.billing.org()) void this.billing.load().catch(() => undefined);
        let active = this.route.root;
        while (active.firstChild) active = active.firstChild;
        this.currentTitle.set(active.snapshot.title ?? '');
      });
    if (!this.admin()) {
      this.auth
        .organizations()
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (organizations) => this.organizations.set(organizations),
          error: (error: unknown) =>
            this.error.set(requestError(error, 'Impossible de charger les organisations.')),
        });
    }
  }
  protected locked(path: string) {
    const feature = routeFeatures[path];
    return !this.admin() && !!feature && !!this.billing.account() && !this.billing.permits(feature);
  }

  protected closeNavigation(restoreFocus = false): void {
    const wasOpen = this.mobileOpen();
    this.mobileOpen.set(false);
    if (restoreFocus && wasOpen) this.document.getElementById('workspace-menu-toggle')?.focus();
  }

  protected toggleNavigation(): void {
    if (this.mobileOpen()) {
      this.closeNavigation(true);
      return;
    }
    this.mobileOpen.set(true);
    this.document.defaultView?.requestAnimationFrame(() => {
      this.document.getElementById('workspace-nav')?.scrollTo(0, 0);
    });
  }

  protected selectOrganization(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const previous = this.auth.current()?.activeOrganization?.id;
    if (this.selecting() || select.value === previous) return;
    this.selecting.set(true);
    this.error.set('');
    this.auth
      .selectOrganization(select.value)
      .pipe(
        finalize(() => this.selecting.set(false)),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: () => {
          if (this.billing.org()) void this.billing.load(true).catch(() => undefined);
          if (
            /^\/app\/(?:prospects|listes|import|phoning|calendrier|relances|carte|tournees|fonctionnalite)(?:[/?#]|$)/.test(
              this.router.url,
            )
          ) {
            void this.router.navigateByUrl('/app/dashboard');
          }
        },
        error: (error: unknown) => {
          select.value = previous ?? '';
          this.error.set(requestError(error, 'Impossible de sélectionner cette organisation.'));
        },
      });
  }
}

@Component({
  selector: 'app-client-layout',
  imports: [WorkspaceFrame, RouterOutlet],
  template: '<app-workspace-frame [groups]="groups"><router-outlet /></app-workspace-frame>',
})
export class ClientLayout {
  protected readonly groups = clientNavigation;
}

@Component({
  selector: 'app-admin-layout',
  imports: [WorkspaceFrame, RouterOutlet],
  template:
    '<app-workspace-frame [groups]="groups" [admin]="true"><router-outlet /></app-workspace-frame>',
})
export class AdminLayout {
  protected readonly groups = adminNavigation;
}
