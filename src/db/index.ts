import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as authSchema from '@/db/auth-schema';
import * as appSchema from '@/db/schema';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  application_name: 'server-actions-reference',
});

export const db = drizzle(pool, {
  schema: { ...authSchema, ...appSchema },
});
