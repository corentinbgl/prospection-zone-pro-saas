import 'reflect-metadata';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  type INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import Stripe from 'stripe';
import { QueryFailedError } from 'typeorm';
import { AppModule } from './app.module.js';
import { AuthConfig } from './identity/security.js';
import { configurePreview } from './preview-access.js';

@Catch(QueryFailedError)
class DatabaseExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DatabaseExceptionFilter.name);

  catch(_error: QueryFailedError, host: ArgumentsHost): void {
    this.logger.error('Une opération PostgreSQL a échoué.');
    host.switchToHttp().getResponse<Response>().status(500).json({
      statusCode: 500,
      message: 'Une erreur interne est survenue.',
    });
  }
}
@Catch(Stripe.errors.StripeError)
class StripeExceptionFilter implements ExceptionFilter {
  catch(error: Stripe.errors.StripeError, host: ArgumentsHost) {
    const status = error.statusCode === 402 ? 402 : 502;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({
        statusCode: status,
        message:
          status === 402
            ? 'Le paiement demande une action dans Stripe.'
            : 'L’opération Stripe de test est momentanément indisponible.',
      });
  }
}

export async function createApplication(preview?: { key: string }): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const config = app.get(AuthConfig);
  if (preview) configurePreview(app, preview.key);
  app.use('/api/billing/stripe/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  app.use(
    [
      '/api/crm/import/preview',
      '/api/crm/import/commit',
      '/api/crm/import/analyze',
      '/api/crm/import/jobs',
    ],
    express.json({ limit: '3mb' }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.setGlobalPrefix('api');
  app.use('/api', (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.enableCors({
    origin: config.origin,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalFilters(new DatabaseExceptionFilter(), new StripeExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
    }),
  );

  if (preview) return app;
  const swagger = new DocumentBuilder()
    .setTitle('Prospection Zone Pro SaaS')
    .setDescription(
      'API REST. Les écritures requièrent un cookie CSRF, son en-tête associé et l’origine de l’application.',
    )
    .setVersion('0.2.0')
    .addCookieAuth(config.sessionCookie, { type: 'apiKey', in: 'cookie' }, 'session')
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, swagger));
  return app;
}
