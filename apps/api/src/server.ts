import 'dotenv/config';
const { env, isProd } = await import('./env');
const { migrateDb } = await import('./db');
const { app } = await import('./app');

// Creates or updates the tables on every start, then makes sure there is a company to sign in to.
await migrateDb();
const seed = await import('./db/seed');
if (isProd) {
  // Live server: never demo data. First start creates your company from ADMIN_EMAIL / ADMIN_PASSWORD / COMPANY_NAME.
  await seed.seedRules();
  const { db, schema } = await import('./db');
  const [any] = await db.select({ id: schema.companies.id }).from(schema.companies).limit(1);
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: pw, COMPANY_NAME: name } = process.env;
  if (!any && email && pw && name) { await seed.createCompany(name, email, pw); console.log(`Company "${name}" created. Sign in as ${email}.`); }
  else if (!any) console.warn('Empty database: set ADMIN_EMAIL, ADMIN_PASSWORD and COMPANY_NAME, then restart.');
} else {
  const password = process.env.SEED_PASSWORD ?? 'Demo@Pass123';
  if (await seed.ensureSeeded(password)) console.log(`Demo data created. Sign in as admin@demo.test with password ${password}`);
}
app.listen(env.PORT, () => console.log(`Valencia Payroll API on http://localhost:${env.PORT} (MySQL)`));

// Logins that have not set their own password yet use the current default password (runs in the background).
(async () => {
  const { db, schema } = await import('./db');
  const { DEFAULT_PASSWORD, hashPassword, verifyPassword } = await import('./lib/auth');
  const { eq } = await import('drizzle-orm');
  const pending = await db.select({ id: schema.users.id, hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.mustChangePassword, true));
  let n = 0;
  for (const u of pending) if (!(await verifyPassword(u.hash, DEFAULT_PASSWORD))) { await db.update(schema.users).set({ passwordHash: await hashPassword(DEFAULT_PASSWORD) }).where(eq(schema.users.id, u.id)); n++; }
  if (n) console.log(`${n} first-time login(s) set to the default password`);
  // Every working employee gets a login (work email + default password) if they do not have one yet.
  const { ensureLogin } = await import('./lib/auth');
  const { and, inArray } = await import('drizzle-orm');
  const emps = await db.select({ id: schema.employees.id, cid: schema.employees.companyId, email: schema.employees.workEmail }).from(schema.employees)
    .where(and(inArray(schema.employees.status, ['ACTIVE', 'NOTICE', 'ONBOARDING'])));
  let made = 0;
  for (const e of emps) if (e.email && (await ensureLogin(e.cid, e.id, e.email, false)) === 'created') made++;
  if (made) console.log(`${made} employee login(s) created with the default password`);

  // One-off, asked for on 13 Nov 2026: undo the ₹30,000 salary set for Jay More on 5 Nov — his own salary from before
  // (the one in force on 30 Sep 2026) applies again. Runs once (audit marker).
  const { sql: q, gte: gteOp, desc: descOp } = await import('drizzle-orm');
  const { needsRecalc } = await import('./lib/runs');
  const S = schema.salaryStructures, AL = schema.auditLog;
  const fixed = await db.select({ id: AL.entityId, cid: AL.companyId }).from(AL).where(q`${AL.action} like 'data_fix_salary_30k%'`);
  for (const f of fixed) {
    if (!f.id) continue;
    const [undone] = await db.select({ id: AL.id }).from(AL).where(and(eq(AL.action, 'data_fix_undo_salary_30k'), eq(AL.entityId, f.id)));
    if (undone) continue;
    const [orig] = await db.select().from(S).where(and(eq(S.employeeId, f.id), q`${S.effectiveFrom} < '2026-10-01'`)).orderBy(descOp(S.effectiveFrom)).limit(1);
    if (!orig) continue; // nothing to go back to
    await db.transaction(async (tx) => {
      await tx.delete(S).where(and(eq(S.employeeId, f.id!), gteOp(S.effectiveFrom, '2026-10-01')));
      await tx.update(S).set({ effectiveTo: null }).where(eq(S.id, orig.id));
    });
    await db.insert(AL).values({ companyId: f.cid, action: 'data_fix_undo_salary_30k', entity: 'employee', entityId: f.id, after: { restored: { effectiveFrom: orig.effectiveFrom, monthlyGross: orig.monthlyGross } } });
    if (f.cid) await needsRecalc(f.cid);
    console.log(`Salary change undone for employee ${f.id}: back to ${orig.monthlyGross} from ${orig.effectiveFrom}`);
  }
})().catch((e) => console.warn('Default password update skipped:', (e as Error).message));
