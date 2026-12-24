import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarDays, Landmark, MapPin, Settings2, Shapes, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import { date } from '../lib/format';
import { useEffect, useState } from 'react';
import MasterList from '../components/MasterList';
import { Badge, Button, Card, CardTitle, Field, Input, PageHeader, Select, Skeleton, Stagger, Switch, Tabs } from '../components/ui';
import { get, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fieldErrors, useAct } from '../lib/hooks';

function CompanyForm({ c, edit }: { c: any; edit: boolean }) {
  const [v, setV] = useState<any>(c);
  const [errs, setErrs] = useState<Record<string, string>>({});
  useEffect(() => setV(c), [c]);
  const save = useAct(() => put('/company', Object.fromEntries(Object.entries(v).filter(([k]) => !['id', 'createdAt', 'updatedAt', 'nextEmployeeSeq', 'twoPersonRule', 'logo'].includes(k)))), { success: 'Company saved', invalidate: [['company']] });
  useEffect(() => { setErrs(fieldErrors(save.error)); }, [save.error]);
  const t = (k: string, l: string, upper = false) => <Field label={l} error={errs[k]}><Input disabled={!edit} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: upper ? e.target.value.toUpperCase() : e.target.value })} /></Field>;
  return (
    <Stagger className="grid gap-4 lg:grid-cols-2">
      <Card hover={false}><CardTitle>Company details</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">{t('name', 'Display name')}{t('legalName', 'Legal name')}{t('pan', 'PAN', true)}{t('tan', 'TAN', true)}{t('cin', 'CIN / LLPIN', true)}{t('gstin', 'GSTIN', true)}<div className="sm:col-span-2">{t('address', 'Registered address')}</div></div></Card>
      <Card hover={false}><CardTitle sub="Drives payable days, PF and statutory calculations">Pay settings</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pay day"><Input type="number" min={1} max={31} disabled={!edit} value={v.payDay} onChange={(e) => setV({ ...v, payDay: Number(e.target.value) })} /></Field>
          <Field label="Attendance cut-off day"><Input type="number" min={1} max={31} disabled={!edit} value={v.cutoffDay} onChange={(e) => setV({ ...v, cutoffDay: Number(e.target.value) })} /></Field>
          <Field label="Payable days"><Select disabled={!edit} value={v.payableDaysMethod} onChange={(e) => setV({ ...v, payableDaysMethod: e.target.value })}><option value="calendar">Calendar days</option><option value="fixed30">Fixed 30</option></Select></Field>
          <Field label="PF wage"><Select disabled={!edit} value={v.pfCapMode} onChange={(e) => setV({ ...v, pfCapMode: e.target.value })}><option value="capped">Capped at ₹25,000</option><option value="actual">Actual wage</option></Select></Field>
          <Field label="Weekly off" hint="Sets working days on the attendance sheet"><Select disabled={!edit} value={JSON.stringify(v.weekPattern ?? {})} onChange={(e) => setV({ ...v, weekPattern: JSON.parse(e.target.value) })}>
            {WEEK_OFFS.map(([l, p]) => <option key={l} value={JSON.stringify(p)}>{l}</option>)}</Select></Field>
          <Field label="Employee code prefix"><Input disabled={!edit} value={v.employeeCodePrefix} onChange={(e) => setV({ ...v, employeeCodePrefix: e.target.value.toUpperCase() })} /></Field>
          <Field label="Financial year starts"><Select disabled={!edit} value={v.fyStartMonth} onChange={(e) => setV({ ...v, fyStartMonth: Number(e.target.value) })}><option value={4}>April</option><option value={1}>January</option></Select></Field>
          <div className="space-y-3 sm:col-span-2">
            <Switch checked={v.labourCodeMode} onChange={(x) => edit && setV({ ...v, labourCodeMode: x })} label="Labour Code mode (50% wage rule for PF/ESI)" />
            <Switch checked={v.esiEnabled} onChange={(x) => edit && setV({ ...v, esiEnabled: x })} label="ESI registered (deduct ESI for gross up to ₹21,000)" />
          </div>
        </div>
        {edit && <div className="mt-5 flex justify-end"><Button loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button></div>}</Card>
    </Stagger>
  );
}

