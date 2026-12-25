export interface RoutePoint {
  lat: number;
  lon: number;
}
export interface RouteAddress extends RoutePoint {
  label: string;
}
export interface RouteDay {
  start: RouteAddress;
  end?: RouteAddress;
  returns: boolean;
  startTime: string;
  endTime: string;
  visitMinutes: number;
  breakStart: string;
  breakLatest: string;
  breakMinutes: number;
  marginMinutes: number;
  timezone: string;
}
export interface RouteCandidateOverride {
  id: string;
  address?: RouteAddress;
  minutes?: number;
  locked?: boolean;
}
export interface RouteInput extends RouteDay {
  name: string;
  date: string;
  listIds: string[];
  prospectIds: string[];
  appointmentIds: string[];
  exclusions: string[];
  overrides: RouteCandidateOverride[];
  maxVisits: number;
  avoidTolls: boolean;
}
export type RouteStatus =
  'DRAFT' | 'PLANNED' | 'ACTIVE' | 'PAUSED' | 'FINISHED' | 'CANCELLED' | 'ARCHIVED';
export type RouteVisitOutcome =
  | 'VISITED'
  | 'INTERESTED'
  | 'ABSENT'
  | 'FOLLOW_UP'
  | 'DECLINED'
  | 'APPOINTMENT'
  | 'CUSTOMER'
  | 'CLOSED'
  | 'WRONG_ADDRESS'
  | 'DO_NOT_CONTACT'
  | 'POSTPONED';
export const routeVisitLabels: Record<RouteVisitOutcome, string> = {
  VISITED: 'Visite réalisée',
  INTERESTED: 'Intéressé',
  ABSENT: 'Interlocuteur absent',
  FOLLOW_UP: 'À revoir',
  DECLINED: 'Refus',
  APPOINTMENT: 'Rendez-vous pris',
  CUSTOMER: 'Déjà client',
  CLOSED: 'Entreprise fermée',
  WRONG_ADDRESS: 'Adresse incorrecte',
  DO_NOT_CONTACT: 'Ne plus contacter',
  POSTPONED: 'Visite reportée',
};
export interface RouteStop {
  id: string;
  type: 'START' | 'VISIT' | 'APPOINTMENT' | 'BREAK' | 'END';
  prospectId?: string;
  appointmentId?: string;
  label: string;
  address?: RouteAddress;
  arrival: string;
  departure: string;
  meters: number;
  driveSeconds: number;
  fixed?: string;
  status?: 'DONE' | 'POSTPONED';
  outcome?: RouteVisitOutcome;
  actualArrival?: string;
  actualDeparture?: string;
  reminderId?: string;
  linkedAppointmentId?: string;
  opportunityId?: string;
}
export interface RouteRejection {
  id: string;
  label: string;
  reason: string;
  address?: RouteAddress;
}
export interface RouteTotals {
  meters: number;
  driveSeconds: number;
  visitSeconds: number;
  breakSeconds: number;
  waitSeconds: number;
  marginSeconds: number;
}
export interface RoutePlan {
  stops: RouteStop[];
  rejected: RouteRejection[];
  totals: RouteTotals;
  reference: Pick<RouteTotals, 'meters' | 'driveSeconds'> | null;
  geometry: RoutePoint[] | null;
  provider: string;
}
export interface RouteSummary {
  id: string;
  name: string;
  date: string;
  status: RouteStatus;
  planned: number;
  done: number;
  postponed: number;
  meters: number | null;
  driveSeconds: number | null;
  version: number;
}
export interface RouteDetail extends RouteSummary {
  startedAt: string | null;
  finishedAt: string | null;
  input: RouteInput;
  plan: RoutePlan | null;
  recalculations: number;
  includedRecalculations: number;
  job: RouteJob | null;
}
export interface RouteJob {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
  progress: number;
  message: string | null;
}
