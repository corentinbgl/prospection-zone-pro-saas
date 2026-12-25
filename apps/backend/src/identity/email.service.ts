import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { AuthTokenPurpose } from './identity.entities.js';
import { AuthConfig } from './security.js';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transport?: ReturnType<typeof nodemailer.createTransport>;
  private readonly brevoKey?: string;
  private readonly sender: string;

  constructor(private readonly config: AuthConfig) {
    if (config.secure && process.env.BREVO_API_KEY) {
      this.brevoKey = process.env.BREVO_API_KEY.trim();
      this.sender = process.env.BREVO_SENDER?.trim() ?? '';
      if (!this.brevoKey || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.sender))
        throw new Error('Configurez une adresse expéditrice vérifiée pour Brevo.');
      return;
    }
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    const port = Number(process.env.SMTP_PORT ?? 587);
    this.sender = this.config.secure
      ? (process.env.SMTP_FROM ?? '')
      : 'Prospection Zone Pro <contact@prospection.invalid>';
    if (
      this.config.secure &&
      (!host ||
        !user ||
        !pass ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.sender) ||
        ![465, 587].includes(port))
    ) {
      throw new Error(
        'Configurez le SMTP transactionnel en production avec une adresse d’expédition vérifiée.',
      );
    }
    this.transport = nodemailer.createTransport({
      host: config.secure ? host : '127.0.0.1',
      port: config.secure ? port : config.smtpPort,
      secure: config.secure && port === 465,
      requireTLS: config.secure && port === 587,
      ignoreTLS: !config.secure,
      auth: config.secure ? { user, pass } : undefined,
      connectionTimeout: 2500,
      greetingTimeout: 2500,
      socketTimeout: 4000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    });
  }

  async sendAction(email: string, purpose: AuthTokenPurpose, token: string): Promise<void> {
    const verification = purpose === 'VERIFY_EMAIL';
    const url = new URL(
      verification ? '/verification-email' : '/reinitialisation-mot-de-passe',
      this.config.origin,
    );
    url.hash = new URLSearchParams({ token }).toString();
    const subject = verification
      ? 'Vérifiez votre adresse email'
      : 'Réinitialisez votre mot de passe';
    const text = `${subject}\n\n${url.href}\n\nSi vous n’avez pas demandé cette action, ignorez ce message.`;
    try {
      if (this.brevoKey) {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(7000),
          headers: { 'api-key': this.brevoKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            sender: { name: 'Prospection Zone Pro', email: this.sender },
            to: [{ email }],
            subject,
            textContent: text,
          }),
        });
        if (!response.ok) throw new Error('Envoi refusé.');
        return;
      }
      if (!this.transport) throw new Error('Transport indisponible.');
      await this.transport.sendMail({
        from: this.sender,
        to: { name: '', address: email },
        subject,
        text,
      });
    } catch {
      this.logger.warn('Le transport n’a pas accepté le message transactionnel.');
    }
  }
}
