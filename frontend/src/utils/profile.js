// The Admin Profile of the signed-in user (Settings > Admin Profile). Saved on the server (GET / PUT /api/profile).
export const PROFILE_EVENT = 'profile-update';          // window event: detail = the saved profile; the sidebar and the top bar listen
export const MAX_PHOTO_BYTES = 1024 * 1024;              // 1 MB, the same limit the server enforces
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/gif'];

// "Admin User" -> "AU", "admin" -> "A", "" -> "?"
export function initialsOf(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    const first = Array.from(words[0])[0];
    const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : '';
    return (first + last).toUpperCase();
}

// the saved profile, or null when it could not be read
export async function fetchProfile() {
    try {
        const res = await fetch('/api/profile');
        if (!res.ok) return null;
        const p = await res.json();
        return { fullName: p.fullName || '', email: p.email || '', addressLabel: p.addressLabel || '', address: p.address || '', photo: p.photo || '' };
    } catch {
        return null;
    }
}

// { ok: true, profile } or { ok: false, error }
export async function saveProfile(profile) {
    try {
        const res = await fetch('/api/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(profile),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'The profile could not be saved.' };
        return { ok: true, profile: body };
    } catch {
        return { ok: false, error: 'Could not reach the server.' };
    }
}
