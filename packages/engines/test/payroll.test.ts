import { describe, expect, it } from 'vitest';
import { STATUTORY_RULES as SR, TAX_RULES as TR, annualTax, computePayslip, daysInMonth, findTaxRule, fyMonth, periodDays, splitCtc, taxYearOf, type PayslipInput } from '../src';

const s = splitCtc({ annualCtc: 1800000, employerCostInCtc: true, metro: true, pfCapMode: 'capped', state: 'MH' });
const emp = { gender: 'M' as const, state: 'MH', age: 30, doj: '2020-01-01', pfCapMode: 'capped' as const, regime: 'new' as const, ageBand: 'below60' as const, metro: true, hasPan: true };
const base = (o: Partial<PayslipInput> = {}): PayslipInput => ({ month: '2026-04', components: s.components, employee: emp, ...o });

describe('payroll helpers', () => {
  it('FY month, tax year, days', () => {
    expect(fyMonth('2026-04')).toBe(1);
    expect(fyMonth('2027-03')).toBe(12);
    expect(taxYearOf('2027-02')).toBe('2026-27');
    expect(daysInMonth('2028-02')).toBe(29);
    expect(periodDays('2026-07', '2026-07-16')).toBe(16);
    expect(periodDays('2026-07', '2020-01-01', '2026-07-10')).toBe(10);
    expect(periodDays('2026-07', '2026-08-01')).toBe(0);
  });
});