/** The logo printed on this company's payslips. Saved as soon as it is chosen. */
function LogoCard({ logo, edit }: { logo: string | null; edit: boolean }) {
  const save = useAct((l: string) => put('/company', { logo: l }), { success: 'Payslip logo saved', invalidate: [['company']] });
  const pick = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error('Choose a PNG, JPG or WebP image');
    if (file.size > 500_000) return toast.error('Keep the logo under 500 KB');
    const r = new FileReader();
    r.onload = () => save.mutate(String(r.result));
    r.readAsDataURL(file);
  };
  const src = logo === null ? '/company-logo.png' : logo;
  return (
    <Card hover={false}><CardTitle sub="Printed at the top of every payslip of this company">Payslip logo</CardTitle>
      <div className="flex flex-wrap items-center gap-4">
        <div className="grid h-20 w-48 place-items-center rounded-xl border border-dashed border-line bg-white p-2">
          {src ? <img src={src} alt="Company logo" className="max-h-16 max-w-full object-contain" /> : <span className="text-xs text-muted">No logo</span>}
        </div>
        {edit && <div className="flex flex-wrap gap-2">
          <label className="cursor-pointer"><input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90">{save.isPending ? 'Saving…' : 'Upload logo'}</span></label>
          {src && <Button variant="secondary" onClick={() => save.mutate('')}>Remove</Button>}
        </div>}
      </div>
      <p className="mt-3 text-xs text-muted">PNG, JPG or WebP, under 500 KB. A wide logo on a white or transparent background looks best.</p>
    </Card>
  );
}

const WEEK_OFFS: [string, { weeklyOffs: number[]; offSaturdaysOfMonth?: number[] }][] = [
  ['Sunday only', { weeklyOffs: [0] }], ['Saturday + Sunday', { weeklyOffs: [0, 6] }],
  ['Sunday + 2nd & 4th Saturday', { weeklyOffs: [0], offSaturdaysOfMonth: [2, 4] }], ['Sunday + 1st & 3rd Saturday', { weeklyOffs: [0], offSaturdaysOfMonth: [1, 3] }],
];

/** Danger zone: wipe all employee and payroll data of the company (company setup and this admin stay). */
function ResetData() {
  const qc = useQueryClient();
  const [v, setV] = useState({ confirm: '', password: '' });
  const act = useAct(() => post('/company/reset-data', v), {
    onDone: (r) => { toast.success(`Deleted ${r.deleted.employees} employees and all their payroll data`); setV({ confirm: '', password: '' }); qc.invalidateQueries(); },
  });
  return (
    <Card hover={false} className="border-bad/40">
      <CardTitle sub="Deletes every employee, salary, attendance, leave, payroll run, payslip, consultant and employee login. Company setup, branches, departments, holidays, the audit log and your own login stay. This cannot be undone — download any reports you need first.">Delete all employee & payroll data</CardTitle>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label='Type DELETE to confirm'><Input value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} placeholder="DELETE" /></Field>
        <Field label="Your password"><Input type="password" autoComplete="current-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>
        <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} disabled={v.confirm !== 'DELETE' || !v.password} loading={act.isPending}
          onClick={() => window.confirm('Delete ALL employees and payroll data permanently?') && act.mutate()}>Delete everything</Button>
      </div>
    </Card>
  );
}

