// Consent before contact (MVP Profile 0.3: an interactive runtime identifies the external origin and the purpose of
// the contact and gets the visitor's approval first; any relaxation must be the visitor's own explicit choice).
// One approval covers the origins it named for the rest of this visit, because the visitor chose that on the dialog
// that listed them. A new origin is asked about separately. Nothing is stored: a reload asks again.
export function createConsent({ ask }) {
  const allowed = new Set();
  return {
    approved: origin => allowed.has(origin),
    // context is passed to ask as is, e.g. { onScreen: true } when the visitor pressed a button whose own text named
    // these origins and this purpose, so the page does not ask the same question twice.
    async allow(origins, purpose, context = {}) {
      const missing = [...new Set(origins)].filter(origin => !allowed.has(origin));
      if (!missing.length) return true;
      const ok = Boolean(await ask({ ...context, origins: missing, purpose }));
      if (ok) for (const origin of missing) allowed.add(origin);
      return ok;
    }
  };
}
