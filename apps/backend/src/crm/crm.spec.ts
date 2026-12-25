import { describe, expect, it } from '@jest/globals';
import { appointmentEnd } from './calendar.service.js';
import { canonicalPhone, outcomeStatus } from './crm-rules.js';
import { parseCsv, importFile } from './import-file.js';

describe('Règles commerciales', () => {
  it('identifie le même numéro français sous les formes nationale et internationale', () => {
    expect(canonicalPhone('01 23 45 67 89')).toBe('+33123456789');
    expect(canonicalPhone('0033 (1) 23-45.67 89')).toBe('+33123456789');
  });
  it('distingue un refus d’une opposition confirmée', () => {
    expect(outcomeStatus.DECLINED).toBe('DECLINED');
    expect(outcomeStatus.DO_NOT_CONTACT).toBeUndefined();
  });
  it('calcule les durées sur des instants pendant les deux changements d’heure à Paris', () => {
    const spring = '2026-03-29T01:45:00+01:00';
    expect(appointmentEnd(spring, undefined, 30)).toBe('2026-03-29T01:15:00.000Z');
    expect(appointmentEnd('2026-10-25T02:25:00+02:00', '2026-10-25T02:15:00+01:00', 30)).toBe(
      '2026-10-25T01:15:00.000Z',
    );
    expect(() => appointmentEnd(spring, '2026-03-29T00:00:00+01:00', 30)).toThrow();
  });
});
describe('Fichiers CRM', () => {
  it('lit le BOM, les cellules multilignes et les guillemets échappés', () => {
    expect(parseCsv('\uFEFFSIRET;Note\r\n01234567890123;"Un ""nom""\nune note"')).toEqual([
      ['SIRET', 'Note'],
      ['01234567890123', 'Un "nom"\nune note'],
    ]);
  });
  it('refuse un format non pris en charge et un CSV incomplet', async () => {
    expect(() => parseCsv('SIRET;Titre\n123;"incomplet')).toThrow();
    await expect(
      importFile('export.xlsm', Buffer.from('texte').toString('base64')),
    ).rejects.toThrow();
  });
});
