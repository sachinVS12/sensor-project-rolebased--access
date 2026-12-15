import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '../../utils/toast';
import { confirmDialog } from '../../utils/confirm';
import { copyText } from '../../utils/keys';
import UnlockGate, { PadlockIcon } from './UnlockGate';
import {
    REVEAL_SECONDS, buildCredentialPayload, createCredential, deleteCredential, describeValidation, fetchToken, listCredentials,
    revalidateCredential, updateCredential, validateCredentialForm, validateToken,
} from '../../utils/tenantCredentials';

// Settings > Tenant Keys: the API keys of the ChirpStack tenants. ChirpStack shows a key only once, so it is kept here:
// checked against ChirpStack, encrypted on the server (AES-256-GCM) and saved in PostgreSQL. The table never receives a token;
// Show and Copy ask the server for ONE token at a time (login + unlocked tab needed), which then sits in this page's memory for
// REVEAL_SECONDS seconds only.
const EMPTY = { tenantName: '', tenantId: '', apiToken: '' };
const MASK = '••••••••••••••••••••';

const LABEL = 'block mb-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[color:var(--c-muted)]';
const FIELD = 'block w-full h-10 py-0 px-3 m-0 box-border border border-[color:var(--c-border)] rounded-[4px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] outline-none [transition:border-color_0.15s,_background-color_0.15s] focus:border-[color:var(--c-accent2)] focus:bg-[color:var(--c-surface)]';
const HINT = 'mt-1 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]';
const BTN = 'inline-flex items-center justify-center gap-2 h-10 py-0 px-5 max-[480px]:w-full font-[inherit] text-[13px] font-bold uppercase tracking-[0.05em] rounded-[4px] cursor-pointer disabled:opacity-[0.65] disabled:cursor-default';
const BTN_PRIMARY = `${BTN} text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-none hover:bg-[color:var(--c-accent-hover)]`;
const BTN_PLAIN = `${BTN} text-[color:var(--c-text)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] hover:border-[color:var(--c-accent2)]`;
const SMALL = 'inline-flex items-center h-7 px-2.5 font-[inherit] text-[12px] font-semibold rounded-[4px] cursor-pointer bg-[color:var(--c-tint)] text-[color:var(--c-text)] border border-[color:var(--c-border)] hover:border-[color:var(--c-accent2)] disabled:opacity-[0.55] disabled:cursor-default whitespace-nowrap';
const TONE = { good: 'text-[color:var(--c-success)]', bad: 'text-[color:var(--c-danger)]', muted: 'text-[color:var(--c-muted)]' };

const KeyIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.8-9.8" /><path d="m16 7 3 3" /><path d="m14 9 2 2" />
    </svg>
);

