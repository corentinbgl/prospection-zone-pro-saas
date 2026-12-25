import type {
  RouteDay,
  RouteInput,
  RouteJob,
  RoutePlan,
  RouteStatus,
  RouteStop,
} from '@prospection/shared';
import { EntitySchema } from 'typeorm';

export const RoutePreferencesEntity = new EntitySchema<{
  organizationId: string;
  userId: string;
  settings: RouteDay;
  updatedAt: Date;
}>({
  name: 'RoutePreferences',
  tableName: 'route_preferences',
  columns: {
    organizationId: { name: 'organization_id', type: 'uuid', primary: true },
    userId: { name: 'user_id', type: 'uuid', primary: true },
    settings: { type: 'jsonb' },
    updatedAt: { name: 'updated_at', type: 'timestamptz' },
  },
});
export const RouteEntity = new EntitySchema<{
  id: string;
  organizationId: string;
  creatorId: string | null;
  assigneeId: string | null;
  sourceList: string | null;
  name: string;
  date: string;
  input: RouteInput;
  plan: RoutePlan | null;
  status: RouteStatus;
  version: number;
  recalculations: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  calculatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>({
  name: 'CommercialRoute',
  tableName: 'routes',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    organizationId: { name: 'organization_id', type: 'uuid' },
    creatorId: { name: 'creator_id', type: 'uuid', nullable: true },
    assigneeId: { name: 'assignee_id', type: 'uuid', nullable: true },
    sourceList: { name: 'source_list', type: 'uuid', nullable: true },
    name: { type: 'varchar', length: 120 },
    date: { name: 'route_date', type: 'date' },
    input: { type: 'jsonb' },
    plan: { type: 'jsonb', nullable: true },
    status: { type: 'text' },
    version: { type: 'int' },
    recalculations: { type: 'int' },
    startedAt: { name: 'started_at', type: 'timestamptz', nullable: true },
    finishedAt: { name: 'finished_at', type: 'timestamptz', nullable: true },
    calculatedAt: { name: 'calculated_at', type: 'timestamptz', nullable: true },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    updatedAt: { name: 'updated_at', type: 'timestamptz' },
  },
});
export const RouteStopEntity = new EntitySchema<{
  organizationId: string;
  routeId: string;
  stopId: string;
  position: number;
  payload: RouteStop;
  prospectId: string | null;
  appointmentId: string | null;
}>({
  name: 'RouteStop',
  tableName: 'route_stops',
  columns: {
    organizationId: { name: 'organization_id', type: 'uuid', primary: true },
    routeId: { name: 'route_id', type: 'uuid', primary: true },
    stopId: { name: 'stop_id', type: 'text', primary: true },
    position: { type: 'int' },
    payload: { type: 'jsonb' },
    prospectId: { name: 'prospect_id', type: 'uuid', nullable: true },
    appointmentId: { name: 'appointment_id', type: 'uuid', nullable: true },
  },
});
export const RouteVersionEntity = new EntitySchema<{
  organizationId: string;
  routeId: string;
  version: number;
  input: RouteInput;
  plan: RoutePlan;
  createdAt: Date;
}>({
  name: 'RouteVersion',
  tableName: 'route_versions',
  columns: {
    organizationId: { name: 'organization_id', type: 'uuid', primary: true },
    routeId: { name: 'route_id', type: 'uuid', primary: true },
    version: { type: 'int', primary: true },
    input: { type: 'jsonb' },
    plan: { type: 'jsonb' },
    createdAt: { name: 'created_at', type: 'timestamptz' },
  },
});
export const RouteJobEntity = new EntitySchema<
  RouteJob & {
    organizationId: string;
    routeId: string;
    userId: string;
    requestId: string;
    parameters: object;
    requestedVersion: number;
    attempts: number;
    providerCalls: number;
    cacheHits: number;
    createdAt: Date;
    startedAt: Date | null;
    endedAt: Date | null;
  }
>({
  name: 'RouteJob',
  tableName: 'route_jobs',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    organizationId: { name: 'organization_id', type: 'uuid' },
    routeId: { name: 'route_id', type: 'uuid' },
    userId: { name: 'user_id', type: 'uuid' },
    requestId: { name: 'request_id', type: 'uuid' },
    parameters: { type: 'jsonb' },
    requestedVersion: { name: 'requested_version', type: 'int' },
    status: { type: 'text' },
    progress: { type: 'int' },
    message: { type: 'varchar', length: 400, nullable: true },
    attempts: { type: 'int' },
    providerCalls: { name: 'provider_calls', type: 'int' },
    cacheHits: { name: 'cache_hits', type: 'int' },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    startedAt: { name: 'started_at', type: 'timestamptz', nullable: true },
    endedAt: { name: 'ended_at', type: 'timestamptz', nullable: true },
  },
});
export const routeEntities = [
  RoutePreferencesEntity,
  RouteEntity,
  RouteStopEntity,
  RouteVersionEntity,
  RouteJobEntity,
];