describe('computePayslip (spec §10.2)', () => {
  it('full month: gross = structure, TDS spreads the projected annual tax over 12 months', () => {
    const p = computePayslip(base(), SR, TR);
    expect(p.gross).toBe(s.monthlyGross);
    expect(p.payableDays).toBe(30);
    const expected = annualTax(findTaxRule(TR, '2026-27', 'new', 'below60'), s.monthlyGross * 12 - 75000).totalTax;
    expect(p.tax.annualTax).toBe(expected);
    expect(p.deductions.tds).toBe(Math.round(expected / 12));
    expect(p.deductions.pf).toBe(1800);
    expect(p.deductions.pt).toBe(200);
    expect(p.net).toBe(p.gross - p.deductions.total);
  });
  it('LOP prorates every component by payable days', () => {
    const p = computePayslip(base({ month: '2026-06', lopDays: 2 }), SR, TR);
    const basic = s.components.find((c) => c.code === 'BASIC')!.monthly;
    expect(p.payableDays).toBe(28);
    expect(p.earnings.find((e) => e.code === 'BASIC')!.amount).toBe(Math.round((basic * 28) / 30));
  });
  it('mid-month joiner is paid for days on the rolls only', () => {
    const p = computePayslip(base({ month: '2026-07', employee: { ...emp, doj: '2026-07-16' } }), SR, TR);
    expect(p.periodDays).toBe(16);
    expect(Math.abs(p.gross - (s.monthlyGross * 16) / 31)).toBeLessThan(3);
  });
  it('bonus, arrears and other earnings are taxed in full this month; PF and PT unchanged', () => {
    const a = computePayslip(base(), SR, TR);
    const b = computePayslip(base({ bonus: 100000, arrears: 5000, otherEarnings: 1000, otherDeductions: 2500 }), SR, TR);
    expect(b.gross - a.gross).toBe(106000);
    expect(b.deductions.tds - a.deductions.tds).toBe(b.tax.annualTax - a.tax.annualTax);
    expect(b.deductions.tds).toBeGreaterThan(a.deductions.tds);
    expect(b.deductions.pf).toBe(a.deductions.pf);
    expect(b.deductions.pt).toBe(a.deductions.pt);
    expect(b.taxableGross).toBe(b.gross);
    const yb = b.tax.yearly.reduce((s, y) => s + y.gross, 0);
    expect(Math.abs(yb - (b.tax.worksheet.find((l) => l.label === 'Gross salary')!.amount))).toBeLessThanOrEqual(12); // component rounding
    expect(b.tax.yearly.map((y) => y.name)).toEqual(expect.arrayContaining(['Bonus', 'Arrear', 'Other earnings']));
  });
  it('PF fixed by the admin is cut as set; employer matches', () => {
    const p = computePayslip(base({ employee: { ...emp, pfFixed: 1800 } }), SR, TR);
    expect(p.deductions.pf).toBe(1800);
    expect(p.employer.pf).toBe(1800);
    expect(p.employer.eps + p.employer.epf).toBe(1800);
  });
  it('February professional tax is ₹300', () => {
    expect(computePayslip(base({ month: '2027-02' }), SR, TR).deductions.pt).toBe(300);
    expect(computePayslip(base({ month: '2027-01' }), SR, TR).deductions.pt).toBe(200);
  });
  it('PT exempt employee pays no PT; no gratuity in employer cost', () => {
    const p = computePayslip(base({ employee: { ...emp, ptExempt: true } }), SR, TR);
    expect(p.deductions.pt).toBe(0);
    expect(p.lines.some((l) => /gratuity/i.test(l.label))).toBe(false);
  });
  it('intern: stipend only, no deductions', () => {
    const p = computePayslip(base({ intern: true, employee: { ...emp, hasPan: false } }), SR, TR);
    expect(p.earnings).toHaveLength(1);
    expect(p.earnings[0].name).toBe('Stipend');
    expect(p.deductions.total).toBe(0);
    expect(p.net).toBe(s.monthlyGross);
  });
  it('TDS stays level mid-year when earlier months were paid at the same salary', () => {
    const apr = computePayslip(base(), SR, TR);
    const oct = computePayslip(base({ month: '2026-10', ytd: { taxable: apr.gross * 6, tds: apr.deductions.tds * 6, pf: 1800 * 6, pt: 1200 } }), SR, TR);
    expect(Math.abs(oct.deductions.tds - apr.deductions.tds)).toBeLessThanOrEqual(2);
  });
  it('first run mid-year without YTD: projects the full year, TDS matches a steady-state month', () => {
    const apr = computePayslip(base(), SR, TR);
    const oct = computePayslip(base({ month: '2026-10' }), SR, TR);
    expect(oct.tax.annualTax).toBe(apr.tax.annualTax);
    expect(Math.abs(oct.deductions.tds - apr.deductions.tds)).toBeLessThanOrEqual(2);
    expect(oct.notes.join(' ')).toMatch(/6 earlier month\(s\)/);
  });
  it('partial YTD: months missing from PayrollPro are still assumed', () => {
    const apr = computePayslip(base(), SR, TR);
    const oct = computePayslip(base({ month: '2026-10' }), SR, TR); // first run in October
    const nov = computePayslip(base({ month: '2026-11', ytd: { taxable: oct.gross, tds: oct.deductions.tds, pf: 1800, pt: 200, months: 1 } }), SR, TR);
    expect(nov.tax.assumedEarlierMonths).toBe(6);
    expect(nov.tax.annualTax).toBe(apr.tax.annualTax);
    expect(Math.abs(nov.deductions.tds - apr.deductions.tds)).toBeLessThanOrEqual(2);
  });
  it('mid-year joiner: only months since joining are assumed', () => {
    const p = computePayslip(base({ month: '2026-10', employee: { ...emp, doj: '2026-08-01' } }), SR, TR);
    expect(p.tax.assumedEarlierMonths).toBe(2);
    expect(p.tax.projectedTaxable).toBeLessThan(computePayslip(base({ month: '2026-10' }), SR, TR).tax.projectedTaxable);
  });
  it('other deductions are capped so net pay never goes negative; statutory never reduced', () => {
    const p = computePayslip(base({ otherDeductions: 10_000_000 }), SR, TR);
    expect(p.net).toBe(0);
    expect(p.deductions.pf).toBe(1800);
    expect(p.notes.join(' ')).toMatch(/capped/);
  });
  it('no PAN: 20% of taxable income when tax is payable; nothing below the taxable limit', () => {
    const p = computePayslip(base({ employee: { ...emp, hasPan: false } }), SR, TR);
    expect(p.deductions.tds).toBe(Math.round(p.tax.projectedTaxable * 0.2 / 12));
    const low = splitCtc({ annualCtc: 168000, metro: true, pfCapMode: 'capped', state: 'MH' });
    expect(computePayslip(base({ components: low.components, employee: { ...emp, hasPan: false } }), SR, TR).deductions.tds).toBe(0);
  });
  it('low earner: ESI applies and income tax is nil', () => {
    const low = splitCtc({ annualCtc: 240000, employerCostInCtc: true, metro: false, pfCapMode: 'capped', state: 'MH' });
    const p = computePayslip(base({ components: low.components, employee: { ...emp, metro: false } }), SR, TR);
    expect(p.deductions.esi).toBeGreaterThan(0);
    expect(p.employer.esi).toBeGreaterThan(0);
    expect(p.deductions.tds).toBe(0);
  });
});

