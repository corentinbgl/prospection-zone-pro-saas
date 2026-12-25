import { argon2, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Reflector } from '@nestjs/core';

export const SignedWebhook = Reflector.createDecorator<boolean>();

export const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
const csrfCookie = 'XSRF-TOKEN';
const opaquePattern = /^[A-Za-z0-9_-]{43}$/;
const argonParams = { parallelism: 1, tagLength: 32, memory: 19_456, passes: 2 } as const;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function opaqueSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function derive(password: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { ...argonParams, message: password, nonce }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derive(password, nonce);
  const phcBase64 = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${phcBase64(nonce)}$${phcBase64(key)}`;
}

export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
  const match = hash?.match(
    /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/_-]{22})\$([A-Za-z0-9+/_-]{43})$/,
  );
  const key = await derive(password, match ? Buffer.from(match[1], 'base64') : Buffer.alloc(16, 1));
  return Boolean(match && timingSafeEqual(key, Buffer.from(match[2], 'base64')));
}

@Injectable()
export class AuthConfig {
  readonly secure = process.env.NODE_ENV === 'production';
  readonly origin: string;
  readonly sessionCookie: string;
  readonly smtpPort: number;

  constructor() {
    const configured = process.env.APP_ORIGIN ?? (this.secure ? '' : 'http://127.0.0.1:4200');
    if (!URL.canParse(configured)) {
      throw new Error('APP_ORIGIN doit être une origine web exacte, en HTTPS en production.');
    }
    const url = new URL(configured);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      configured !== url.origin ||
      (this.secure && url.protocol !== 'https:')
    ) {
      throw new Error('APP_ORIGIN doit être une origine web exacte, en HTTPS en production.');
    }
    this.origin = url.origin;
    this.sessionCookie = this.secure ? '__Host-pz_session' : 'pz_session';
    this.smtpPort = Number(process.env.MAILPIT_SMTP_PORT ?? '1025');
    if (!Number.isInteger(this.smtpPort) || this.smtpPort < 1 || this.smtpPort > 65535) {
      throw new Error('MAILPIT_SMTP_PORT invalide.');
    }
  }

  private readCookie(request: Request, name: string): string | undefined {
    const candidates = request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${name}=`));
    const value = candidates?.length === 1 ? candidates[0].slice(name.length + 1) : undefined;
    return value && opaquePattern.test(value) ? value : undefined;
  }

  readSession(request: Request): string | undefined {
    return this.readCookie(request, this.sessionCookie);
  }

  private sessionCsrf(sessionSecret: string): string {
    return createHmac('sha256', sessionSecret).update('prospection-xsrf-v1').digest('base64url');
  }

  private writeCsrf(response: Response, token: string): void {
    response.cookie(csrfCookie, token, {
      path: '/',
      sameSite: 'lax',
      secure: this.secure,
      maxAge: sessionLifetime,
    });
  }

  issueCsrf(request: Request, response: Response): void {
    const sessionSecret = this.readSession(request);
    const token = sessionSecret
      ? this.sessionCsrf(sessionSecret)
      : (this.readCookie(request, csrfCookie) ?? opaqueSecret());
    this.writeCsrf(response, token);
  }

  writeSession(response: Response, secret: string): void {
    response.cookie(this.sessionCookie, secret, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.secure,
      maxAge: sessionLifetime,
    });
    this.writeCsrf(response, this.sessionCsrf(secret));
  }

  clearSession(response: Response): void {
    response.clearCookie(this.sessionCookie, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.secure,
    });
    this.writeCsrf(response, opaqueSecret());
  }

  assertCsrf(request: Request): void {
    const header = request.get('x-xsrf-token');
    const cookie = this.readCookie(request, csrfCookie);
    const session = this.readSession(request);
    const equal = (a: string, b: string): boolean =>
      timingSafeEqual(Buffer.from(a), Buffer.from(b));
    if (
      request.get('origin') !== this.origin ||
      !header ||
      !opaquePattern.test(header) ||
      !cookie ||
      !equal(header, cookie) ||
      (session && !equal(header, this.sessionCsrf(session)))
    ) {
      throw new ForbiddenException('Vérification de sécurité de la requête échouée.');
    }
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly config: AuthConfig,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.get(SignedWebhook, context.getHandler())) return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) this.config.assertCsrf(request);
    return true;
  }
}
