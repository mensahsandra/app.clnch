export interface VerifiedSupabaseUserLike {
  id?: string;
  email?: string | null;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
}

const DEFAULT_PRIMARY_OPERATOR_EMAIL = 'sandramensah2437@gmail.com';

export function parseAdminEmailAllowlist(rawValue: string | undefined): Set<string> {
  const source =
    rawValue !== undefined
      ? rawValue
      : process.env.CLNCH_ADMIN_EMAILS !== undefined
        ? process.env.CLNCH_ADMIN_EMAILS
        : DEFAULT_PRIMARY_OPERATOR_EMAIL;

  const emails = source
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0 && item.includes('@'));

  return new Set(emails);
}

export function resolveAccountId(user: VerifiedSupabaseUserLike | null | undefined): string | undefined {
  if (!user?.id) return undefined;

  const appAcct = user.app_metadata?.account_id;
  if (typeof appAcct === 'string' && appAcct.trim().length > 0) {
    return appAcct.trim();
  }

  const orgId = user.app_metadata?.tenant_id;
  if (typeof orgId === 'string' && orgId.trim().length > 0) {
    return orgId.trim();
  }

  const userAcct = user.user_metadata?.account_id;
  if (typeof userAcct === 'string' && userAcct.trim().length > 0) {
    return userAcct.trim();
  }

  return user.id;
}

export function isAuthorizedAdmin(
  user: VerifiedSupabaseUserLike | null | undefined,
  explicitAllowlist?: string
): boolean {
  if (!user?.id) {
    return false;
  }

  // Only trust server-controlled app_metadata.role (never user-writable user_metadata)
  const appRole = user.app_metadata?.role;
  if (typeof appRole === 'string' && appRole.trim().toLowerCase() === 'admin') {
    return true;
  }

  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email) {
    return false;
  }

  const allowlist = parseAdminEmailAllowlist(explicitAllowlist);
  return allowlist.has(email);
}