describe('company payslip format (September 2026 payslips)', () => {
  const sep = (gross: number, lopDays = 0) => {
    const st = splitCtc({ annualCtc: 0, monthlyGross: gross, metro: true, pfCapMode: 'capped', state: 'MH', asOf: '2026-09' });
    return computePayslip({ month: '2026-09', components: st.components, deemedWages: st.deemedWages, lopDays, employee: { ...emp, doj: '2025-06-18', metro: true } }, SR, TR);
  };
  it('₹30,000 gross: Basic 50%, HRA 25%, LTA 10%, Special 15%; PF 12% of Basic ₹15,000 = ₹1,800; net 28,000', () => {
    const p = sep(30000);
    expect(p.earnings.map((e) => [e.name, e.amount])).toEqual([['Basic', 15000], ['House Rent Allowance', 7500], ['Leave & Travel Allowance', 3000], ['Special Allowance', 4500]]);
    expect(p.deductions).toMatchObject({ pf: 1800, pt: 200, tds: 0, esi: 0, total: 2000 });
    expect(p.net).toBe(28000);
  });
  it('PF is 12% of Basic up to ₹25,000, ₹3,000 above it', () => {
    expect(sep(20000).deductions.pf).toBe(1200);  // Basic 10,000
    expect(sep(40000).deductions.pf).toBe(2400);  // Basic 20,000
    expect(sep(50000).deductions.pf).toBe(3000);  // Basic 25,000
    expect(sep(50002).deductions.pf).toBe(3000);  // Basic 25,001
    expect(sep(100000).deductions.pf).toBe(3000); // Basic 50,000
  });
  it('PF on Basic after LOP: below ₹25,000 → 12% of it; ₹25,000 or more → ₹3,000', () => {
    expect(sep(40000, 10).deductions.pf).toBe(1600);  // Basic 20,000 → 13,333 after 10 LOP days
    expect(sep(60000, 10).deductions.pf).toBe(2400);  // Basic 30,000 → 20,000 after LOP: below 25,000, so 12%
    expect(sep(90000, 10).deductions.pf).toBe(3000);  // Basic 45,000 → 30,000 after LOP
    expect(sep(50000, 0).deductions.pf).toBe(3000);   // Basic 25,000
  });
  it('₹37,500 gross with 3 LOP days: gross 33,751, PF 12% of earned Basic 16,875 = ₹2,025, net 31,526', () => {
    const p = sep(37500, 3);
    expect(p.earnings.map((e) => e.amount)).toEqual([16875, 8438, 3375, 5063]);
    expect(p.gross).toBe(33751);
    expect(p.deductions).toMatchObject({ pf: 2025, pt: 200, total: 2225 });
    expect(p.net).toBe(31526);
  });
});

describe('RazorpayX Master CTC Report (Valencia)', () => {
  it('CTC is gross × 12: ₹3,60,000 → Basic 15,000, HRA 7,500, LTA 3,000, Special 4,500', () => {
    const r = splitCtc({ annualCtc: 360000, metro: true, pfCapMode: 'capped', state: 'MH', asOf: '2026-10' });
    expect(r.monthlyGross).toBe(30000);
    expect(r.checkCtc).toBe(360000);
    expect(Object.fromEntries(r.components.map((c) => [c.code, c.annual]))).toEqual({ BASIC: 180000, HRA: 90000, LTA: 36000, SPECIAL: 54000 });
    expect(r.employee.pf).toBe(1800); // 12% of Basic 15,000
  });
  it('PF disabled and company without ESI: no PF, no ESI', () => {
    const r = splitCtc({ annualCtc: 120000, metro: true, pfCapMode: 'capped', state: 'MH', asOf: '2026-10', pfOptOut: true, esiExempt: true });
    expect(r.employee).toMatchObject({ pf: 0, esi: 0 });
    expect(r.employer.esi).toBe(0);
  });
  it('Tax Computation Report: ₹18,02,400 new regime → ₹1,51,299 for the year', () => {
    const t = annualTax(findTaxRule(TR, '2026-27', 'new', 'below60'), 1802400 - 75000);
    expect(t.totalTax).toBe(151299);
  });
});
