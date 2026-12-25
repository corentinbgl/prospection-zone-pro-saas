import { setTimeout } from 'node:timers/promises';
import { testEnvironment } from './test-environment.js';

export const verificationSubject = 'Vérifiez votre adresse email';
export const resetSubject = 'Réinitialisez votre mot de passe';
interface MailSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

export async function captureLink(
  email: string,
  subject: string,
  differentFrom?: string,
): Promise<URL> {
  const { mailpitOrigin, appOrigin } = testEnvironment();
  const search = new URL('/api/v1/search', mailpitOrigin);
  search.searchParams.set('query', `to:${email}`);

  for (let attempt = 0; attempt < 30; attempt++) {
    const inbox = await fetch(search, { signal: AbortSignal.timeout(2000) });
    if (!inbox.ok) throw new Error('La boîte Mailpit de test est inaccessible.');
    const { messages } = (await inbox.json()) as { messages: MailSummary[] | null };
    for (const mail of messages ?? []) {
      if (mail.Subject !== subject || !mail.To.some((recipient) => recipient.Address === email))
        continue;
      const response = await fetch(new URL(`/api/v1/message/${mail.ID}`, mailpitOrigin), {
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) continue;
      const { Text } = (await response.json()) as { Text: string };
      const link = Text.match(/https?:\/\/[^\s]+#token=[A-Za-z0-9_-]{43}/)?.[0];
      if (!link || link === differentFrom) continue;
      const url = new URL(link);
      if (url.origin !== appOrigin)
        throw new Error('Le lien Mailpit doit cibler le frontend de test.');
      return url;
    }
    await setTimeout(100);
  }
  throw new Error('Le message transactionnel attendu est absent de Mailpit.');
}

export function linkToken(url: URL): string {
  const token = new URLSearchParams(url.hash.slice(1)).get('token');
  if (!token) throw new Error('Le lien de test ne contient pas de jeton.');
  return token;
}
