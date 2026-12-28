import { createHash } from 'node:crypto';
import type { SearchCriteria } from '@prospection/shared';
import type { PageInfo } from './data-providers/normalize-business.js';

export const strategy = 3;
export const resultWindow = 10000;
export const primarySize = 25;
const branchPageLimit = 1000;
export const budgetReason =
  'Le budget de traitement de ce passage est atteint. Vous pouvez continuer la recherche.';
export const providerWindowReason =
  'Le fournisseur limite la recherche à 10 000 unités légales par périmètre.';
export const unavailableBranches =
  'Le fournisseur n’a pas rendu accessibles toutes les tranches d’établissements associés.';
export const unstablePages = 'Le fournisseur a interrompu la pagination avant le total annoncé.';

export function providerPageKey(url: URL, criteria: SearchCriteria) {
  const canonical = JSON.stringify([strategy, url.href, criteria], (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
  return createHash('sha256').update(canonical).digest('hex');
}

export function branchSignature(sirets: string[]) {
  return createHash('sha256')
    .update([...sirets].sort().join(','))
    .digest('hex');
}

export interface PageCursor {
  scope: number;
  page: number;
  branch: number;
  signatures: string[];
}

export function nextCursor(cursor: PageCursor, info: PageInfo, signature: string) {
  const { scope, page, branch } = cursor;
  const repeated = cursor.signatures.includes(signature);
  const moreBranches = info.truncated && info.rawCompanies > 0;
  if (moreBranches && branch < branchPageLimit && !repeated) {
    return {
      cursor: { scope, page, branch: branch + 1, signatures: [...cursor.signatures, signature] },
      doneScope: false,
      reasons: [],
      pages: info.totalPages,
    };
  }
  const reason =
    repeated || moreBranches || (branch > 1 && info.rawCompanies === 0)
      ? unavailableBranches
      : null;
  const providerCapped = info.totalResults !== null && info.totalResults >= resultWindow;
  const max = resultWindow / primarySize;
  const pages = info.totalPages === null ? null : Math.min(info.totalPages, max);
  const earlyEmpty = branch === 1 && info.rawCompanies === 0 && pages !== null && page < pages;
  const doneScope =
    page >= max ||
    earlyEmpty ||
    (branch === 1 && info.rawCompanies < primarySize && (pages === null || page >= pages));
  const coverage = earlyEmpty
    ? unstablePages
    : doneScope &&
        (providerCapped || (page >= max && (pages === null || info.rawCompanies >= primarySize)))
      ? providerWindowReason
      : null;
  return {
    cursor: doneScope
      ? { scope: scope + 1, page: 1, branch: 1, signatures: [] }
      : { scope, page: page + 1, branch: 1, signatures: [] },
    doneScope,
    reasons: [reason, coverage].filter((item) => item !== null),
    pages,
  };
}