// ── the form: add a tenant, or edit a saved one ──
function CredentialForm({ editing, onSaved, onCancel, onLocked }) {
    const [form, setForm] = useState(editing ? { tenantName: editing.tenantName, tenantId: editing.tenantId, apiToken: '' } : EMPTY);
    const [errors, setErrors] = useState({});
    const [showToken, setShowToken] = useState(false);
    const [busy, setBusy] = useState('');          // '' | 'validate' | 'save'
    const [result, setResult] = useState(null);    // { ok, text } of the last "Validate Token"
    const nameRef = useRef(null);
    useEffect(() => { nameRef.current?.focus(); }, []);

    const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setResult(null); setErrors((x) => ({ ...x, [k]: undefined })); };
    const check = () => {
        const next = validateCredentialForm(form, { editing: !!editing });
        setErrors(next);
        if (Object.keys(next).length) toast.warning('Please correct the marked fields.');
        return Object.keys(next).length === 0;
    };
    const failed = (r) => { if (r.locked) onLocked(); else toast.error(r.error); };

    const validate = async () => {
        // editing with an empty token box checks the SAVED token (for this Tenant ID); otherwise the typed one
        const typed = form.apiToken.trim();
        if (editing && !typed) {
            const errs = validateCredentialForm({ ...form, apiToken: 'x'.repeat(20) }, { editing: true });
            setErrors(errs);
            if (Object.keys(errs).length) return;
            if (form.tenantId.trim().toLowerCase() !== editing.tenantId) { toast.info('Enter the token to check it for another Tenant ID.'); return; }
            setBusy('validate');
            const r = await revalidateCredential(editing._id);
            setBusy('');
            if (!r.ok) return failed(r);
            setResult({ ok: r.data.valid, text: r.data.valid ? 'The saved token is valid for this tenant.' : r.data.error });
            return;
        }
        if (!check()) return;
        setBusy('validate');
        const r = await validateToken(buildCredentialPayload(form));
        setBusy('');
        if (!r.ok) { if (r.locked) onLocked(); else setResult({ ok: false, text: r.error }); return; }
        const d = r.data;
        setResult({ ok: true, text: `Valid.${d.tenantName ? ` Tenant "${d.tenantName}".` : ''}${d.applicationCount !== null && d.applicationCount !== undefined ? ` ${d.applicationCount} application${d.applicationCount === 1 ? '' : 's'}.` : ''}${d.apiKeyId ? ` API Key ID ${d.apiKeyId}.` : ''}` });
        if (!form.tenantName.trim() && d.tenantName) setForm((f) => ({ ...f, tenantName: d.tenantName }));
    };

    const save = async (e) => {
        e.preventDefault();
        if (!check()) return;
        setBusy('save');
        const body = buildCredentialPayload(form);
        const r = editing ? await updateCredential(editing._id, body) : await createCredential(body);
        setBusy('');
        if (!r.ok) { if (r.locked) onLocked(); else setResult({ ok: false, text: r.error }); return; }
        setForm((f) => ({ ...f, apiToken: '' }));   // the typed token leaves the page at once
        toast.success(editing ? 'Tenant updated.' : 'Tenant saved. Its token was checked with ChirpStack and is stored encrypted.');
        onSaved(r.data);
    };

    const cls = (k) => `${FIELD} ${errors[k] ? 'border-[color:var(--c-danger)]!' : ''}`;
    const err = (k) => (errors[k] ? <p className="mt-1 mx-0 mb-0 text-[12px] text-[color:var(--c-danger)]" role="alert">{errors[k]}</p> : null);

    return (
        <form onSubmit={save} noValidate className="mb-6 p-4 max-[480px]:p-3 rounded-[8px] border border-[color:var(--c-border)] bg-[color:var(--c-surface-2)]" aria-label={editing ? 'Edit tenant' : 'Add tenant'}>
            <h4 className="mt-0 mx-0 mb-3 text-[15px] font-bold text-[color:var(--c-text)]">{editing ? `Edit ${editing.tenantName}` : 'Add a tenant'}</h4>
            <div className="grid grid-cols-2 max-[640px]:grid-cols-1 gap-x-5 gap-y-4">
                <div>
                    <label className={LABEL} htmlFor="tc-name">Tenant Name</label>
                    <input id="tc-name" ref={nameRef} className={cls('tenantName')} type="text" maxLength={100} placeholder="For example: Main Factory" value={form.tenantName} onChange={set('tenantName')} />
                    {err('tenantName')}
                </div>
                <div>
                    <label className={LABEL} htmlFor="tc-id">Tenant ID</label>
                    <input id="tc-id" className={cls('tenantId')} type="text" maxLength={36} spellCheck={false} autoComplete="off" placeholder="Copy it from ChirpStack" value={form.tenantId} onChange={set('tenantId')} />
                    {err('tenantId')}
                </div>
                <div className="col-span-full">
                    <label className={LABEL} htmlFor="tc-token">API Token</label>
                    <div className="relative">
                        <input id="tc-token" className={`${cls('apiToken')} pr-20`} type={showToken ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} maxLength={4096}
                            placeholder={editing ? 'Leave empty to keep the saved token' : 'Paste the API key from ChirpStack'} value={form.apiToken} onChange={set('apiToken')} />
                        <button type="button" onClick={() => setShowToken((s) => !s)} className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-2.5 font-[inherit] text-[12px] font-semibold rounded-[4px] cursor-pointer bg-transparent text-[color:var(--c-text-2)] border-none hover:text-[color:var(--c-text)]" aria-pressed={showToken}>
                            {showToken ? 'Hide' : 'Show'}
                        </button>
                    </div>
                    {err('apiToken')}
                    <p className={HINT}>{editing ? 'Type a new token only to replace the saved one.' : 'ChirpStack shows the key only once. It is checked with ChirpStack, then stored encrypted so you can read it again here.'}</p>
                </div>
            </div>
            {result && <p className={`mt-3 mx-0 mb-0 text-[13px] font-semibold break-words ${result.ok ? TONE.good : TONE.bad}`} role="status">{result.ok ? '✓ ' : '✗ '}{result.text}</p>}
            <div className="flex items-center justify-end gap-3 flex-wrap mt-4 max-[480px]:flex-col-reverse">
                <button type="button" onClick={onCancel} disabled={!!busy} className={BTN_PLAIN}>Cancel</button>
                <button type="button" onClick={validate} disabled={!!busy} className={BTN_PLAIN}>{busy === 'validate' ? 'Validating...' : 'Validate Token'}</button>
                <button type="submit" disabled={!!busy} className={BTN_PRIMARY}>{busy === 'save' ? 'Saving...' : editing ? 'Save Changes' : 'Save'}</button>
            </div>
        </form>
    );
}

