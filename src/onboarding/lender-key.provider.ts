import { Injectable } from '@nestjs/common';
import { ApiKeyProvider, AuthenticationRegistry } from '@nestjs/authentication';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull } from 'typeorm';
import type { Repository } from 'typeorm';
import { LenderApiKey } from './onboarding.entities.js';

export interface LenderPrincipal {
  lenderId: string;
  keyId: string;
}

@Injectable()
export class LenderKeyProvider extends ApiKeyProvider<LenderPrincipal> {
  constructor(
    @InjectRepository(LenderApiKey)
    private readonly keys: Repository<LenderApiKey>,
    registry: AuthenticationRegistry,
  ) {
    super({ prefix: 'juno', realm: 'juno-lender' });
    registry.registerProvider(this, { order: 0 });
  }

  async findKey(id: string) {
    const key = await this.keys.findOne({
      where: { id, revokedAt: IsNull() },
      select: { id: true, hash: true, lenderId: true, expiresAt: true },
    });
    if (!key) {
      return null;
    }

    return {
      user: { lenderId: key.lenderId, keyId: key.id },
      hash: key.hash,
      expiresAt: key.expiresAt,
    };
  }
}
