import { BadRequestException } from '@nestjs/common';
import type { PlanCode } from '@prospection/shared';
import { adminSections, type AdminSection } from './admin-billing.service.js';
import { planCodes } from './modules.js';
export function allowedAdminSection(value: string): AdminSection {
  const section = adminSections.find((key) => key === value);
  if (!section) throw new BadRequestException('Section administrative invalide.');
  return section;
}
export function allowedPlanCode(value: string): PlanCode {
  const code = planCodes.find((key) => key === value);
  if (!code) throw new BadRequestException('Offre invalide.');
  return code;
}
