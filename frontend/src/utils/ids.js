// Small helpers for the IDs the screens pass around (see docs/API.md, "IDs").

// ChirpStack UUIDs and DevEUIs are compared without caring about upper / lower case
export const sameId = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// a DevEUI as it is sent in a query string
export const euiParam = (eui) => encodeURIComponent(String(eui || '').trim().toLowerCase());

// an API list reply that is an array, otherwise an empty list (an error reply is an object)
export const asList = (body) => (Array.isArray(body) ? body : []);
