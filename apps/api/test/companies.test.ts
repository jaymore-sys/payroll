import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { closeDb, migrateDb } from '../src/db';
import { seedCompany, seedRules } from '../src/db/seed';

const PW = 'Test@Pass123';
const tok: Record<string, string> = {};
const call = (t: string) => ({
  get: (u: string) => request(app).get(`/api/v1${u}`).set('Authorization', `Bearer ${t}`),
  post: (u: string, b?: object) => request(app).post(`/api/v1${u}`).set('Authorization', `Bearer ${t}`).send(b),
  put: (u: string, b?: object) => request(app).put(`/api/v1${u}`).set('Authorization', `Bearer ${t}`).send(b),
});
const as = (who: string) => call(tok[who]);

beforeAll(async () => {
  await migrateDb(); await seedRules();
  await seedCompany('Sigma', 'sigma.test', PW, 12);
  await seedCompany('Tau', 'tau.test', PW, 12);
  for (const [k, e] of [['admin', 'admin@sigma.test'], ['payroll', 'payroll@sigma.test'], ['other', 'admin@tau.test']]) {
    tok[k] = (await request(app).post('/api/v1/auth/login').send({ email: e, password: PW })).body.accessToken;
  }
});
afterAll(() => closeDb());

describe('a Company Admin with two companies', () => {
  let second = '', home = '', inSecond = '';
  it('adds a second company; only a Company Admin can', async () => {
    expect((await as('payroll').post('/companies', { name: 'Sigma Foods' })).status).toBe(403);
    const r = await as('admin').post('/companies', { name: 'Sigma Foods', legalName: 'Sigma Foods Private Limited' });
    expect(r.status).toBe(201);
    second = r.body.id;
    const me = (await as('admin').get('/auth/me')).body;
    home = me.company.id;
    expect(me.companies.map((c: { name: string }) => c.name)).toEqual(['Sigma', 'Sigma Foods']);
  });
  it('switches to it: its own (empty) employees and settings, no self-service record there', async () => {
    const s = await as('admin').post('/auth/switch-company', { companyId: second });
    expect(s.status).toBe(200);
    inSecond = s.body.accessToken;
    expect((await call(inSecond).get('/company')).body.name).toBe('Sigma Foods');
    expect((await call(inSecond).get('/employees')).body.items).toHaveLength(0);
    const me = (await call(inSecond).get('/auth/me')).body;
    expect(me.company.id).toBe(second);
    expect(me.employeeId).toBeNull();
  });
  it('an employee added there stays in that company', async () => {
    const e = await call(inSecond).post('/employees', { firstName: 'Second', lastName: 'Company', gender: 'M', workEmail: 'second.company@sigma.test', doj: '2026-12-01', employmentType: 'permanent', createLogin: false });
    expect(e.status).toBe(201);
    expect((await call(inSecond).get('/employees')).body.items.map((x: { firstName: string }) => x.firstName)).toEqual(['Second']);
    const back = (await call(inSecond).post('/auth/switch-company', { companyId: home })).body.accessToken;
    expect((await call(back).get('/employees?limit=200')).body.items.some((x: { firstName: string }) => x.firstName === 'Second')).toBe(false);
  });
  it('a new sign-in opens in the company last switched to', async () => {
    await call(tok.admin).post('/auth/switch-company', { companyId: second });
    const t = (await request(app).post('/api/v1/auth/login').send({ email: 'admin@sigma.test', password: PW })).body.accessToken;
    expect((await call(t).get('/auth/me')).body.company.id).toBe(second);
    await call(t).post('/auth/switch-company', { companyId: home });
  });
  it('nobody else can switch into it', async () => {
    expect((await as('other').post('/auth/switch-company', { companyId: second })).status).toBe(404);
    expect((await as('payroll').post('/auth/switch-company', { companyId: second })).status).toBe(404);
  });
});

describe('payslip logo', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  it('the admin uploads it; only images are accepted', async () => {
    expect((await as('admin').put('/company', { logo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status).toBe(422);
    expect((await as('admin').put('/company', { logo: png })).status).toBe(200);
    expect((await as('admin').get('/company')).body.logo).toBe(png);
    expect((await as('payroll').put('/company', { logo: '' })).status).toBe(403);
  });
});
