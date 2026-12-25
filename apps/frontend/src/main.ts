import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import frenchLocale from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, TitleStrategy, withInMemoryScrolling } from '@angular/router';
import { routes } from './app/app.routes';
import { SiteTitleStrategy } from './app/design/seo';
import { sessionInterceptor } from './app/session.interceptor';
import { Shell } from './app/shell';

registerLocaleData(frenchLocale);

void bootstrapApplication(Shell, {
  providers: [
    { provide: LOCALE_ID, useValue: 'fr-FR' },
    provideRouter(
      routes,
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'top' }),
    ),
    { provide: TitleStrategy, useClass: SiteTitleStrategy },
    provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
  ],
});
