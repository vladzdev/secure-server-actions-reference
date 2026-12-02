import { organization } from '@/db/auth-schema';
import {
  index,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const documents = pgTable(
  'documents',
  {
    id: text('id').primaryKey(),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    updatedAt: timestamp('updatedAt', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('documents_organization_id_id_idx').on(
      table.organizationId,
      table.id,
    ),
  ],
);
