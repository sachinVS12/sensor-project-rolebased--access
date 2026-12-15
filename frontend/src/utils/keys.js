// Random identifiers for LoRaWAN devices, made in the browser with crypto.getRandomValues (never Math.random).

export function randomHex(bytes) {
    const a = new Uint8Array(bytes);
    globalThis.crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const generateEui = () => randomHex(8);        // Device EUI / Join EUI: EUI64 = 8 bytes = 16 hex characters
export const generateAppKey = () => randomHex(16);    // Application Key: 128 bit = 32 hex characters

export const isEui = (v) => /^[0-9a-fA-F]{16}$/.test(String(v || '').trim());
export const isAppKey = (v) => /^[0-9a-fA-F]{32}$/.test(String(v || '').trim());

// Copy to the clipboard. navigator.clipboard only works on https / localhost, so fall back to a hidden textarea.
export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const t = document.createElement('textarea');
            t.value = text;
            t.style.position = 'fixed';
            t.style.opacity = '0';
            document.body.appendChild(t);
            t.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(t);
            return ok;
        } catch {
            return false;
        }
    }
}
