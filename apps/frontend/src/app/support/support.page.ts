import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { TicketStatus } from '@prospection/shared';
import { PageHeader, StatusBadge } from '../design/primitives';
import { SupportStore } from './support.store';

@Component({
  imports: [DatePipe, FormsModule, RouterLink, PageHeader, StatusBadge],
  providers: [SupportStore],
  templateUrl: './support.page.html',
  styleUrl: './support.page.scss',
})
export class SupportPage {
  protected readonly support = inject(SupportStore);
  protected readonly labels: Record<TicketStatus, string> = {
    OPEN: 'À traiter',
    ANSWERED: 'Répondu',
    CLOSED: 'Fermé',
  };
}
