import { createAuthClient } from 'better-auth/client';
import { organizationClient } from 'better-auth/client/plugins';

import { ac, roles } from '@/lib/auth/permissions';

export const authClient = createAuthClient({
  plugins: [
    organizationClient({ ac, roles }),
  ],
});
