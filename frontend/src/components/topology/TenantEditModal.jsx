import { useState } from 'react';
import Modal from '../common/Modal';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../common/modalClasses';
import { updateCredential } from '../../utils/tenantCredentials';
import { unlockChirpstack } from '../../utils/chirpstackSettings';

// "Edit Tenant" pop-up of the Topology canvas (opened from the gear of a box). It changes the saved tenant of Settings > Tenant Keys,
// so the new name shows in the Tenant drop-down above the canvas and on the Network page at once.
// The Tenant ID is shown but not editable: it is the ID ChirpStack gave the tenant, and the drawing is stored under it.
// Settings > Tenant Keys is behind the admin password: when the server asks for it, the field appears here (the same unlock as the Settings tab).
// The pop-up has the X button of the common Modal; Esc and a click outside close it too.

const FIELD = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none focus:border-[color:var(--c-accent)]';
const LABEL = 'block mb-1 text-[12px] font-bold text-[color:var(--c-muted)]';

export default function TenantEditModal({ tenant, onClose, onSaved, onUnlocked }) {
    const [name, setName] = useState(tenant.name || '');
    const [password, setPassword] = useState('');
    const [needPw, setNeedPw] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const saved = !!tenant.credentialId;

    const submit = async (e) => {
        e.preventDefault();
        const clean = name.trim().replace(/\s+/g, ' ');
        if (!clean) { setError('Enter the Tenant Name'); return; }
        if (clean.length > 100) { setError('The Tenant Name is too long (100 characters at most)'); return; }
        if (clean === (tenant.name || '')) { onClose(); return; }
        if (needPw && !password) { setError('Enter the admin password'); return; }
        setBusy(true);
        setError('');
        if (needPw) {
            const u = await unlockChirpstack(password);
            setPassword('');   // never keep it in the page
            if (!u.ok) { setBusy(false); setError(u.error); return; }
            onUnlocked();
        }
        const r = await updateCredential(tenant.credentialId, { tenantName: clean, tenantId: tenant.id });
        setBusy(false);
        if (r.ok) { onSaved({ id: tenant.id, name: r.data.tenantName || clean }); return; }
        if (r.locked) { setNeedPw(true); setError(''); return; }
        setError(r.error);
    };

    return (
        <Modal title="Edit Tenant" subtitle="The change shows in the Tenant drop-down and on the Network page." onClose={onClose} maxWidth="460px">
            {saved ? (
                <form onSubmit={submit} noValidate className="flex flex-col gap-4">
                    <div>
                        <label htmlFor="tenant-edit-name" className={LABEL}>Tenant Name</label>
                        <input id="tenant-edit-name" className={`${FIELD} ${error && !needPw ? 'border-[color:var(--c-danger)]' : 'border-[color:var(--c-border-strong)]'}`} autoFocus maxLength={100} value={name} onChange={(e) => { setName(e.target.value); setError(''); }} />
                    </div>
                    <div>
                        <label htmlFor="tenant-edit-id" className={LABEL}>Tenant ID</label>
                        <input id="tenant-edit-id" className={`${FIELD} font-mono text-[12px] border-[color:var(--c-border)] bg-[color:var(--c-surface-2)] cursor-default`} readOnly value={tenant.id} />
                        <p className="m-0 mt-1 text-[12px] text-[color:var(--c-muted)]">The Tenant ID comes from ChirpStack and cannot be changed here.</p>
                    </div>
                    {needPw && (
                        <div>
                            <label htmlFor="tenant-edit-pw" className={LABEL}>Admin password</label>
                            <input id="tenant-edit-pw" className={`${FIELD} ${error ? 'border-[color:var(--c-danger)]' : 'border-[color:var(--c-border-strong)]'}`} type="password" autoFocus autoComplete="new-password" spellCheck={false} maxLength={1000} placeholder="Enter the password" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
                        </div>
                    )}
                    {error && <p className="m-0 text-[12px] text-[color:var(--c-danger)]" role="alert">{error}</p>}
                    <div className="flex justify-end gap-2.5">
                        <button type="button" className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`} onClick={onClose} disabled={busy}>Cancel</button>
                        <button type="submit" className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} disabled:opacity-60`} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                    </div>
                </form>
            ) : (
                <div className="flex flex-col gap-4">
                    <p className="m-0 text-[13px] leading-normal text-[color:var(--c-text-2)]">This tenant is not saved in Settings &gt; Tenant Keys, so it cannot be renamed here. Save it there with its API key first.</p>
                    <div className="flex justify-end"><button type="button" className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`} onClick={onClose}>Close</button></div>
                </div>
            )}
        </Modal>
    );
}
