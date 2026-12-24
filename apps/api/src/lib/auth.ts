import { hash, verify } from '@node-rs/argon2';
import { and, eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db, schema } from '../db';
import type { Role } from '../db/schema';
import { env } from '../env';
import { ApiError, h } from './http';

export interface AuthUser { sub: string; cid: string; roles: Role[]; eid: string | null; ver: number }
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: AuthUser } }
}

const JWT_OPTS = { algorithm: 'HS256' as const, issuer: 'payrollpro', audience: 'payrollpro-api' };
export const ACCESS_TTL_SEC = 15 * 60;

export const signAccess = (u: AuthUser) => jwt.sign({ cid: u.cid, roles: u.roles, eid: u.eid, ver: u.ver }, env.JWT_SECRET, { ...JWT_OPTS, subject: u.sub, expiresIn: ACCESS_TTL_SEC });
export const signChallenge = (userId: string) => jwt.sign({ purpose: 'otp' }, env.JWT_SECRET, { ...JWT_OPTS, subject: userId, expiresIn: 300 });
export function verifyChallenge(token: string): string {
  const p = jwt.verify(token, env.JWT_SECRET, { ...JWT_OPTS, algorithms: ['HS256'] }) as jwt.JwtPayload;
  if (p.purpose !== 'otp' || !p.sub) throw new ApiError(401, 'invalid_challenge', 'Sign-in expired, please start again');
  return p.sub;
}

// Argon2id with OWASP-recommended parameters.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = (p: string) => hash(p, ARGON);
/** Every new or reset login starts with this password and must choose its own at first sign-in. */
export const DEFAULT_PASSWORD = 'Valencia123';

/**
 * Make sure an employee can sign in: creates a login with the default password, or links an existing unlinked login
 * with the same email (its password is kept). Returns null when the email already belongs to someone else.
 */
export async function ensureLogin(cid: string, employeeId: string, email: string, link = true): Promise<'created' | 'linked' | 'exists' | null> {
  const { db, schema } = await import('../db');
  const { eq, sql } = await import('drizzle-orm');
  const U = schema.users;
  const mail = email.trim().toLowerCase();
  const [byEmp] = await db.select({ id: U.id }).from(U).where(eq(U.employeeId, employeeId));
  if (byEmp) return 'exists';
  const [byMail] = await db.select().from(U).where(eq(U.email, mail));
  if (byMail) {
    if (byMail.companyId !== cid || byMail.employeeId || !link) return null;
    await db.update(U).set({ employeeId, tokenVersion: sql`${U.tokenVersion} + 1` }).where(eq(U.id, byMail.id));
    return 'linked';
  }
  await db.insert(U).values({ companyId: cid, email: mail, passwordHash: await hashPassword(DEFAULT_PASSWORD), roles: ['EMPLOYEE'], employeeId, mustChangePassword: true });
  return 'created';
}
export const verifyPassword = (hashed: string, p: string) => verify(hashed, p).catch(() => false);

/** A user belongs to their own company and to any company they were added to (company_member). */
export async function isMember(userId: string, homeCid: string, cid: string) {
  if (cid === homeCid) return true;
  const [m] = await db.select({ id: schema.companyMembers.id }).from(schema.companyMembers).where(and(eq(schema.companyMembers.userId, userId), eq(schema.companyMembers.companyId, cid)));
  return !!m;
}
/** The company a new session opens in: the one last switched to, if the user still belongs to it. */
export const activeCompany = async (u: { id: string; companyId: string; currentCompanyId: string | null }) =>
  u.currentCompanyId && (await isMember(u.id, u.companyId, u.currentCompanyId)) ? u.currentCompanyId : u.companyId;
/** The employee record exists only in the user's own company: elsewhere they have no self-service view. */
export const tokenFor = (u: { id: string; companyId: string; roles: Role[]; employeeId: string | null; tokenVersion: number }, cid: string) =>
  signAccess({ sub: u.id, cid, roles: u.roles, eid: cid === u.companyId ? u.employeeId : null, ver: u.tokenVersion });

/** Verifies the access token AND that the user is still active with the same token version (so password change / deactivation revokes at once). */
export const requireAuth = h(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new ApiError(401, 'unauthenticated', 'Please sign in');
  let p: jwt.JwtPayload;
  try {
    p = jwt.verify(header.slice(7), env.JWT_SECRET, { ...JWT_OPTS, algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw new ApiError(401, 'token_expired', 'Session expired');
  }
  if (p.purpose) throw new ApiError(401, 'unauthenticated', 'Please sign in');
  const [u] = await db.select({ active: schema.users.active, ver: schema.users.tokenVersion, roles: schema.users.roles, eid: schema.users.employeeId, mcp: schema.users.mustChangePassword, home: schema.users.companyId })
    .from(schema.users).where(eq(schema.users.id, p.sub!));
  if (!u || !u.active || u.ver !== p.ver || !(await isMember(p.sub!, u.home, p.cid))) throw new ApiError(401, 'session_revoked', 'Please sign in again');
  // Default password: only the sign-in routes (me, change-password, logout) work until it is changed.
  if (u.mcp && !req.originalUrl.startsWith('/api/v1/auth/')) throw new ApiError(403, 'password_change_required', 'Please set your own password first');
  req.user = { sub: p.sub!, cid: p.cid, roles: u.roles, eid: p.cid === u.home ? u.eid : null, ver: u.ver };
  next();
});

export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user?.roles.some((r) => roles.includes(r) || r === 'SUPER_ADMIN')) return next(new ApiError(403, 'forbidden', 'You do not have access to this'));
  next();
};

export const hasRole = (u: AuthUser | undefined, ...roles: Role[]) => !!u?.roles.some((r) => roles.includes(r) || r === 'SUPER_ADMIN');
/** Salary, PAN, bank and tax data: Company Admin, Payroll Manager, or the employee themself (spec §2). */
export const canSeePay = (u: AuthUser | undefined, employeeId?: string) => hasRole(u, 'COMPANY_ADMIN', 'PAYROLL_MANAGER') || (!!employeeId && u?.eid === employeeId);
export const ADMIN_ROLES: Role[] = ['COMPANY_ADMIN', 'PAYROLL_MANAGER'];
