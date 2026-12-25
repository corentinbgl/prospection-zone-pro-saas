import { ForbiddenException, Injectable } from '@nestjs/common';
import type { UserProfile } from '@prospection/shared';
import { DataSource } from 'typeorm';
import type { UpdateProfileDto } from './auth.dto.js';
import { User } from './identity.entities.js';
import { publicProfile } from './session.service.js';

@Injectable()
export class ProfileService {
  constructor(private readonly database: DataSource) {}

  async update(user: User, dto: UpdateProfileDto): Promise<UserProfile> {
    const { firstName, lastName, phone } = dto;
    if (firstName === undefined && lastName === undefined && phone === undefined) {
      return publicProfile(user);
    }

    return this.database.transaction(async (manager) => {
      const updated = await manager.update(
        User,
        { id: user.id, status: 'ACTIVE' },
        { firstName, lastName, phone },
      );
      if (!updated.affected) throw new ForbiddenException('Le compte est inactif.');
      return publicProfile(await manager.findOneByOrFail(User, { id: user.id }));
    });
  }
}