export default function Settings() {
  const { can } = useAuth();
  const edit = can('COMPANY_ADMIN');
  const [tab, setTab] = useState<'company' | 'entities' | 'branches' | 'org' | 'holidays'>('company');
  const { data: c } = useQuery<any>({ queryKey: ['company'], queryFn: () => get('/company') });
  const { data: entities } = useQuery<any[]>({ queryKey: ['entities'], queryFn: () => get('/entities') });
  return (
    <>
      <PageHeader title="Company setup" sub={edit ? 'Everything the payroll engine needs before the first run' : 'Read-only for Payroll Managers'} />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'company', label: 'Company & pay', icon: <Building2 className="h-4 w-4" /> }, { id: 'entities', label: 'Legal entities', icon: <Landmark className="h-4 w-4" /> }, { id: 'branches', label: 'Branches', icon: <MapPin className="h-4 w-4" /> }, { id: 'org', label: 'Departments & designations', icon: <Shapes className="h-4 w-4" /> }, { id: 'holidays', label: 'Holidays', icon: <CalendarDays className="h-4 w-4" /> }]} /></div>
      {tab === 'company' && (c ? <><CompanyForm c={c} edit={edit} /><div className="mt-5"><LogoCard logo={c.logo} edit={edit} /></div>{edit && <div className="mt-5"><ResetData /></div>}</> : <Skeleton className="h-96" />)}
      {tab === 'entities' && <MasterList path="entities" title="Legal entities" sub="Each entity has its own PAN, TAN, PF and ESI codes" canEdit={edit}
        fields={[{ k: 'name', label: 'Name' }, { k: 'pan', label: 'PAN', upper: true }, { k: 'tan', label: 'TAN', upper: true }, { k: 'pfCode', label: 'PF establishment code', upper: true }, { k: 'esiCode', label: 'ESI employer code' }]}
        render={(r) => <div><p className="font-semibold">{r.name}</p><p className="text-xs text-muted">PAN {r.pan ?? '—'} · TAN {r.tan ?? '—'} · PF {r.pfCode ?? '—'} · ESI {r.esiCode ?? '—'}</p></div>} />}
      {tab === 'branches' && <MasterList path="branches" title="Branches" sub="A branch's state decides PT and LWF" canEdit={edit}
        fields={[{ k: 'name', label: 'Name' }, { k: 'state', label: 'State code', upper: true, placeholder: 'MH' }, { k: 'city', label: 'City' }, { k: 'entityId', label: 'Legal entity', type: 'select', options: (entities ?? []).map((e) => [e.id, e.name]) }, { k: 'ptRegNo', label: 'PT registration' }, { k: 'lwfRegNo', label: 'LWF registration' }, { k: 'metro', label: 'Metro city (HRA 50%)', type: 'bool' }]}
        render={(r) => <div className="flex items-center gap-2"><span className="font-semibold">{r.name}</span><Badge>{r.state}</Badge>{r.metro && <Badge tone="brand">metro</Badge>}<span className="text-xs text-muted">{r.city}</span></div>} />}
      {tab === 'org' && <div className="grid gap-4 lg:grid-cols-2">
        <MasterList path="departments" title="Departments" canEdit={edit} fields={[{ k: 'name', label: 'Name' }]} render={(r) => <span className="font-medium">{r.name}</span>} />
        <MasterList path="designations" title="Designations" canEdit={edit} fields={[{ k: 'name', label: 'Name' }]} render={(r) => <span className="font-medium">{r.name}</span>} />
      </div>}
      {tab === 'holidays' && <MasterList path="holidays" title="Holiday calendar" sub="Holidays reduce working days on the attendance sheet. Blank state = all branches." canEdit={edit}
        fields={[{ k: 'date', label: 'Date', type: 'date' }, { k: 'name', label: 'Name' }, { k: 'state', label: 'State code (optional)', upper: true, placeholder: 'MH' }, { k: 'restricted', label: 'Restricted (optional) holiday', type: 'bool' }]}
        render={(r) => <div className="flex items-center gap-3"><span className="w-28 shrink-0 font-semibold">{date(r.date)}</span><span className="flex-1 truncate">{r.name}</span>{r.state && <Badge>{r.state}</Badge>}{r.restricted && <Badge tone="amber">restricted</Badge>}</div>} />}
      <p className="mt-6 flex items-center gap-2 text-xs text-muted"><Settings2 className="h-3.5 w-3.5" />Statutory rates (PF, ESI, PT, LWF, tax slabs) live in dated rules tables — see the API's /rules endpoints.</p>
    </>
  );
}
