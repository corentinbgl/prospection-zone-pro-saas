import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import type { HealthResponse } from '@prospection/shared';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

type ConnectionState = 'loading' | 'connected' | 'database-down' | 'unreachable';

@Component({
  selector: 'app-health-page',
  standalone: true,
  imports: [MatButtonModule, MatCardModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly refresh = new Subject<void>();
  protected readonly connection = signal<ConnectionState>('loading');

  constructor() {
    this.refresh
      .pipe(
        switchMap(() =>
          this.http.get<HealthResponse>('/api/health', { timeout: 5000 }).pipe(
            map((response): ConnectionState =>
              response.status === 'ok' ? 'connected' : 'database-down',
            ),
            catchError((error: unknown) =>
              of<ConnectionState>(
                error instanceof HttpErrorResponse &&
                  error.status === 503 &&
                  error.error?.database === 'down'
                  ? 'database-down'
                  : 'unreachable',
              ),
            ),
            startWith('loading' as const),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.connection.set(state));
  }

  ngOnInit(): void {
    this.checkConnection();
  }

  protected checkConnection(): void {
    this.refresh.next();
  }
}
