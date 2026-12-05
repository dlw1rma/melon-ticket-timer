const Member = (() => {
  const SERVER = 'https://ticket-macro.tpgks2020.workers.dev';
  const KEY = 'auth';
  const TIMEOUT_MS = 8000;
  const QUICK_MS = 3000;
  const RECHECK_MS = 6 * 60 * 60 * 1000;
  const FRESH_MS = 60 * 1000;
  const GRACE_MS = 72 * 60 * 60 * 1000;
  const RETRY_MS = 5 * 60 * 1000;
  const SKEW_MS = 10 * 60 * 1000;
  const SITES = ['melon', 'ticketlink', 'nol'];
  const NEED_LOGIN = '로그인이 필요해요';
  const NEED_PASSWORD = '비밀번호를 바꿔 주세요';
  const OFFLINE = '서버에 연결하지 못했어요';
  const CODE_RE = /^TM1\.[A-Za-z0-9_-]{10,12000}$/;
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

  function deviceLabel(ua) {
    const s = String(ua || '');
    let browser = 'Chrome';
    if (/Edg\//.test(s)) browser = 'Edge';
    else if (/Whale\//.test(s)) browser = 'Whale';
    else if (/OPR\//.test(s)) browser = 'Opera';
    let os = '';
    if (/Windows/.test(s)) os = 'Windows';
    else if (/CrOS/.test(s)) os = 'ChromeOS';
    else if (/Android/.test(s)) os = 'Android';
    else if (/Macintosh|Mac OS X/.test(s)) os = 'Mac';
    else if (/Linux/.test(s)) os = 'Linux';
    return (os ? `${browser} · ${os}` : browser).slice(0, 40);
  }

  const clean = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

  function serverMessage(res) {
    return res && res.data && typeof res.data.message === 'string' ? clean(res.data.message, 100) : '';
  }

  function errorCode(res) {
    return res && res.data && typeof res.data.error === 'string' ? res.data.error : '';
  }

  function lockedMessage(res) {
    const sec = Number(res && res.data && res.data.retryAfterSec);
    if (Number.isFinite(sec) && sec > 0) return `너무 많이 틀렸어요. ${Math.ceil(sec / 60)}분 뒤에 다시 해 주세요`;
    return '너무 많이 틀렸어요. 잠시 뒤에 다시 해 주세요';
  }

  function cleanPost(p) {
    if (!p || typeof p !== 'object') return null;
    const id = typeof p.id === 'string' && ID_RE.test(p.id) ? p.id : '';
    const code = typeof p.code === 'string' && CODE_RE.test(p.code) ? p.code : '';
    if (!id || !code || !SITES.includes(p.site)) return null;
    return {
      id,
      site: p.site,
      title: clean(p.title, 40),
      code,
      author: clean(p.author, 20),
      createdAt: Number.isFinite(Number(p.createdAt)) ? Number(p.createdAt) : 0,
      mine: p.mine === true,
    };
  }

  function view(a) {
    if (!a) return { loggedIn: false, username: '', role: '', mustChange: false };
    return { loggedIn: true, username: a.username, role: a.role, mustChange: !!a.mustChange };
  }

  function userFields(user, fallbackName) {
    return {
      username: clean(user && user.username, 20) || clean(fallbackName, 20),
      role: user && user.role === 'admin' ? 'admin' : 'member',
      mustChange: !!(user && user.mustChangePassword),
    };
  }

  function create(deps) {
    const store = deps.storage;
    const fetchFn = deps.fetch;
    const now = deps.now || (() => Date.now());
    const later = deps.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const cancel = deps.clearTimeout || ((id) => clearTimeout(id));
    const device = clean(deps.device || deviceLabel(typeof navigator !== 'undefined' ? navigator.userAgent : ''), 40);
    let offlineAt = 0;

    async function load() {
      try {
        const a = (await store.get(KEY))[KEY];
        return a && typeof a === 'object' && typeof a.token === 'string' && a.token ? a : null;
      } catch (e) {
        return null;
      }
    }

    async function patch(token, changes) {
      const cur = await load();
      if (!cur || cur.token !== token) return cur;
      const next = { ...cur, ...changes };
      await store.set({ [KEY]: next });
      return next;
    }

    async function drop(token) {
      const cur = await load();
      if (cur && (token === undefined || cur.token === token)) await store.remove(KEY);
    }

    async function request(method, path, opts) {
      const o = opts || {};
      const ctrl = new AbortController();
      const timer = later(() => ctrl.abort(), o.timeout || TIMEOUT_MS);
      const headers = {};
      if (o.token) headers.Authorization = 'Bearer ' + o.token;
      if (o.body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
      try {
        const res = await fetchFn(SERVER + path, {
          method,
          headers,
          body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
          signal: ctrl.signal,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        });
        let data = null;
        if (res.status !== 204) {
          try { data = await res.json(); } catch (e) { data = null; }
        }
        return { status: res.status, data };
      } catch (e) {
        return { status: 0, data: null };
      } finally {
        cancel(timer);
      }
    }

    async function authed(method, path, body) {
      const a = await load();
      if (!a) return { status: 401, data: null };
      const res = await request(method, path, { token: a.token, body });
      if (res.status === 401) await drop(a.token);
      else if (res.status === 403 && errorCode(res) === 'must_change_password') await patch(a.token, { mustChange: true });
      return res;
    }

    function fail(res, fallback) {
      if (res.status === 401) return { success: false, needLogin: true, message: NEED_LOGIN };
      if (res.status === 403 && errorCode(res) === 'must_change_password') return { success: false, needLogin: true, message: NEED_PASSWORD };
      if (res.status === 0) return { success: false, message: OFFLINE };
      return { success: false, message: serverMessage(res) || fallback };
    }

    async function check(a, timeout) {
      const res = await request('GET', '/api/me', { token: a.token, timeout });
      if (res.status === 200 && res.data && res.data.user) {
        offlineAt = 0;
        const expiresAt = Number(res.data.expiresAt);
        const next = await patch(a.token, {
          ...userFields(res.data.user, a.username),
          expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : a.expiresAt,
          checkedAt: now(),
        });
        return next ? { state: 'ok', auth: next } : { state: 'denied' };
      }
      if (res.status === 401) {
        await drop(a.token);
        return { state: 'denied' };
      }
      offlineAt = now();
      return { state: 'offline', auth: a };
    }

    function ageOf(a, t) {
      return t - Number(a.checkedAt || 0);
    }

    function expired(a, t) {
      const exp = Number(a.expiresAt || 0);
      return exp > 0 && t >= exp;
    }

    function stale(a, t) {
      const age = ageOf(a, t);
      return !(age > -SKEW_MS && age < RECHECK_MS) || expired(a, t);
    }

    function inGrace(a, t) {
      const age = ageOf(a, t);
      return age > -SKEW_MS && age <= GRACE_MS && !expired(a, t);
    }

    const deny = (error) => ({ ok: false, needLogin: true, error });

    async function requireAuth() {
      const a = await load();
      if (!a) return deny(NEED_LOGIN);
      const t = now();
      const age = ageOf(a, t);
      if (age > -SKEW_MS && age < FRESH_MS && !expired(a, t)) {
        return a.mustChange ? deny(NEED_PASSWORD) : { ok: true };
      }
      const recent = offlineAt && t - offlineAt >= 0 && t - offlineAt < RETRY_MS;
      const r = recent ? { state: 'offline', auth: a } : await check(a, QUICK_MS);
      if (r.state === 'denied') return deny(NEED_LOGIN);
      if (r.state === 'offline' && !inGrace(a, t)) return deny(NEED_LOGIN);
      if (r.auth.mustChange) return deny(NEED_PASSWORD);
      return { ok: true };
    }

    async function quietCheck(force) {
      const a = await load();
      if (!a) return 'none';
      if (!force && !stale(a, now())) return 'fresh';
      return (await check(a, TIMEOUT_MS)).state;
    }

    async function status(fresh) {
      const a = await load();
      if (fresh && a) await check(a, TIMEOUT_MS);
      return view(await load());
    }

    async function login(username, password) {
      const name = clean(username, 40);
      const pass = typeof password === 'string' ? password : '';
      if (!name || !pass) return { success: false, message: '아이디와 비밀번호를 넣어 주세요' };
      if (pass.length > 200) return { success: false, message: '아이디나 비밀번호가 틀렸어요' };
      const res = await request('POST', '/api/login', { body: { username: name, password: pass, client: 'ext', device } });
      if (res.status === 200 && res.data && typeof res.data.token === 'string' && res.data.token && res.data.user) {
        const expiresAt = Number(res.data.expiresAt);
        const a = {
          token: res.data.token,
          ...userFields(res.data.user, name),
          expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
          checkedAt: now(),
        };
        await store.set({ [KEY]: a });
        offlineAt = 0;
        const v = view(a);
        return { success: true, user: { username: v.username, role: v.role, mustChange: v.mustChange } };
      }
      if (res.status === 0) return { success: false, message: OFFLINE };
      if (res.status === 429) return { success: false, message: lockedMessage(res) };
      if (res.status === 401) return { success: false, message: '아이디나 비밀번호가 틀렸어요' };
      return { success: false, message: serverMessage(res) || '로그인하지 못했어요' };
    }

    async function logout() {
      const a = await load();
      await drop();
      if (a) await request('POST', '/api/logout', { token: a.token });
      return { success: true };
    }

    async function changePassword(oldPassword, newPassword) {
      const a = await load();
      if (!a) return { success: false, needLogin: true, message: NEED_LOGIN };
      const oldPw = typeof oldPassword === 'string' ? oldPassword : '';
      const newPw = typeof newPassword === 'string' ? newPassword : '';
      if (!oldPw) return { success: false, message: '지금 비밀번호를 넣어 주세요' };
      if (newPw.length < 8 || newPw.length > 64) return { success: false, message: '새 비밀번호는 8~64자로 해 주세요' };
      if (newPw.toLowerCase() === String(a.username || '').toLowerCase()) return { success: false, message: '아이디와 다르게 해 주세요' };
      if (newPw === oldPw) return { success: false, message: '지금과 다른 비밀번호로 해 주세요' };
      const res = await request('POST', '/api/password', { token: a.token, body: { oldPassword: oldPw, newPassword: newPw } });
      if (res.status === 204 || res.status === 200) {
        await patch(a.token, { mustChange: false, checkedAt: now() });
        return { success: true };
      }
      if (res.status === 401 && errorCode(res) === 'bad_credentials') return { success: false, message: '지금 비밀번호가 틀렸어요' };
      if (res.status === 401) {
        await drop(a.token);
        return { success: false, needLogin: true, message: NEED_LOGIN };
      }
      if (res.status === 429) return { success: false, message: lockedMessage(res) };
      if (res.status === 0) return { success: false, message: OFFLINE };
      return { success: false, message: serverMessage(res) || '바꾸지 못했어요' };
    }

    async function boardList(site) {
      if (!SITES.includes(site)) return { success: false, message: '알 수 없는 예매처예요' };
      const res = await authed('GET', '/api/posts?site=' + encodeURIComponent(site));
      if (res.status === 200 && res.data && Array.isArray(res.data.posts)) {
        return { success: true, posts: res.data.posts.map(cleanPost).filter((p) => p && p.site === site) };
      }
      return fail(res, '글을 불러오지 못했어요');
    }

    async function boardPost(site, title, code) {
      if (!SITES.includes(site)) return { success: false, message: '알 수 없는 예매처예요' };
      const t = clean(title, 40);
      if (!t) return { success: false, message: '제목을 넣어 주세요' };
      if (typeof code !== 'string' || !CODE_RE.test(code)) return { success: false, message: '세팅이 너무 커요' };
      const res = await authed('POST', '/api/posts', { site, title: t, code });
      if ((res.status === 201 || res.status === 200) && res.data) {
        const post = cleanPost(res.data.post);
        if (post) return { success: true, post };
      }
      return fail(res, '올리지 못했어요');
    }

    async function boardDelete(id) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return { success: false, message: '지울 글이 없어요' };
      const res = await authed('DELETE', '/api/posts/' + encodeURIComponent(id));
      if (res.status === 204 || res.status === 200) return { success: true };
      if (res.status === 404) return { success: false, message: '이미 지워졌거나 지울 수 없는 글이에요' };
      return fail(res, '지우지 못했어요');
    }

    async function release() {
      if (!(await load())) return { ok: false, loggedOut: true, error: NEED_LOGIN };
      const res = await authed('GET', '/api/release');
      if (res.status === 200 && res.data && typeof res.data.version === 'string' && /^\d+(\.\d+){0,3}$/.test(res.data.version)) {
        return {
          ok: true,
          version: res.data.version,
          size: Number(res.data.size) || 0,
          sha256: typeof res.data.sha256 === 'string' ? res.data.sha256 : '',
          uploadedAt: Number(res.data.uploadedAt) || 0,
        };
      }
      if (res.status === 404) return { ok: true, version: '', none: true };
      if (res.status === 401) return { ok: false, loggedOut: true, error: NEED_LOGIN };
      if (res.status === 0) return { ok: false, error: OFFLINE };
      return { ok: false, error: serverMessage(res) || '서버 응답 ' + res.status };
    }

    async function githubLatest(url) {
      if (!url) return { status: 0 };
      const ctrl = new AbortController();
      const timer = later(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetchFn(url + '?t=' + now(), {
          cache: 'no-store',
          credentials: 'omit',
          signal: ctrl.signal,
          referrerPolicy: 'no-referrer',
        });
        if (!res.ok) return { status: res.status };
        const data = await res.json();
        return { status: 200, version: String((data && data.version) || '') };
      } catch (e) {
        return { status: 0 };
      } finally {
        cancel(timer);
      }
    }

    async function checkLatest(githubUrl) {
      let answered = false;
      if (await load()) {
        const r = await release();
        if (r.ok && r.version) return { ok: true, latest: r.version, source: 'server' };
        answered = !!r.ok;
      }
      const g = await githubLatest(githubUrl);
      if (g.status === 200) return { ok: true, latest: g.version, source: 'github' };
      if (answered || g.status === 404) return { ok: true, latest: '', source: '' };
      return { ok: false, error: g.status ? 'GitHub 응답 ' + g.status : '업데이트 정보를 받지 못했어요' };
    }

    async function updateCredentials() {
      const a = await load();
      return a ? { server: SERVER, token: a.token } : null;
    }

    function handle(msg) {
      switch (msg && msg.action) {
        case 'auth-login': return login(msg.username, msg.password);
        case 'auth-logout': return logout();
        case 'auth-status': return status(!!msg.fresh);
        case 'auth-change-password': return changePassword(msg.oldPassword, msg.newPassword);
        case 'auth-require': return requireAuth().then((r) => (r.ok ? { success: true } : { success: false, needLogin: true, error: r.error }));
        case 'board-list': return boardList(msg.site);
        case 'board-post': return boardPost(msg.site, msg.title, msg.code);
        case 'board-delete': return boardDelete(msg.id);
        default: return null;
      }
    }

    return {
      requireAuth,
      quietCheck,
      status,
      login,
      logout,
      changePassword,
      boardList,
      boardPost,
      boardDelete,
      release,
      checkLatest,
      updateCredentials,
      handle,
    };
  }

  return { SERVER, KEY, SITES, NEED_LOGIN, deviceLabel, create };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Member;
