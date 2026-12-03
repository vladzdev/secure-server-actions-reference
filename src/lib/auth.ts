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
  // Only the isolated E2E runner disables signup throttling so it can create
  // several fresh accounts from one test IP. Production keeps Better Auth's
  // built-in sensitive-endpoint limits.
  rateLimit: {
    customRules: process.env.AUTH_E2E_TESTS === '1'
      ? {
          '/sign-up/email': false,
          '/api/auth/sign-up/email': false,
        }
      : {},
  },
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
