import { useEffect, useRef, useState } from 'react';
import { toast } from '../../utils/toast';
import { PROFILE_EVENT, fetchProfile, saveProfile, initialsOf, MAX_PHOTO_BYTES, PHOTO_TYPES } from '../../utils/profile';

// Settings > Admin Profile (Profile for a manager / user): photo, display name, e-mail and address of the signed-in user (saved on the server, API /api/profile).
const EMPTY = { fullName: '', email: '', addressLabel: '', address: '', photo: '' };

const LABEL = 'block mb-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[color:var(--c-muted)]';
const FIELD = 'block w-full h-10 py-0 px-3 m-0 box-border border border-[color:var(--c-border)] rounded-[4px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface-2)] outline-none [transition:border-color_0.15s,_background-color_0.15s] focus:border-[color:var(--c-accent2)] focus:bg-[color:var(--c-surface)]';

const UserIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </svg>
);
const UploadIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
);
const CheckIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
    </svg>
);

export default function AdminProfileTab({ username = '', defaultName = '', defaultEmail = '' }) {
    const [form, setForm] = useState(EMPTY);
    const [loaded, setLoaded] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState({});
    const fileRef = useRef(null);

    useEffect(() => {
        let alive = true;
        fetchProfile().then((p) => {
            if (!alive) return;
            // nothing saved yet: start from the name of the account (and its e-mail, for a manager / user)
            const name = defaultName || username;
            setForm(p ? { ...p, fullName: p.fullName || name, email: p.email || defaultEmail } : { ...EMPTY, fullName: name, email: defaultEmail });
            setLoaded(true);
        });
        return () => { alive = false; };
    }, [username, defaultName, defaultEmail]);

    const setField = (key) => (e) => {
        setForm((f) => ({ ...f, [key]: e.target.value }));
        setErrors((er) => ({ ...er, [key]: undefined }));
    };

    const pickPhoto = (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';   // picking the same file again still fires
        if (!file) return;
        if (!PHOTO_TYPES.includes(file.type)) { toast.warning('Choose a JPG, PNG or GIF image.'); return; }
        if (file.size > MAX_PHOTO_BYTES) { toast.warning('The photo is larger than 1 MB. Choose a smaller one.'); return; }
        const reader = new FileReader();
        reader.onload = () => setForm((f) => ({ ...f, photo: String(reader.result) }));
        reader.onerror = () => toast.error('Could not read that file.');
        reader.readAsDataURL(file);
    };

    const submit = async (e) => {
        e.preventDefault();
        const next = {};
        if (!form.fullName.trim()) next.fullName = 'Enter your full name';
        if (!form.email.trim()) next.email = 'Enter your email address';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Enter a valid email address';
        setErrors(next);
        if (Object.keys(next).length) return;
        setSaving(true);
        const result = await saveProfile(form);
        setSaving(false);
        if (result.ok) {
            setForm(result.profile);
            window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: result.profile }));   // the sidebar and the top bar show the new name / photo
            toast.success('Profile saved.');
        } else {
            toast.error(result.error);
        }
    };

    const initials = initialsOf(form.fullName || username);
    const fieldClass = (key) => `${FIELD} ${errors[key] ? 'border-[color:var(--c-danger)]!' : ''}`;

    return (
        <form onSubmit={submit} noValidate className="min-w-0 max-w-[820px]" aria-busy={!loaded}>
            <div className="flex items-center gap-2.5 text-[color:var(--c-accent2)]">
                <UserIcon />
                <h3 className="m-0 text-[17px] max-[480px]:text-[16px] font-bold text-[color:var(--c-text)]">Personal Profile Information</h3>
            </div>
            <p className="mt-1 mx-0 mb-4 text-[14px] max-[480px]:text-[13px] text-[color:var(--c-muted)]">Manage your photo, display name, and contact information.</p>
            <hr className="m-0 border-0 border-t border-t-[color:var(--c-border)]" />

            <div className="flex items-center gap-5 max-[480px]:gap-4 flex-wrap py-5">
                <div className="w-20 h-20 shrink-0 rounded-[50%] overflow-hidden flex items-center justify-center bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] text-[28px] font-extrabold [box-shadow:0_0_0_3px_var(--c-surface),_0_4px_14px_rgba(15,_23,_42,_0.3)]">
                    {form.photo
                        ? <img src={form.photo} alt="Your profile photo" className="w-full h-full object-cover" />
                        : <span aria-hidden="true">{initials}</span>}
                </div>
                <div className="min-w-0">
                    <div className="flex items-center gap-3 flex-wrap">
                        <button
                            type="button"
                            onClick={() => fileRef.current && fileRef.current.click()}
                            className="inline-flex items-center gap-2 h-9 py-0 px-4 font-[inherit] text-[14px] font-semibold text-[color:var(--c-text)] bg-[color:var(--c-tint)] border border-[color:var(--c-border)] rounded-[2px] cursor-pointer rounded-[4px] hover:border-[color:var(--c-accent2)]"
                        >
                            <UploadIcon /> Upload Photo
                        </button>
                        {form.photo && (
                            <button
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, photo: '' }))}
                                className="h-9 py-0 px-3 font-[inherit] text-[13px] font-semibold text-[color:var(--c-danger)] bg-transparent border-none cursor-pointer hover:underline"
                            >
                                Remove
                            </button>
                        )}
                    </div>
                    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif" onChange={pickPhoto} className="hidden" aria-label="Upload photo" />
                    <p className="mt-2 mx-0 mb-0 text-[12px] text-[color:var(--c-muted)]">JPG, PNG or GIF. Maximum file size 1MB.</p>
                </div>
            </div>

            <div className="grid grid-cols-2 max-[700px]:grid-cols-1 gap-x-5 gap-y-4">
                <div className="min-w-0">
                    <label className={LABEL} htmlFor="profile-name">Full Name <span className="text-[color:var(--c-danger)]" aria-hidden="true">*</span></label>
                    <input id="profile-name" className={fieldClass('fullName')} type="text" maxLength={100} autoComplete="name" required aria-invalid={!!errors.fullName} value={form.fullName} onChange={setField('fullName')} />
                    {errors.fullName && <p className="mt-1 mx-0 mb-0 text-[12px] text-[color:var(--c-danger)]" role="alert">{errors.fullName}</p>}
                </div>
                <div className="min-w-0">
                    <label className={LABEL} htmlFor="profile-email">Email Address <span className="text-[color:var(--c-danger)]" aria-hidden="true">*</span></label>
                    <input id="profile-email" className={fieldClass('email')} type="email" maxLength={254} autoComplete="email" required aria-invalid={!!errors.email} value={form.email} onChange={setField('email')} />
                    {errors.email && <p className="mt-1 mx-0 mb-0 text-[12px] text-[color:var(--c-danger)]" role="alert">{errors.email}</p>}
                </div>
                <div className="min-w-0">
                    <label className={LABEL} htmlFor="profile-label">Address Label</label>
                    <input id="profile-label" className={FIELD} type="text" maxLength={100} placeholder="e.g. Headquarters / Plant 1" value={form.addressLabel} onChange={setField('addressLabel')} />
                </div>
                <div className="min-w-0">
                    <label className={LABEL} htmlFor="profile-address">Full Address</label>
                    <input id="profile-address" className={FIELD} type="text" maxLength={300} autoComplete="street-address" placeholder="Physical location or facility address" value={form.address} onChange={setField('address')} />
                </div>
            </div>

            <hr className="mt-6 mx-0 mb-4 border-0 border-t border-t-[color:var(--c-border)]" />
            <div className="flex justify-end">
                <button
                    type="submit"
                    disabled={saving || !loaded}
                    className="inline-flex items-center justify-center gap-2 h-10 py-0 px-6 max-[480px]:w-full font-[inherit] text-[13px] font-bold uppercase tracking-[0.05em] text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)] border-none rounded-[4px] cursor-pointer hover:bg-[color:var(--c-accent-hover)] disabled:opacity-[0.65] disabled:cursor-default"
                >
                    <CheckIcon /> {saving ? 'Saving...' : 'Save Profile'}
                </button>
            </div>
        </form>
    );
}
