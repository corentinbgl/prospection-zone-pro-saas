import { NgComponentOutlet } from '@angular/common';
import { Component, input, type Type } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideLocateFixed,
  LucideMenu,
  LucideX,
  LucideLayoutDashboard,
  LucideSearch,
  LucideMap,
  LucideUsers,
  LucidePhone,
  LucideCalendarDays,
  LucideBell,
  LucideRoute,
  LucideRadar,
  LucideSparkles,
  LucideChartNoAxesColumn,
  LucideCreditCard,
  LucideUserRound,
  LucideSettings,
  LucideLifeBuoy,
  LucideBuilding2,
  LucideShieldCheck,
  LucideScrollText,
  LucideActivity,
  LucideCheck,
  LucideCircleAlert,
  LucideEye,
  LucideEyeOff,
  LucideChevronDown,
  LucideLogOut,
} from '@lucide/angular';

export type IconName =
  | 'locate-fixed'
  | 'menu'
  | 'x'
  | 'layout-dashboard'
  | 'search'
  | 'map'
  | 'users'
  | 'phone'
  | 'calendar-days'
  | 'bell'
  | 'route'
  | 'radar'
  | 'sparkles'
  | 'chart-no-axes-column'
  | 'credit-card'
  | 'user-round'
  | 'settings'
  | 'life-buoy'
  | 'building-2'
  | 'shield-check'
  | 'scroll-text'
  | 'activity'
  | 'check'
  | 'circle-alert'
  | 'eye'
  | 'eye-off'
  | 'chevron-down'
  | 'log-out';

const icons: Record<IconName, Type<unknown>> = {
  'locate-fixed': LucideLocateFixed,
  menu: LucideMenu,
  x: LucideX,
  'layout-dashboard': LucideLayoutDashboard,
  search: LucideSearch,
  map: LucideMap,
  users: LucideUsers,
  phone: LucidePhone,
  'calendar-days': LucideCalendarDays,
  bell: LucideBell,
  route: LucideRoute,
  radar: LucideRadar,
  sparkles: LucideSparkles,
  'chart-no-axes-column': LucideChartNoAxesColumn,
  'credit-card': LucideCreditCard,
  'user-round': LucideUserRound,
  settings: LucideSettings,
  'life-buoy': LucideLifeBuoy,
  'building-2': LucideBuilding2,
  'shield-check': LucideShieldCheck,
  'scroll-text': LucideScrollText,
  activity: LucideActivity,
  check: LucideCheck,
  'circle-alert': LucideCircleAlert,
  eye: LucideEye,
  'eye-off': LucideEyeOff,
  'chevron-down': LucideChevronDown,
  'log-out': LucideLogOut,
};

@Component({
  selector: 'app-icon',
  imports: [NgComponentOutlet],
  template:
    '<span class="icon" aria-hidden="true"><ng-container *ngComponentOutlet="icons[name()]; inputs: iconInputs" /></span>',
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly icons = icons;
  protected readonly iconInputs = { size: '1em', strokeWidth: 1.8 };
}

@Component({
  selector: 'app-brand',
  imports: [RouterLink, Icon],
  template: `
    <a class="brand-lockup" routerLink="/" aria-label="Prospection Zone Pro, accueil">
      <span class="brand-mark"><app-icon name="locate-fixed" /></span>
      <span>Prospection<span class="brand-accent"> Zone Pro</span></span>
    </a>
  `,
})
export class Brand {}

@Component({
  selector: 'app-page-header',
  template: `
    <header class="page-header">
      <div>
        <h1>{{ title() }}</h1>
        @if (description()) {
          <p>{{ description() }}</p>
        }
      </div>
      <ng-content />
    </header>
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly description = input('');
}

@Component({
  selector: 'app-status-badge',
  template: '<span class="status-badge" [attr.data-tone]="tone()">{{ label() }}</span>',
})
export class StatusBadge {
  readonly label = input.required<string>();
  readonly tone = input<'neutral' | 'good' | 'warning' | 'info'>('neutral');
}

@Component({
  selector: 'app-stat-card',
  imports: [Icon],
  template: `
    <article class="surface stat-card">
      <span class="icon-tile"><app-icon [name]="icon()" /></span>
      <h2>{{ label() }}</h2>
      <p class="stat-value">{{ value() }}</p>
      @if (detail()) {
        <p class="muted">{{ detail() }}</p>
      }
    </article>
  `,
})
export class StatCard {
  readonly icon = input.required<IconName>();
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly detail = input('');
}

@Component({
  selector: 'app-empty-state',
  imports: [Icon],
  template: `
    <section class="surface empty-state">
      <span class="icon-tile"><app-icon [name]="icon()" /></span>
      <h2>{{ title() }}</h2>
      <p>{{ description() }}</p>
      <ng-content />
    </section>
  `,
})
export class EmptyState {
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly icon = input<IconName>('circle-alert');
}

@Component({
  selector: 'app-loading-state',
  template:
    '<p class="notice loading" role="status"><span class="spinner" aria-hidden="true"></span>{{ message() }}</p>',
})
export class LoadingState {
  readonly message = input('Chargement…');
}

@Component({
  selector: 'app-error-state',
  imports: [Icon],
  template: `<p class="notice error" role="alert">
    <app-icon name="circle-alert" />{{ message() }}
  </p>`,
})
export class ErrorState {
  readonly message = input.required<string>();
}

@Component({
  selector: 'app-notification-toast',
  imports: [Icon],
  template: `<p class="notice success" role="status"><app-icon name="check" />{{ message() }}</p>`,
})
export class NotificationToast {
  readonly message = input.required<string>();
}

@Component({
  selector: 'app-breadcrumb',
  imports: [RouterLink],
  template: `
    <nav class="crumb" aria-label="Fil d’Ariane">
      <a [routerLink]="root()">{{ label() }}</a>
      @if (current() && current() !== label()) {
        <span aria-hidden="true">/</span><span aria-current="page">{{ current() }}</span>
      }
    </nav>
  `,
})
export class Breadcrumb {
  readonly label = input.required<string>();
  readonly root = input.required<string>();
  readonly current = input.required<string>();
}
