import { DatePipe } from '@angular/common';
import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CrmNotification } from '@prospection/shared';
import { Icon } from '../design/primitives';
import { CrmActions } from './crm-api';
interface Inbox {
  unread: number;
  rows: CrmNotification[];
}
@Component({
  selector: 'pz-crm-bell',
  imports: [RouterLink, DatePipe, Icon],
  styles: [
    `
      :host {
        display: block;
        position: relative;
      }
      summary {
        cursor: pointer;
        list-style: none;
        padding: 0.35rem;
        display: flex;
        gap: 0.3rem;
        align-items: center;
      }
      .panel {
        position: absolute;
        inset-inline-end: 0;
        inset-block-start: 2rem;
        z-index: 20;
        width: min(19rem, calc(100vw - 3.5rem));
        max-height: 24rem;
        overflow: auto;
        padding: 0.8rem;
      }
      ul {
        padding: 0;
        list-style: none;
      }
      li {
        padding: 0.35rem 0;
        border-bottom: 1px solid var(--line);
      }
      .unread {
        font-weight: 700;
      }
      button {
        font: inherit;
      }
    `,
  ],
  template: `
    @if (api.org()) {
      <details #menu>
        <summary
          [attr.aria-label]="'Notifications, ' + inbox().unread + ' non lues'"
          (click)="refresh()"
        >
          <app-icon name="bell" />
          @if (inbox().unread) {
            <span>{{ inbox().unread }}</span>
          }
        </summary>
        <div class="surface panel">
          <strong>Notifications</strong>
          @if (issue()) {
            <p role="alert">{{ issue() }}</p>
          }
          @if (api.canEdit() && inbox().unread) {
            <div>
              <button type="button" class="button secondary" (click)="mark()">
                Tout marquer comme lu
              </button>
            </div>
          }
          <ul>
            @for (item of inbox().rows; track item.id) {
              <li [class.unread]="!item.readAt">
                <a
                  [routerLink]="item.target.split('?')[0]"
                  [queryParams]="target(item.target)"
                  (click)="open(item, menu)"
                  >{{ item.title }}</a
                >
                <div>
                  <small
                    >{{
                      item.kind === 'REMINDER_LATE'
                        ? 'En retard'
                        : item.kind === 'APPOINTMENT'
                          ? 'Rendez-vous à venir'
                          : 'Échéance proche'
                    }}
                    · {{ item.createdAt | date: 'short' }}</small
                  >
                </div>
                @if (api.canEdit() && !item.readAt) {
                  <button class="button secondary" (click)="mark(item.id)">
                    Marquer comme lue
                  </button>
                }
              </li>
            } @empty {
              <li>Aucune notification.</li>
            }
          </ul>
        </div>
      </details>
    }
  `,
})
export class CrmBell extends CrmActions {
  protected readonly inbox = signal<Inbox>({ unread: 0, rows: [] });
  private readonly destroy = inject(DestroyRef);
  constructor() {
    super();
    effect(() => {
      this.api.org();
      this.inbox.set({ unread: 0, rows: [] });
      void this.refresh();
    });
    const timer = setInterval(() => void this.refresh(), 60000);
    this.destroy.onDestroy(() => clearInterval(timer));
  }
  protected refresh() {
    const org = this.api.org();
    if (!org) return Promise.resolve();
    return this.run(async () => {
      const inbox = await this.api.get<Inbox>('notifications');
      if (org === this.api.org()) this.inbox.set(inbox);
    });
  }
  protected mark(id?: string) {
    const org = this.api.org();
    return this.run(async () => {
      const inbox = await this.api.post<Inbox>(
        id ? 'notifications/' + id + '/read' : 'notifications/read',
      );
      if (org === this.api.org()) this.inbox.set(inbox);
    });
  }
  protected target(path: string) {
    return Object.fromEntries(new URLSearchParams(path.split('?')[1]));
  }
  protected open(item: CrmNotification, menu: HTMLDetailsElement) {
    menu.open = false;
    if (this.api.canEdit() && !item.readAt) void this.mark(item.id);
  }
}
