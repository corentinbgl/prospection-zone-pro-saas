import type {
  PublicCompany,
  PublicEstablishment,
  SearchCriteria,
  SearchStatus,
} from '@prospection/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('companies')
export class CompanyEntity {
  @PrimaryColumn({ type: 'varchar', length: 9 }) declare siren: string;
  @Column({ type: 'jsonb' }) declare profile: PublicCompany;
  @Column({ name: 'created_on', type: 'date', nullable: true }) declare createdOn: string | null;
  @Column({ type: 'char', length: 1 }) declare diffusion: string;
  @Column({ type: 'varchar', length: 60 }) declare source: string;
  @Column({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
  @Column({ name: 'valid_until', type: 'timestamptz' }) declare validUntil: Date;
}

@Entity('establishments')
export class EstablishmentEntity {
  @PrimaryColumn({ type: 'varchar', length: 14 }) declare siret: string;
  @Column({ type: 'varchar', length: 9 }) declare siren: string;
  @Column({ type: 'jsonb' }) declare profile: PublicEstablishment;
  @Column({ name: 'commune_code', type: 'varchar', length: 5, nullable: true })
  declare communeCode: string | null;
  @Column({ type: 'varchar', length: 3, nullable: true }) declare department: string | null;
  @Column({ type: 'geometry', spatialFeatureType: 'Point', srid: 4326, nullable: true })
  declare location: { type: 'Point'; coordinates: [number, number] } | null;
  @Column({ type: 'char', length: 1 }) declare diffusion: string;
  @Column({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
  @Column({ name: 'valid_until', type: 'timestamptz' }) declare validUntil: Date;
}

@Entity('company_officers')
export class CompanyOfficerEntity {
  @PrimaryColumn({ type: 'varchar', length: 9 }) declare siren: string;
  @PrimaryColumn({ type: 'int' }) declare position: number;
  @Column({ name: 'first_name', type: 'varchar', length: 150, nullable: true }) declare firstName:
    string | null;
  @Column({ name: 'last_name', type: 'varchar', length: 200 }) declare lastName: string;
  @Column({ type: 'varchar', length: 200, nullable: true }) declare role: string | null;
  @Column({ type: 'varchar', length: 60 }) declare source: string;
  @Column({ name: 'updated_at', type: 'timestamptz' }) declare updatedAt: Date;
}

@Entity('search_jobs')
export class SearchJobEntity {
  @PrimaryColumn({ type: 'uuid' }) declare id: string;
  @Column({ name: 'organization_id', type: 'uuid', nullable: true }) declare organizationId:
    string | null;
  @Column({ name: 'user_id', type: 'uuid', nullable: true }) declare userId: string | null;
  @Column({ name: 'background_commune', type: 'varchar', length: 5, nullable: true })
  declare backgroundCommune: string | null;
  @Column({ name: 'snapshot_at', type: 'timestamptz', nullable: true })
  declare snapshotAt: Date | null;
  @Column({ type: 'jsonb' }) declare criteria: SearchCriteria;
  @Column({ type: 'varchar', length: 16 }) declare status: SearchStatus;
  @Column({ name: 'created_at', type: 'timestamptz' }) declare createdAt: Date;
}

@Entity('search_results')
export class SearchResultEntity {
  @Column({ type: 'boolean', default: false }) declare provisional: boolean;
  @PrimaryColumn({ name: 'job_id', type: 'uuid' }) declare jobId: string;
  @PrimaryColumn({ type: 'varchar', length: 14 }) declare siret: string;
  @Column({ name: 'distance_km', type: 'double precision', nullable: true }) declare distanceKm:
    number | null;
  @Column({ name: 'discovered_at', type: 'timestamptz' }) declare discoveredAt: Date;
}

@Entity('provider_cache')
export class ProviderCacheEntity {
  @PrimaryColumn({ name: 'cache_key', type: 'char', length: 64 }) declare key: string;
  @Column({ type: 'text', array: true }) declare sirets: string[];
  @Column({ name: 'page_info', type: 'jsonb' }) declare pageInfo: object;
  @Column({ name: 'expires_at', type: 'timestamptz' }) declare expiresAt: Date;
}

export const searchEntities = [
  CompanyEntity,
  EstablishmentEntity,
  CompanyOfficerEntity,
  SearchJobEntity,
  SearchResultEntity,
  ProviderCacheEntity,
];
