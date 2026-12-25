import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import express, { type NextFunction, type Request, type Response } from 'express';

export function configurePreview(app: INestApplication, key: string) {
  const directory = fileURLToPath(
    new URL('../../frontend/dist/frontend/browser/', import.meta.url),
  );
  const index = join(directory, 'index.html');
  if (!existsSync(index) || key.length < 32) throw new Error('Préproduction indisponible.');
  const credentials = Buffer.from('Basic ' + Buffer.from('pilote:' + key).toString('base64'));
  const server = app.getHttpAdapter().getInstance() as express.Express;
  server.set('trust proxy', 1);
  app.use((request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (request.method === 'GET' && request.path === '/api/health') return next();
    const provided = Buffer.from(request.get('authorization') ?? '');
    if (provided.length === credentials.length && timingSafeEqual(provided, credentials)) {
      return next();
    }
    response.setHeader('WWW-Authenticate', 'Basic realm="Prospection Zone Pro", charset="UTF-8"');
    response.status(401).end();
  });
  app.use(express.static(directory, { index: false, redirect: false, cacheControl: false }));
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (
      request.method !== 'GET' ||
      /^\/api(?:\/|$)/i.test(request.path) ||
      !request.accepts('html')
    ) {
      return next();
    }
    response.sendFile(index);
  });
}
