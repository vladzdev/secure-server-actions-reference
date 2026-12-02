import { createAccessControl } from 'better-auth/plugins/access';
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access';

import { documentRolePermissions } from './document-permissions.mjs';

const statement = {
  ...defaultStatements,
  document: ['read', 'update', 'delete'],
} as const;

export const ac = createAccessControl(statement);

export const roles = {
  owner: ac.newRole({
    ...ownerAc.statements,
    document: [...documentRolePermissions.owner],
  }),
  admin: ac.newRole({
    ...adminAc.statements,
    document: [...documentRolePermissions.admin],
  }),
  editor: ac.newRole({
    ...memberAc.statements,
    document: [...documentRolePermissions.editor],
  }),
  member: ac.newRole({
    ...memberAc.statements,
    document: [...documentRolePermissions.member],
  }),
};
