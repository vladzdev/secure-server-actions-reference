import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { organization } from 'better-auth/plugins';

import { db } from '@/db';
import * as authSchema from '@/db/auth-schema';
import { ac, roles } from '@/lib/auth/permissions';

export const auth = betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: { enabled: true },
  baseURL: process.env.BETTER_AUTH_URL,
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: authSchema,
    camelCase: true,
  }),
  plugins: [
    organization({
      ac,
      roles,
    }),
  ],
});
