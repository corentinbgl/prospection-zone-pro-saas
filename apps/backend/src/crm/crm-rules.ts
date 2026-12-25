import type {
  CallOutcome,
  Channel,
  OpportunityStatus,
  Priority,
  ProspectStatus,
} from '@prospection/shared';

export const prospectLabels: Record<ProspectStatus, string> = {
  NEW: 'Nouveau',
  TO_CONTACT: 'À contacter',
  CONTACTED: 'Contacté',
  NO_ANSWER: 'Sans réponse',
  FOLLOW_UP: 'À relancer',
  INTERESTED: 'Intéressé',
  APPOINTMENT: 'Rendez-vous pris',
  QUOTE: 'Devis envoyé',
  NEGOTIATION: 'Négociation',
  WON: 'Client gagné',
  LOST: 'Client perdu',
  DECLINED: 'Refus',
  DO_NOT_CONTACT: 'Ne plus contacter',
  ARCHIVED: 'Archivé',
};
export const pipeline: ProspectStatus[] = [
  'TO_CONTACT',
  'CONTACTED',
  'INTERESTED',
  'APPOINTMENT',
  'QUOTE',
  'NEGOTIATION',
  'WON',
  'LOST',
];
export const statuses = Object.keys(prospectLabels) as ProspectStatus[];
export const editableStatuses = statuses.filter((status) => status !== 'DO_NOT_CONTACT');
export const phoningStatuses = ['NEW', 'TO_CONTACT', 'NO_ANSWER', 'FOLLOW_UP'];
export const priorities: Priority[] = ['LOW', 'NORMAL', 'HIGH'];
export const channels: Channel[] = ['PHONE', 'EMAIL', 'ALL'];
export const callLabels: Record<CallOutcome, string> = {
  INTERESTED: 'Intéressé',
  ANSWERED: 'Répondu',
  NO_ANSWER: 'Pas de réponse',
  CALL_BACK: 'À rappeler',
  DECLINED: 'Refus',
  APPOINTMENT: 'Rendez-vous pris',
  WRONG_NUMBER: 'Numéro incorrect',
  EXISTING_CUSTOMER: 'Déjà client',
  DO_NOT_CONTACT: 'Ne plus contacter',
};
export const callOutcomes = Object.keys(callLabels) as CallOutcome[];
export const opportunityLabels: Record<OpportunityStatus, string> = {
  DETECTED: 'Détection',
  QUALIFIED: 'Qualification',
  PROPOSAL: 'Proposition',
  QUOTE: 'Devis envoyé',
  NEGOTIATION: 'Négociation',
  WON: 'Gagnée',
  LOST: 'Perdue',
};
export const opportunityStatuses = Object.keys(opportunityLabels) as OpportunityStatus[];
export const outcomeStatus: Partial<Record<CallOutcome, ProspectStatus>> = {
  INTERESTED: 'INTERESTED',
  ANSWERED: 'CONTACTED',
  NO_ANSWER: 'NO_ANSWER',
  CALL_BACK: 'FOLLOW_UP',
  DECLINED: 'DECLINED',
  APPOINTMENT: 'APPOINTMENT',
  EXISTING_CUSTOMER: 'WON',
  WRONG_NUMBER: 'TO_CONTACT',
};
export function canonicalPhone(raw: string) {
  const value = raw
    .replace(/[ .()-]/g, '')
    .replace(/^00/, '+')
    .replace(/^0(?=\d{9}$)/, '+33')
    .replace(/^\+330(?=\d{9}$)/, '+33');
  return value;
}
