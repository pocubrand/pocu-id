import 'server-only';

// src/lib/db.ts
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from '../prisma/contract';
import contractJson from '../prisma/contract.json' with { type: 'json' };

const contract = contractFromJson<Contract>(contractJson);

function createDb() {
  return postgres({
    contract,
    url: process.env.DATABASE_URL!,
  });
}

type DbClient = ReturnType<typeof createDb>;

const globalForPrisma = globalThis as unknown as {
  db: DbClient | undefined;
};

export const db: DbClient = globalForPrisma.db ?? createDb();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.db = db;
}
