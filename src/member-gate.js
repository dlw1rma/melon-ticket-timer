const TMGate = (() => {
  const GRACE_MS = 72 * 60 * 60 * 1000;
  const SKEW_MS = 10 * 60 * 1000;

  function ok(auth, now) {
    const t = typeof now === 'number' ? now : Date.now();
    if (!auth || typeof auth !== 'object') return false;
    if (typeof auth.token !== 'string' || !auth.token) return false;
    if (auth.mustChange) return false;
    const exp = Number(auth.expiresAt || 0);
    if (exp > 0 && t >= exp) return false;
    const age = t - Number(auth.checkedAt || 0);
    return age > -SKEW_MS && age <= GRACE_MS;
  }

  return { ok };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TMGate;
