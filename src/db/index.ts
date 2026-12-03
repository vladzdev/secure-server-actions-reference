import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as authSchema from '@/db/auth-schema';
import * as appSchema from '@/db/schema';

const globalForPg = globalThis as typeof globalThis & {
  postgresPool?: Pool;
};

const pool = globalForPg.postgresPool ?? new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  application_name: 'server-actions-reference',
});

if (process.env.NODE_ENV !== 'production') {
  globalForPg.postgresPool = pool;
}

export const db = drizzle(pool, {
  schema: { ...authSchema, ...appSchema },
});