// ── the table ──
function CredentialsManager({ onLocked, onLockNow }) {
    const [rows, setRows] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [form, setForm] = useState(null);                 // null = closed, 'new', or the row being edited
    const [revealed, setRevealed] = useState({});           // id -> plain token, only while shown
    const [busy, setBusy] = useState({});                   // id -> true while a request for that row runs
    const timers = useRef({});
    const alive = useRef(true);

    const load = useCallback(async () => {
        const r = await listCredentials();
        if (!alive.current) return;
        if (r.ok) { setRows(r.data); setLoadError(''); }
        else if (r.locked) onLocked();
        else { setRows((x) => x || []); setLoadError(r.error); }
    }, [onLocked]);

    useEffect(() => {
        alive.current = true;
        const t = timers.current;
        load();
        return () => {   // locking / leaving the tab: no token stays in the page
            alive.current = false;
            Object.values(t).forEach(clearTimeout);
        };
    }, [load]);

    const mark = (id, on) => setBusy((b) => ({ ...b, [id]: on }));
    const hide = useCallback((id) => {
        clearTimeout(timers.current[id]);
        delete timers.current[id];
        setRevealed((r) => { const n = { ...r }; delete n[id]; return n; });
    }, []);

    const getToken = async (id) => {
        mark(id, true);
        const r = await fetchToken(id);
        mark(id, false);
        if (!r.ok) {
            if (r.locked) onLocked();
            else toast.error(r.error);
            return null;
        }
        return r.data.apiToken;
    };

    const show = async (id) => {
        const token = await getToken(id);
        if (!token || !alive.current) return;
        setRevealed((r) => ({ ...r, [id]: token }));
        clearTimeout(timers.current[id]);
        timers.current[id] = setTimeout(() => hide(id), REVEAL_SECONDS * 1000);
    };

    const copyToken = async (id) => {
        const token = revealed[id] || await getToken(id);   // copying does not have to show it
        if (!token) return;
        if (await copyText(token)) toast.success('API token copied'); else toast.error('Could not copy');
    };
    const copyId = async (text, label) => {
        if (await copyText(text)) toast.success(`${label} copied`); else toast.error('Could not copy');
    };

    const check = async (row) => {
        mark(row._id, true);
        const r = await revalidateCredential(row._id);
        mark(row._id, false);
        if (!r.ok) { if (r.locked) onLocked(); else toast.error(r.error); return; }
        setRows((list) => list.map((x) => (x._id === row._id ? r.data.credential : x)));
        if (r.data.valid) toast.success(`The token of ${row.tenantName} is valid.`); else toast.error(`${row.tenantName}: ${r.data.error}`);
    };

    const remove = async (row) => {
        const ok = await confirmDialog({
            title: 'Delete saved credential?',
            message: `The saved API token of "${row.tenantName}" is deleted from the database. ChirpStack hides a key after it was created, so you cannot read it again unless you saved it elsewhere. The key itself stays valid in ChirpStack.`,
            confirmText: 'Delete', variant: 'danger',
        });
        if (!ok) return;
        mark(row._id, true);
        const r = await deleteCredential(row._id);
        mark(row._id, false);
        if (!r.ok) { if (r.locked) onLocked(); else toast.error(r.error); return; }
        hide(row._id);
        setRows((list) => list.filter((x) => x._id !== row._id));
        toast.success(`${row.tenantName} deleted.`);
    };

    const saved = (row) => {
        hide(row._id);   // an edited entry never keeps showing the old token
        setForm(null);
        setRows((list) => {
            const l = list || [];
            return l.some((x) => x._id === row._id) ? l.map((x) => (x._id === row._id ? row : x)) : [...l, row].sort((a, b) => a.tenantName.localeCompare(b.tenantName));
        });
    };

    if (rows === null) return <p className="text-[color:var(--c-muted)]">Loading...</p>;

    return (
        <div className="min-w-0">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 text-[color:var(--c-accent2)]">
                    <KeyIcon />
                    <h3 className="m-0 text-[17px] max-[480px]:text-[16px] font-bold text-[color:var(--c-text)]">Tenant Keys</h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {!form && <button type="button" onClick={() => setForm('new')} className={`${BTN_PRIMARY} h-9! px-4!`}>+ Add Tenant</button>}
                    <button type="button" onClick={onLockNow} className="inline-flex items-center gap-1.5 h-9 py-0 px-3.5 font-[inherit] text-[13px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] rounded-[4px] cursor-pointer hover:border-[color:var(--c-accent2)]">
                        <PadlockIcon size={15} /> Lock
                    </button>
                </div>
            </div>
            <p className="mt-1 mx-0 mb-4 text-[14px] max-[480px]:text-[13px] text-[color:var(--c-muted)]">
                Create a tenant and an API key in ChirpStack, then save the Tenant ID and the key here. ChirpStack shows a key only once; saved keys are stored encrypted on the server and can be shown or copied again whenever you need them.
            </p>
            {loadError && <p className="mt-0 mx-0 mb-4 text-[13px] font-semibold text-[color:var(--c-danger)]" role="alert">{loadError}</p>}

            {form && <CredentialForm key={form === 'new' ? 'new' : form._id} editing={form === 'new' ? null : form} onSaved={saved} onCancel={() => setForm(null)} onLocked={onLocked} />}

            {rows.length === 0 && !form ? (
                <div className="py-10 text-center text-[14px] text-[color:var(--c-muted)] border border-dashed border-[color:var(--c-border)] rounded-[8px]">
                    No tenant saved yet. Click <strong>Add Tenant</strong> to save the first one.
                </div>
            ) : rows.length > 0 && (
                <div className="overflow-x-auto border border-[color:var(--c-border)] rounded-[8px]">
                    <table className="w-full border-collapse text-[13px] text-[color:var(--c-text)]">
                        <thead>
                            <tr className="text-left bg-[color:var(--c-surface-2)] text-[11px] uppercase tracking-[0.04em] text-[color:var(--c-muted)]">
                                {['Tenant Name', 'Tenant ID', 'API Key ID', 'API Token', 'Status', 'Actions'].map((h) => <th key={h} className="py-2.5 px-3 font-bold whitespace-nowrap">{h}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const shown = revealed[row._id];
                                const st = describeValidation(row);
                                const b = !!busy[row._id];
                                return (
                                    <tr key={row._id} className="border-t border-[color:var(--c-border)] align-middle">
                                        <td className="py-2.5 px-3 font-semibold">{row.tenantName}</td>
                                        <td className="py-2.5 px-3">
                                            <span className="[font-family:Consolas,_Menlo,_monospace] text-[12px] break-all">{row.tenantId}</span>{' '}
                                            <button type="button" className={SMALL} onClick={() => copyId(row.tenantId, 'Tenant ID')} aria-label={`Copy Tenant ID of ${row.tenantName}`}>Copy</button>
                                        </td>
                                        <td className="py-2.5 px-3 [font-family:Consolas,_Menlo,_monospace] text-[12px] break-all">{row.apiKeyId || <span className="text-[color:var(--c-muted)] [font-family:inherit]">not available</span>}</td>
                                        <td className="py-2.5 px-3 min-w-[260px] max-w-[420px]">
                                            <div className="[font-family:Consolas,_Menlo,_monospace] text-[12px] break-all mb-1.5" aria-live="polite">{shown || MASK}</div>
                                            <div className="flex gap-1.5 flex-wrap">
                                                {shown
                                                    ? <button type="button" className={SMALL} onClick={() => hide(row._id)}>Hide</button>
                                                    : <button type="button" className={SMALL} disabled={b} onClick={() => show(row._id)}>{b ? '...' : 'Show'}</button>}
                                                <button type="button" className={SMALL} disabled={b} onClick={() => copyToken(row._id)}>Copy</button>
                                            </div>
                                            {shown && <p className="mt-1 mx-0 mb-0 text-[11px] text-[color:var(--c-muted)]">Hides itself after {REVEAL_SECONDS} seconds.</p>}
                                        </td>
                                        <td className={`py-2.5 px-3 text-[12px] font-semibold ${TONE[st.tone]}`}>{st.text}</td>
                                        <td className="py-2.5 px-3">
                                            <div className="flex gap-1.5 flex-wrap">
                                                <button type="button" className={SMALL} disabled={b} onClick={() => check(row)}>Validate</button>
                                                <button type="button" className={SMALL} disabled={b} onClick={() => { hide(row._id); setForm(row); }}>Edit</button>
                                                <button type="button" className={`${SMALL} text-[color:var(--c-danger)]!`} disabled={b} onClick={() => remove(row)}>Delete</button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

export default function TenantCredentialsTab() {
    return <UnlockGate title="Tenant Keys">{({ onLocked, onLockNow }) => <CredentialsManager onLocked={onLocked} onLockNow={onLockNow} />}</UnlockGate>;
}
