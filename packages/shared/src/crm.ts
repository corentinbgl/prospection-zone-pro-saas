import type { BusinessResult } from './search.js';

export type ProspectStatus =
  | 'NEW'
  | 'TO_CONTACT'
  | 'CONTACTED'
  | 'NO_ANSWER'
  | 'FOLLOW_UP'
  | 'INTERESTED'
  | 'APPOINTMENT'
  | 'QUOTE'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST'
  | 'DECLINED'
  | 'DO_NOT_CONTACT'
  | 'ARCHIVED';
export type Priority = 'LOW' | 'NORMAL' | 'HIGH';
export type Channel = 'PHONE' | 'EMAIL' | 'ALL';
export type CallOutcome =
  | 'INTERESTED'
  | 'ANSWERED'
  | 'NO_ANSWER'
  | 'CALL_BACK'
  | 'DECLINED'
  | 'APPOINTMENT'
  | 'WRONG_NUMBER'
  | 'EXISTING_CUSTOMER'
  | 'DO_NOT_CONTACT';
export type AppointmentStatus = 'SCHEDULED' | 'DONE' | 'NO_SHOW' | 'CANCELLED';
export type ReminderStatus = 'OPEN' | 'DONE' | 'CANCELLED';
export type OpportunityStatus =
  'DETECTED' | 'QUALIFIED' | 'PROPOSAL' | 'QUOTE' | 'NEGOTIATION' | 'WON' | 'LOST';
export interface Prospect {
  id: string;
  siret: string;
  name: string | null;
  town: string | null;
  address: string | null;
  naf: string | null;
  workforce: string | null;
  status: ProspectStatus;
  priority: Priority;
  source: string;
  assigneeId: string | null;
  addedAt: string;
  lastContact: string | null;
  nextAction: string | null;
  archivedAt: string | null;
  lists: CrmList[];
  publicAvailable: boolean;
  phoneBlocked: boolean;
  emailBlocked: boolean;
}
export interface CrmList {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  size: number;
  remaining?: number;
  contacted?: number;
  reminders?: number;
  appointments?: number;
}
export interface CrmContact {
  id: string;
  firstName: string | null;
  lastName: string | null;
  jobTitle: string | null;
  phone: string | null;
  email: string | null;
  primary: boolean;
  source: string;
  verifiedOn: string | null;
  status: 'ACTIVE' | 'WRONG_NUMBER' | 'INACTIVE';
  phoneBlocked: boolean;
  emailBlocked: boolean;
}
export interface CrmNote {
  id: string;
  authorId: string;
  author: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}
export interface CrmActivity {
  id: string;
  prospectId: string;
  kind: string;
  author: string;
  happenedAt: string;
  details: Record<string, string>;
}
export interface CrmAppointment {
  id: string;
  prospectId: string;
  prospectName: string | null;
  contactId: string | null;
  assigneeId: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  type: 'MEETING' | 'VISIT';
  status: AppointmentStatus;
  address: string | null;
  notes: string | null;
}
export interface CrmReminder {
  id: string;
  prospectId: string | null;
  prospectName: string | null;
  contactId: string | null;
  contactName: string | null;
  assigneeId: string;
  title: string;
  description: string | null;
  dueAt: string;
  kind: 'PHONE' | 'EMAIL' | 'TASK';
  priority: Priority;
  status: ReminderStatus;
  completedAt: string | null;
  lastContact: string | null;
  phone: string | null;
}
export interface CrmOpportunity {
  id: string;
  prospectId: string;
  assigneeId: string;
  title: string;
  product: string | null;
  estimate: number | null;
  finalAmount: number | null;
  currency: 'EUR';
  status: OpportunityStatus;
  expectedOn: string | null;
  signedOn: string | null;
  lossReason: string | null;
  notes: string | null;
}
export interface ProspectRecord {
  prospect: Prospect;
  business: BusinessResult | null;
  contacts: CrmContact[];
  notes: CrmNote[];
  activity: CrmActivity[];
  opportunities: CrmOpportunity[];
  appointments: CrmAppointment[];
  reminders: CrmReminder[];
}
export interface CrmPage {
  rows: Prospect[];
  total: number;
  page: number;
  size: number;
  counts: Partial<Record<ProspectStatus, number>>;
}
export interface CrmBatch {
  created: number;
  existing: number;
  linked: number;
  excluded: number;
  errors: string[];
}
export interface CrmSession {
  id: string;
  ownerId: string;
  status: 'ACTIVE' | 'PAUSED' | 'FINISHED';
  startedAt: string;
  endedAt: string | null;
  pending: number;
  done: number;
  skipped: number;
  total: number;
  withoutPhone: number;
  listIds: string[];
  calls?: number;
  current: { itemId: string; prospectId: string } | null;
  processed: { id: string; prospectId: string; name: string | null; outcome: string | null }[];
}
export interface CrmNotification {
  id: string;
  kind: string;
  title: string;
  target: string;
  createdAt: string;
  readAt: string | null;
}
export interface CrmDashboard {
  active: number;
  toContact: number;
  callsToday: number;
  callsWeek: number;
  appointmentsToday: number;
  overdue: number;
  opportunitiesOpen: number;
  won: number;
  wonAmount: number;
  appointments: CrmAppointment[];
  reminders: CrmReminder[];
  recent: CrmActivity[];
}
export type ImportField =
  | 'name'
  | 'siret'
  | 'siren'
  | 'address'
  | 'town'
  | 'postcode'
  | 'officer'
  | 'contact'
  | 'phone'
  | 'email'
  | 'note'
  | 'status';
export type ImportMapping = Partial<Record<ImportField, number>>;
export interface ImportCandidate {
  siret: string;
  name: string;
  address: string | null;
  town: string | null;
}
export interface ImportIssue {
  line: number;
  values: Partial<Record<ImportField, string>>;
  reason: string;
  candidates?: ImportCandidate[];
  excluded?: boolean;
  ignored?: boolean;
}
export interface ImportAnalysis {
  headers: string[];
  mapping: ImportMapping;
  total: number;
  ready: number;
  duplicates: number;
  check: number;
  automatic: number;
}
export interface CrmImportJob {
  id: string;
  name: string;
  listId: string | null;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'PAUSED_QUOTA';
  total: number;
  processed: number;
  created: number;
  existing: number;
  linked: number;
  duplicates: number;
  excluded: number;
  issues: ImportIssue[];
  error: string | null;
}
