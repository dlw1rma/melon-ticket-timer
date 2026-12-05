

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

let currentPlatform = 'melon';

const SAVED_LOGIN = 'savedLogin';

const Account = {
  user: null,
  mode: undefined,
  oldPassword: '',
  view: null,

  init() {
    this.view = $('#authView');
    if (!this.view) return;
    $('#loginForm').addEventListener('submit', (e) => { e.preventDefault(); this.login(); });
    $('#pwForm').addEventListener('submit', (e) => { e.preventDefault(); this.changePassword(); });
    $('#pwLogout').addEventListener('click', () => this.logout());
    $('#loginSave').addEventListener('change', () => {
      if (!$('#loginSave').checked) this.saveLogin(null);
    });
    const out = $('#logoutBtn');
    if (out) out.addEventListener('click', () => this.logout());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.auth) this.refresh(false);
    });
    this.refresh(false).then(() => { if (this.user) this.refresh(true); });
  },

  async ask(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      return null;
    }
  },

  async refresh(fresh) {
    this.render(await this.ask({ action: 'auth-status', fresh: !!fresh }));
  },

  render(st) {
    const user = st && st.loggedIn ? st : null;
    this.user = user;
    const name = $('#acctName');
    if (name) name.textContent = user ? user.username : '';
    const box = $('#acctBox');
    if (box) box.hidden = !user;
    this.setMode(!user ? 'login' : user.mustChange ? 'password' : null);
  },

  setMode(mode, error) {
    if (!this.view) return;
    const prev = this.mode;
    this.mode = mode;
    this.view.hidden = !mode;
    $('#loginForm').hidden = mode !== 'login';
    $('#pwForm').hidden = mode !== 'password';
    $('#pwOld').hidden = !!this.oldPassword;
    [...document.body.children].forEach((node) => {
      if (node !== this.view && node.id !== 'notification') node.inert = !!mode;
    });
    if (error !== undefined) $('#loginError').textContent = error;
    if (mode === prev) return;
    if (!mode) this.oldPassword = '';
    if (mode === 'login') {
      if (error === undefined) $('#loginError').textContent = '';
      this.fillSaved().then(() => {
        if (this.mode !== 'login') return;
        const id = $('#loginId');
        const pw = $('#loginPw');
        (!id.value ? id : !pw.value ? pw : $('#loginBtn')).focus();
      });
    } else if (mode === 'password') {
      ['#pwOld', '#pwNew', '#pwNew2'].forEach((sel) => { $(sel).value = ''; });
      $('#pwError').textContent = '';
      (this.oldPassword ? $('#pwNew') : $('#pwOld')).focus();
    }
  },

  async readSaved() {
    try {
      const s = (await chrome.storage.local.get(SAVED_LOGIN))[SAVED_LOGIN];
      return s && typeof s === 'object' ? s : null;
    } catch (e) {
      return null;
    }
  },

  async saveLogin(u, p) {
    const value = u ? { on: true, u, p } : { on: false };
    try { await chrome.storage.local.set({ [SAVED_LOGIN]: value }); } catch (e) {   }
  },

  async fillSaved() {
    const s = await this.readSaved();
    $('#loginSave').checked = !(s && s.on === false);
    if (!s || !s.on) return;
    if (!$('#loginId').value && typeof s.u === 'string') $('#loginId').value = s.u;
    if (!$('#loginPw').value && typeof s.p === 'string') $('#loginPw').value = s.p;
  },

  async login() {
    const id = $('#loginId').value.trim();
    const pw = $('#loginPw').value;
    const btn = $('#loginBtn');
    if (!id || !pw) {
      $('#loginError').textContent = '아이디와 비밀번호를 넣어 주세요';
      return;
    }
    btn.disabled = true;
    $('#loginError').textContent = '';
    this.oldPassword = pw;
    const res = await this.ask({ action: 'auth-login', username: id, password: pw });
    btn.disabled = false;
    if (!res || !res.success) {
      this.oldPassword = '';
      $('#loginError').textContent = (res && res.message) || '로그인하지 못했어요';
      $('#loginPw').select();
      return;
    }
    await this.saveLogin($('#loginSave').checked ? id : null, pw);
    $('#loginPw').value = '';
    if (!(res.user && res.user.mustChange)) this.oldPassword = '';
    this.render({ loggedIn: true, ...res.user });
    if (!this.mode) showNotification('로그인했어요');
  },

  async changePassword() {
    const oldPw = this.oldPassword || $('#pwOld').value;
    const pw = $('#pwNew').value;
    const btn = $('#pwBtn');
    let error = '';
    if (!oldPw) error = '지금 비밀번호를 넣어 주세요';
    else if (pw.length < 8) error = '새 비밀번호는 8자 이상으로 해 주세요';
    else if (pw !== $('#pwNew2').value) error = '두 칸의 비밀번호가 달라요';
    $('#pwError').textContent = error;
    if (error) return;
    btn.disabled = true;
    const res = await this.ask({ action: 'auth-change-password', oldPassword: oldPw, newPassword: pw });
    btn.disabled = false;
    if (!res || !res.success) {
      $('#pwError').textContent = (res && res.message) || '바꾸지 못했어요';
      if (res && res.needLogin) this.refresh(false);
      return;
    }
    this.oldPassword = '';
    ['#pwOld', '#pwNew', '#pwNew2'].forEach((sel) => { $(sel).value = ''; });
    const saved = await this.readSaved();
    if (saved && saved.on && typeof saved.u === 'string') await this.saveLogin(saved.u, pw);
    showNotification('비밀번호를 바꿨어요');
    await this.refresh(false);
  },

  async logout() {
    await this.ask({ action: 'auth-logout' });
    this.oldPassword = '';
    this.render(null);
  },

  async gate() {
    const res = await this.ask({ action: 'auth-require' });
    if (res && res.success) return true;
    if (!(await this.denied(res))) showNotification('잠시 뒤에 다시 해 주세요', true);
    return false;
  },

  async denied(res) {
    if (!res || !res.needLogin) return false;
    const st = await this.ask({ action: 'auth-status' });
    if (st && st.loggedIn && st.mustChange) {
      this.render(st);
    } else {
      this.user = null;
      this.setMode('login', res.error || '로그인이 필요해요');
    }
    return true;
  },
};

Account.init();

const el = {
  statusDot: $('#statusDot'),
  statusText: $('#statusText'),
  currentTime: $('#currentTime'),
  countdown: $('#countdown'),
  targetUrl: $('#targetUrl'),
  targetDate: $('#targetDate'),
  targetTime: $('#targetTime'),
  dateIndex: $('#dateIndex'),
  dateIndexDisplay: $('#dateIndexDisplay'),
  timeIndex: $('#timeIndex'),
  timeIndexDisplay: $('#timeIndexDisplay'),
  refreshOffset: $('#refreshOffset'),
  autoInject: $('#autoInject'),
  injectDelay: $('#injectDelay'),
  playSound: $('#playSound'),
  ocrEnabled: $('#ocrEnabled'),
  ocrAutoSubmit: $('#ocrAutoSubmit'),
  startBtn: $('#startBtn'),
  stopBtn: $('#stopBtn'),
  injectNowBtn: $('#injectNowBtn'),
  startBtnGroup: $('#startBtnGroup'),
  stopBtnGroup: $('#stopBtnGroup'),
  notification: $('#notification'),
  logBox: $('#logBox'),
  debugToggle: $('#debugToggle'),
  debugArrow: $('#debugArrow'),
  debugPanel: $('#debugPanel'),
  debugRefreshBtn: $('#debugRefreshBtn'),
  debugFormFields: $('#debugFormFields'),
  debugGlobals: $('#debugGlobals'),
  debugCaptcha: $('#debugCaptcha'),
  debugQueue: $('#debugQueue'),
  flowMode: $('#flowMode'),
  flowModeDesc: $('#flowModeDesc'),
  gradeMode: $('#gradeMode'),
  gradeKeywords: $('#gradeKeywords'),
  gradeKeywordsGroup: $('#gradeKeywordsGroup'),
  gradePriceOrder: $('#gradePriceOrder'),
  gradePriceGroup: $('#gradePriceGroup'),
  gradeIndexGroup: $('#gradeIndexGroup'),
  gradeIndex: $('#gradeIndex'),
  gradeIndexDisplay: $('#gradeIndexDisplay'),
  zoneKeywords: $('#zoneKeywords'),
  zoneStrict: $('#zoneStrict'),
  seatCount: $('#seatCount'),
  seatCountDisplay: $('#seatCountDisplay'),
  preferConsecutive: $('#preferConsecutive'),
  flowStepper: $('#flowStepper'),
  ocrEngine: $('#ocrEngine'),
  claudeApiKey: $('#claudeApiKey'),
  claudeApiKeyGroup: $('#claudeApiKeyGroup'),
  audioFallbackEnabled: $('#audioFallbackEnabled'),
  preferredRows: $('#preferredRows'),
  targetSeats: $('#targetSeats'),
  excludeZones: $('#excludeZones'),
  seatPosition: $('#seatPosition'),
  edgeTrimPercent: $('#edgeTrimPercent'),
  zoneRetryCount: $('#zoneRetryCount'),
  gradeFallback: $('#gradeFallback'),
  gradeFallbackLimit: $('#gradeFallbackLimit'),
  skipZoneSelection: $('#skipZoneSelection'),
  snipeInterval: $('#snipeInterval'),
  snipeSettingsGroup: $('#snipeSettingsGroup'),
  snipeStatus: $('#snipeStatus'),
  snipeStatusText: $('#snipeStatusText'),
  stopSnipeBtn: $('#stopSnipeBtn'),

  autoPayment: $('#autoPayment'),
  depositBank: $('#depositBank'),
  taxDeduction: $('#taxDeduction'),
  phoneOption: $('#phoneOption'),
  customPhone: $('#customPhone'),
  customPhoneGroup: $('#customPhoneGroup'),
  paymentDetailGroup: $('#paymentDetailGroup'),
};

let countdownInterval = null;

function formatTime(d) {
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function p(n) { return String(n).padStart(2, '0'); }

function formatCountdown(ms) {
  if (ms <= 0) return '00:00:00.000';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mil = ms % 1000;

  if (h >= 100) return `${Math.floor(h / 24)}일 ${p(h % 24)}:${p(m)}:${p(s)}`;
  return `${p(h)}:${p(m)}:${p(s)}.${String(mil).padStart(3, '0')}`;
}

let notificationTimer = null;
function showNotification(msg, isError = false) {
  el.notification.textContent = msg;
  el.notification.className = `notification show${isError ? ' error' : ''}`;

  if (notificationTimer) clearTimeout(notificationTimer);
  notificationTimer = setTimeout(() => { el.notification.className = 'notification'; }, isError ? 5000 : 3000);
}

function appendLog(box, msg, type) {
  if (!box) return;
  const now = new Date();

  let kind = type || '';
  let body = String(msg);
  const lead = body.match(/^\s*(❌|⚠️|✅)/);
  if (!kind && lead) kind = lead[1] === '❌' ? 'error' : (lead[1] === '⚠️' ? 'warn' : 'success');
  body = body.replace(/^(?:\s*(?:\p{Extended_Pictographic}|\uFE0F|\u200D))+\s*/u, '') || body;
  const entry = document.createElement('div');
  entry.className = `log-entry ${kind}`;
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
  const text = document.createElement('span');
  text.className = 'msg';
  text.textContent = body;
  entry.appendChild(time);
  entry.appendChild(text);
  box.appendChild(entry);
  while (box.childElementCount > 300) box.removeChild(box.firstElementChild);
  box.scrollTop = box.scrollHeight;
}

function addLog(msg, type = '') {
  appendLog(el.logBox, msg, type);
}

function setCountdownText(node, text) {
  if (!node || node.dataset.text === text) return;
  node.dataset.text = text;
  if (node.childElementCount !== text.length) {
    node.textContent = '';
    const dot = text.indexOf('.');
    for (let i = 0; i < text.length; i++) {
      const cell = document.createElement('span');
      const ch = text[i];
      cell.className = (/\d/.test(ch) ? 'cd-d' : (ch === ':' || ch === '.' ? 'cd-s' : 'cd-t')) + (dot >= 0 && i >= dot ? ' cd-ms' : '');
      node.appendChild(cell);
    }
  }
  for (let i = 0; i < text.length; i++) {
    const cell = node.children[i];
    if (cell.textContent !== text[i]) cell.textContent = text[i];
  }
}

const clockOffsets = { melon: null, ticketlink: null, nol: null };

function renderClock(node, labelNode, offsetMs) {
  if (!node) return;
  const known = typeof offsetMs === 'number';
  const d = new Date(Date.now() + (known ? offsetMs : 0));
  const text = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${Math.floor(d.getMilliseconds() / 100)}`;
  if (node.textContent !== text) node.textContent = text;
  if (labelNode) {
    const label = known ? '서버 시각' : 'PC 시각';
    if (labelNode.textContent !== label) labelNode.textContent = label;
  }
}

function putCheck(node, cell) {
  if (!node) return;
  node.textContent = cell.text;
  node.style.color = '';
  const row = node.closest('.check');
  if (row) row.dataset.level = cell.level || '';
}

function renderAdvice(listNode, summaryNode, view) {
  const bad = view.advice.filter((line) => line.startsWith('❌')).length;
  const warn = view.advice.length - bad;
  if (listNode) {
    listNode.textContent = '';
    view.advice.forEach((line) => {
      const item = document.createElement('div');
      item.className = 'advice ' + (line.startsWith('❌') ? 'bad' : 'warn');
      item.textContent = line.replace(/^(?:❌|⚠️|✅)\s*/, '');
      listNode.appendChild(item);
    });
  }
  if (summaryNode) {
    summaryNode.dataset.level = view.ready ? 'ok' : (bad ? 'bad' : 'warn');
    summaryNode.textContent = view.ready ? '준비됐어요'
      : (bad ? `해결 필요 ${bad}` + (warn ? ` · 주의 ${warn}` : '') : `주의 ${warn}`);
  }
}

function markAttention(textNode, on, level) {
  const bar = textNode && textNode.closest('.status-bar');
  if (!bar) return;
  if (on) {
    bar.dataset.alert = level === 'error' ? '2' : '1';
    bar.dataset.alertText = textNode.textContent;
  } else {
    delete bar.dataset.alert;
    delete bar.dataset.alertText;
  }
}
document.querySelectorAll('.status-text').forEach((node) => {
  new MutationObserver(() => {
    const bar = node.closest('.status-bar');
    if (bar && bar.dataset.alert && bar.dataset.alertText !== node.textContent) markAttention(node, false);
  }).observe(node, { childList: true, characterData: true, subtree: true });
});

function intOr(value, fallback) {
  const v = parseInt(value, 10);
  return isNaN(v) ? fallback : v;
}

function refreshOrdinals() {
  document.querySelectorAll('[data-ordinal]').forEach((node) => {
    const input = document.getElementById(node.dataset.ordinal);
    const v = parseInt(input && input.value, 10) || 0;
    const text = (v === 0 ? '첫 번째 ' : `${v + 1}번째 `) + node.dataset.unit;
    if (node.textContent !== text) node.textContent = text;
  });
  document.querySelectorAll('[data-ordinal-summary]').forEach((node) => {
    const gate = node.dataset.when && document.getElementById(node.dataset.when);
    let text;
    if (gate && !gate.checked) {
      text = node.dataset.off || '';
    } else {
      text = node.dataset.ordinalSummary.split(',').map((id) => {
        const o = document.querySelector(`[data-ordinal="${id}"]`);
        return o ? o.textContent : '';
      }).filter(Boolean).join(' · ');
    }
    if (node.textContent !== text) node.textContent = text;
  });
}

function syncRelevance() {
  document.querySelectorAll('[data-show-when]').forEach((node) => {
    const [id, values] = node.dataset.showWhen.split('=');
    const sel = document.getElementById(id);
    if (sel) node.hidden = !values.split('|').includes(sel.value);
  });
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function renderTicket(kind) {
  const cfg = {
    melon: { url: '#targetUrl', date: '#targetDate', time: '#targetTime', target: '#melonTicketTarget', when: '#melonTicketWhen',
      id: (u) => { const m = u.match(/[?&]prodId=(\d+)/); return m ? m[1] : null; } },
    ticketlink: { url: '#tlTargetUrl', date: '#tlTargetDate', time: '#tlTargetTime', target: '#tlTicketTarget', when: '#tlTicketWhen',
      id: (u) => extractProductId(u) },
    nol: { url: '#nolTargetUrl', date: '#nolTargetDate', time: '#nolTargetTime', target: '#nolTicketTarget', when: '#nolTicketWhen',
      id: (u) => nolExtractGoodsCode(u) },
  }[kind];
  if (!cfg) return;
  const targetNode = $(cfg.target);
  const whenNode = $(cfg.when);
  if (!targetNode || !whenNode) return;

  const url = ($(cfg.url).value || '').trim();
  const id = url ? cfg.id(url) : null;
  targetNode.textContent = '';
  if (id) {
    const b = document.createElement('b');
    b.textContent = id;
    targetNode.append('상품 ', b);
  } else {
    targetNode.textContent = url ? '주소를 확인해 주세요' : '공연 주소를 넣어 주세요';
  }

  const d = $(cfg.date).value;
  const t = $(cfg.time).value;
  const ts = d && t ? new Date(`${d}T${t}`) : null;
  whenNode.textContent = '';
  if (!ts || isNaN(ts.getTime())) {
    whenNode.className = 'ticket-when empty';
    whenNode.textContent = '오픈 시각을 알려 주세요';
    return;
  }
  const past = ts.getTime() < Date.now() - 60000;
  whenNode.className = 'ticket-when' + (past ? ' past' : '');
  const b = document.createElement('b');
  b.textContent = `${p(ts.getHours())}:${p(ts.getMinutes())}` + (ts.getSeconds() ? `:${p(ts.getSeconds())}` : '');
  const year = ts.getFullYear() !== new Date().getFullYear() ? `${ts.getFullYear()}년 ` : '';
  whenNode.append(`${year}${ts.getMonth() + 1}월 ${ts.getDate()}일 (${WEEKDAYS[ts.getDay()]}) `, b, past ? ' · 이미 지났어요' : '에 열려요');
}

function initSegments() {
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  document.querySelectorAll('select[data-seg]').forEach((sel) => {
    const box = document.createElement('div');
    box.className = 'seg';
    box.setAttribute('role', 'group');
    if (sel.getAttribute('aria-label')) box.setAttribute('aria-label', sel.getAttribute('aria-label'));
    const desc = document.querySelector(`[data-desc-for="${sel.id}"]`);
    const buttons = [...sel.options].map((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = opt.dataset.short || opt.textContent;
      b.dataset.value = opt.value;
      b.addEventListener('click', () => {
        if (sel.disabled || sel.value === opt.value) return;
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      box.appendChild(b);
      return b;
    });
    const sync = () => {
      const now = native.get.call(sel);
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === now)));
      if (desc) {
        const opt = sel.selectedOptions[0];
        desc.textContent = (opt && opt.dataset.desc) || '';
      }
      syncRelevance();
    };
    Object.defineProperty(sel, 'value', {
      configurable: true,
      get() { return native.get.call(sel); },
      set(v) { native.set.call(sel, v); sync(); },
    });
    sel.addEventListener('change', sync);
    sel.hidden = true;
    sel.after(box);
    sync();
  });
}
initSegments();

$$('.index-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.target;
    const delta = parseInt(btn.dataset.delta);
    const input = $(`#${target}`);
    const display = $(`#${target}Display`);
    let val = parseInt(input.value) + delta;
    const minVal = (target === 'seatCount' || target === 'tlSeatCount' || target === 'nolSeatCount') ? 1 : 0;
    if (val < minVal) val = minVal;
    if (target === 'nolSeatCount' && val > 4) val = 4;
    input.value = val;
    display.textContent = val;

    if (target.startsWith('tl')) {
      tlSaveSettings();
    } else if (target.startsWith('nol')) {
      nolRunPreflight();
    } else {
      saveSettings();
    }
  });
});

function getTargetTimestamp() {
  const d = el.targetDate.value;
  const t = el.targetTime.value;
  if (!d || !t) return null;
  return new Date(`${d}T${t}`).getTime();
}

const melonClockLabel = $('#melonClockLabel');
function updateCurrentTime() {
  renderClock(el.currentTime, melonClockLabel, clockOffsets.melon);
}

function startCountdown(refreshTs) {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  el.countdown.classList.remove('inactive');

  countdownInterval = setInterval(() => {
    const diff = refreshTs - Date.now();
    if (diff <= 0) {
      setCountdownText(el.countdown, '00:00:00.000');
      clearInterval(countdownInterval);
      countdownInterval = null;
      return;
    }
    setCountdownText(el.countdown, formatCountdown(diff));
  }, 47);
}

function stopCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  setCountdownText(el.countdown, '00:00:00.000');
  el.countdown.classList.add('inactive');
}

function setUIState(isRunning) {
  const inputs = [el.targetUrl, el.targetDate, el.targetTime, el.refreshOffset, el.injectDelay];
  if (isRunning) {
    el.startBtnGroup.style.display = 'none';
    el.stopBtnGroup.style.display = 'block';
    inputs.forEach((i) => (i.disabled = true));
    $$('.index-btn').forEach((b) => (b.disabled = true));
    el.statusDot.className = 'status-dot waiting';
    el.statusText.textContent = '타이머가 돌고 있어요';
  } else {
    el.startBtnGroup.style.display = 'block';
    el.stopBtnGroup.style.display = 'none';
    inputs.forEach((i) => (i.disabled = false));
    $$('.index-btn').forEach((b) => (b.disabled = false));
    el.statusDot.className = 'status-dot';
    el.statusText.textContent = '시작 전이에요';
    stopCountdown();
  }
}

async function saveSettings() {
  const settings = {
    targetUrl: el.targetUrl.value,
    targetDate: el.targetDate.value,
    targetTime: el.targetTime.value,
    dateIndex: parseInt(el.dateIndex.value) || 0,
    timeIndex: parseInt(el.timeIndex.value) || 0,
    refreshOffset: intOr(el.refreshOffset.value, 3),
    autoInject: el.autoInject.checked,
    injectDelay: intOr(el.injectDelay.value, 500),
    playSound: el.playSound.checked,
    ocrEnabled: el.ocrEnabled.checked,
    ocrAutoSubmit: el.ocrAutoSubmit.checked,
    flowMode: el.flowMode.value,
    gradeMode: el.gradeMode.value,
    gradeKeywords: el.gradeKeywords.value,
    gradePriceOrder: el.gradePriceOrder.value,
    gradeIndex: parseInt(el.gradeIndex.value) || 0,
    zoneKeywords: el.zoneKeywords.value,
    zoneStrict: el.zoneStrict ? el.zoneStrict.checked : false,
    seatCount: parseInt(el.seatCount.value) || 1,
    preferConsecutive: el.preferConsecutive.checked,
    preferredRows: el.preferredRows.value,
    targetSeats: el.targetSeats.value,
    excludeZones: el.excludeZones.value,
    skipZoneSelection: el.skipZoneSelection.checked,
    seatPosition: el.seatPosition.value,
    edgeTrimPercent: intOr(el.edgeTrimPercent.value, 12),
    zoneRetryCount: parseInt(el.zoneRetryCount.value) || 3,
    gradeFallback: el.gradeFallback ? el.gradeFallback.checked : true,
    gradeFallbackLimit: el.gradeFallbackLimit ? parseInt(el.gradeFallbackLimit.value) || 3 : 3,
    snipeInterval: parseInt(el.snipeInterval.value) || 2,
    ocrEngine: el.ocrEngine.value,
    claudeApiKey: el.claudeApiKey.value,
    audioFallbackEnabled: el.audioFallbackEnabled.checked,

    autoPayment: el.autoPayment.checked,
    depositBank: el.depositBank.value,
    taxDeduction: el.taxDeduction.value,
    phoneOption: el.phoneOption.value,
    customPhone: el.customPhone.value,
  };
  await chrome.storage.local.set({ settings });
  return settings;
}

async function loadSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  if (settings) {
    el.targetUrl.value = settings.targetUrl || '';
    el.targetDate.value = settings.targetDate || '';
    el.targetTime.value = settings.targetTime || '20:00:00';
    el.dateIndex.value = settings.dateIndex ?? 1;
    el.dateIndexDisplay.textContent = settings.dateIndex ?? 1;
    el.timeIndex.value = settings.timeIndex ?? 0;
    el.timeIndexDisplay.textContent = settings.timeIndex ?? 0;
    el.refreshOffset.value = settings.refreshOffset ?? 3;
    el.autoInject.checked = settings.autoInject ?? true;
    el.injectDelay.value = settings.injectDelay ?? 500;
    el.playSound.checked = settings.playSound ?? true;
    el.ocrEnabled.checked = settings.ocrEnabled ?? false;
    el.ocrAutoSubmit.checked = settings.ocrAutoSubmit ?? false;

    if (settings.flowMode) {
      el.flowMode.value = settings.flowMode;
    } else {
      el.flowMode.value = settings.autoFlowEnabled ? 'full' : 'off';
    }
    el.gradeMode.value = settings.gradeMode || 'keyword';
    el.gradeKeywords.value = settings.gradeKeywords || '';
    el.gradePriceOrder.value = settings.gradePriceOrder || 'highest';
    el.gradeIndex.value = settings.gradeIndex ?? 0;
    el.gradeIndexDisplay.textContent = settings.gradeIndex ?? 0;
    el.zoneKeywords.value = settings.zoneKeywords || '';
    if (el.zoneStrict) el.zoneStrict.checked = !!settings.zoneStrict;
    el.seatCount.value = settings.seatCount ?? 1;
    el.seatCountDisplay.textContent = settings.seatCount ?? 1;
    el.preferConsecutive.checked = settings.preferConsecutive ?? true;
    el.preferredRows.value = settings.preferredRows || '';
    el.targetSeats.value = settings.targetSeats || '';
    el.excludeZones.value = settings.excludeZones || '';
    el.skipZoneSelection.checked = settings.skipZoneSelection ?? false;
    el.seatPosition.value = settings.seatPosition || 'balanced';
    el.edgeTrimPercent.value = settings.edgeTrimPercent ?? 12;
    el.zoneRetryCount.value = settings.zoneRetryCount ?? 3;
    if (el.gradeFallback) el.gradeFallback.checked = settings.gradeFallback ?? true;
    if (el.gradeFallbackLimit) el.gradeFallbackLimit.value = settings.gradeFallbackLimit ?? 3;
    el.snipeInterval.value = settings.snipeInterval ?? 2;
    el.ocrEngine.value = settings.ocrEngine || 'tesseract';
    el.claudeApiKey.value = settings.claudeApiKey || '';
    el.audioFallbackEnabled.checked = settings.audioFallbackEnabled ?? false;

    el.autoPayment.checked = settings.autoPayment ?? false;
    el.depositBank.value = settings.depositBank || '';
    el.taxDeduction.value = settings.taxDeduction || 'none';
    el.phoneOption.value = settings.phoneOption || 'existing';
    el.customPhone.value = settings.customPhone || '';

    updatePaymentUI();

    updateOcrEngineUI(settings.ocrEngine || 'tesseract');

    updateGradeModeUI(settings.gradeMode || 'keyword');

    updateFlowModeUI();
  } else {

    const today = new Date();
    el.targetDate.value = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;

    updatePaymentUI();
    updateOcrEngineUI(el.ocrEngine.value);
    updateGradeModeUI(el.gradeMode.value);
    updateFlowModeUI();
  }
}

async function checkRunningState() {
  const { timerState } = await chrome.storage.local.get('timerState');
  if (timerState && timerState.isRunning) {
    setUIState(true);

    const refreshTs = timerState.refreshTimestamp
      || (timerState.targetTimestamp - (intOr(el.refreshOffset.value, 3) * 1000));
    startCountdown(refreshTs);
    addLog('돌고 있던 타이머를 이어서 보여 드려요');

    if (Date.now() >= refreshTs) {
      el.statusDot.className = 'status-dot active';
      el.statusText.textContent = '자동 호출을 실행했어요';
    }
  }
}

async function melonMeasureClock(fresh) {
  let clock = null;
  try {
    const res = await chrome.runtime.sendMessage({ action: 'measure-clock', site: 'melon', fresh: !!fresh });
    clock = res && res.success && res.clock ? res.clock : null;
  } catch (e) {   }
  clockOffsets.melon = clock ? clock.offsetMs : null;
  return clock;
}

async function melonRunPreflight(opts) {
  const fresh = !!opts && typeof Event !== 'undefined' && opts instanceof Event && opts.type === 'click';
  const clock = await melonMeasureClock(fresh);

  let tabs = 0;
  try {
    tabs = (await chrome.tabs.query({ url: ['https://ticket.melon.com/*', 'https://tkglobal.melon.com/*'] })).length;
  } catch (e) {   }

  const view = melonDescribePreflight({ clock, tabs, url: el.targetUrl.value.trim() });
  putCheck($('#melonPfClock'), view.clock);
  putCheck($('#melonPfTab'), view.tab);
  renderAdvice($('#melonPfAdvice'), $('#melonPfSummary'), view);
  return view;
}

function melonDescribePreflight(r) {
  const advice = [];
  const cell = (text, level) => ({ text, level: level || '' });
  let clock;
  if (!r.clock) {
    clock = cell('재지 못했어요', 'warn');
    advice.push('⚠️ 시계 차이를 재지 못했어요. 윈도우에서 시간을 동기화해 두세요.');
  } else {
    const off = r.clock.offsetMs;
    const sec = (Math.abs(off) / 1000).toFixed(2);
    if (Math.abs(off) <= 300) {
      clock = cell(`정확해요 (${off >= 0 ? '+' : '−'}${sec}초)`, 'ok');
    } else {

      clock = cell(`${sec}초 ${off < 0 ? '빨라요' : '느려요'} · 자동으로 맞춰요`, 'ok');
    }
  }
  let tab;
  if (!r.url) tab = cell('주소를 넣어 주세요', 'warn');
  else if (r.tabs > 0) tab = cell('열려 있어요', 'ok');
  else tab = cell('없어요 · 시작할 때 새 탭으로 열어요', '');
  return { clock, tab, advice, ready: advice.length === 0 && !!r.url };
}

async function handleStart() {
  flowStopped.melon = false;
  resetFlowStepper();
  const url = el.targetUrl.value.trim();
  if (!url) {
    showNotification('멜론티켓 공연 주소를 넣어 주세요', true);
    return;
  }
  if (!url.includes('ticket.melon.com') && !url.includes('tkglobal.melon.com')) {
    showNotification('멜론티켓 주소가 아니에요. 다시 확인해 주세요', true);
    return;
  }

  const targetTs = getTargetTimestamp();
  if (!targetTs) {
    showNotification('오픈 시각을 알려 주세요', true);
    return;
  }

  const offsetSec = intOr(el.refreshOffset.value, 3);
  if (targetTs - (offsetSec * 1000) <= Date.now() - 60000) {
    showNotification('이미 지난 시각이에요. 오픈 시각을 다시 정해 주세요', true);
    return;
  }
  if (!(await Account.gate())) return;

  addLog('PC 시계와 서버 시계의 차이를 재고 있어요');
  const clock = await melonMeasureClock(true);
  const clockOffsetMs = clock ? clock.offsetMs : 0;
  const refreshTs = targetTs - (offsetSec * 1000) - clockOffsetMs;

  if (refreshTs <= Date.now()) {
    showNotification('이미 지난 시각이에요. 오픈 시각을 다시 정해 주세요', true);
    return;
  }

  const settings = await saveSettings();

  const timerState = {
    isRunning: true,
    targetTimestamp: targetTs,
    refreshTimestamp: refreshTs,
    clockOffsetMs: clockOffsetMs,
    refreshOffsetSec: offsetSec,
    targetUrl: url,
    dateIndex: settings.dateIndex,
    timeIndex: settings.timeIndex,
    autoInject: settings.autoInject,
    injectDelay: settings.injectDelay,
    playSound: settings.playSound,
  };
  await chrome.storage.local.set({ timerState });

  const started = await chrome.runtime.sendMessage({ action: 'startTimer', ...timerState }).catch(() => null);
  if (await Account.denied(started)) {
    await chrome.storage.local.set({ timerState: { isRunning: false } });
    return;
  }

  setUIState(true);
  startCountdown(refreshTs);

  const openDate = new Date(targetTs);
  addLog(`타이머를 시작했어요 · 오픈 ${p(openDate.getHours())}:${p(openDate.getMinutes())}:${p(openDate.getSeconds())}`, 'success');
  addLog(`새로고침 ${offsetSec}초 전 · 날짜 순번 ${settings.dateIndex} · 회차 순번 ${settings.timeIndex}`);
  if (clock) {
    addLog(`시계 보정: ${tlDescribeClock(clock)}. 시작 시각을 그만큼 맞췄어요`);
  } else {
    addLog('⚠️ 시계 차이를 재지 못했어요. PC 시계대로 시작해요', 'error');
  }
  showNotification('타이머를 시작했어요');
}

async function handleStop() {
  flowStopped.melon = true;
  await chrome.storage.local.set({ timerState: { isRunning: false } });
  chrome.runtime.sendMessage({ action: 'stopTimer' });

  const n = await broadcastToTabs(
    ['https://ticket.melon.com/*', 'https://tkglobal.melon.com/*'],
    { action: 'stopFlow' }
  );
  await broadcastToTabs(['https://ticket.melon.com/*', 'https://tkglobal.melon.com/*'], { action: 'stopSnipe' });

  setUIState(false);
  resetFlowStepper();
  addLog(n ? `타이머를 멈췄어요 · 열린 멜론 탭 ${n}개의 자동 진행도 멈췄어요` : '타이머를 멈췄어요');
  showNotification('멈췄어요');
}

async function handleInjectNow() {
  flowStopped.melon = false;
  resetFlowStepper();
  const url = el.targetUrl.value.trim();
  if (!url) {
    showNotification('공연 주소를 넣어 주세요', true);
    return;
  }
  const settings = await saveSettings();
  const res = await chrome.runtime.sendMessage({
    action: 'injectNow',
    targetUrl: url,
    dateIndex: settings.dateIndex,
    timeIndex: settings.timeIndex,
    injectDelay: settings.injectDelay,
    playSound: settings.playSound,
  }).catch(() => null);
  if (await Account.denied(res)) return;
  addLog('지금 바로 실행했어요 · 공연 페이지를 새로고침하고 예매창을 열어요', 'success');
  showNotification('공연 페이지를 새로고침하고 예매창을 여는 중이에요');
}

const FLOW_STEPS = [
  { state: 'selecting_date', label: '날짜' },
  { state: 'selecting_time', label: '시간' },
  { state: 'waiting_popup', label: '진입' },
  { state: 'queue_waiting', label: '대기열' },
  { state: 'captcha_solving', label: '인증' },
  { state: 'selecting_zone', label: '구역' },
  { state: 'selecting_seat', label: '좌석' },
  { state: 'ready_to_pay', label: '결제대기' },
  { state: 'payment_submitted', label: '완료' },
];

const STATE_LABEL_MAP = {
  idle: '시작 전이에요',
  selecting_date: '날짜를 고르는 중이에요',
  selecting_time: '회차를 고르는 중이에요',
  clicking_reserve: '예매 버튼을 눌렀어요',
  waiting_popup: '예매창이 뜨기를 기다리는 중이에요',
  popup_detected: '예매창이 떴어요',
  popup_loaded: '예매창을 다 불러왔어요',
  queue_waiting: '대기열에서 기다리는 중이에요',
  queue_passed: '대기열을 지났어요',
  captcha_solving: '보안문자를 푸는 중이에요',
  captcha_done: '보안문자를 통과했어요',
  captcha_timeout: '보안문자 시간이 다 됐어요',
  captcha_re_solving: '보안문자를 다시 푸는 중이에요',
  selecting_grade: '등급을 고르는 중이에요',
  grade_failed: '등급을 고르지 못했어요',
  grade_fallback: '다음 등급으로 넘어가요',
  grade_exhausted: '더 시도할 등급이 없어요',
  all_sold_out: '모든 등급이 매진이에요',
  preferred_zone_unavailable: '적어 둔 구역이 매진이라 멈췄어요',
  selecting_zone: '구역을 고르는 중이에요',
  zone_done: '구역을 골랐어요',
  zone_failed: '구역을 고르지 못했어요',
  zone_skipped: '구역 고르기를 건너뛰었어요',
  selecting_seat: '좌석을 고르는 중이에요',
  seat_done: '좌석을 골랐어요',
  seat_failed: '좌석을 잡지 못했어요',
  no_consecutive: '이 구역에는 붙은 자리가 없어서 다음 구역을 봐요',
  no_consecutive_seats: '붙은 자리가 없어서 좌석을 잡지 않았어요',
  manual_seat_required: '좌석을 직접 골라 주세요',
  selecting_ticket: '매수를 확인하는 중이에요',
  alive_notice: '연결을 유지하고 있어요',
  ready_to_pay: '결제 직전이에요',
  selecting_payment: '결제수단을 고르는 중이에요',
  filling_payment: '결제 정보를 넣는 중이에요',
  confirming_payment: '약관에 동의하고 결제하는 중이에요',
  payment_submitted: '무통장입금으로 결제했어요',

  entry_complete: '들어왔어요. 이제 직접 진행해 주세요',
  snipe_refreshing: '좌석을 다시 불러오는 중이에요',
  snipe_waiting: '자리가 나기를 기다리는 중이에요',
  snipe_found: '자리가 났어요. 고르는 중이에요',
  snipe_stopped: '좌석 대기를 멈췄어요',
};

function getStateLabel(state) {
  return STATE_LABEL_MAP[state] || state;
}

function getStepIndex(state) {

  if (state === 'selecting_date') return 0;
  if (state === 'selecting_time' || state === 'clicking_reserve') return 1;
  if (state === 'waiting_popup' || state === 'popup_detected' || state === 'popup_loaded') return 2;
  if (state === 'queue_waiting' || state === 'queue_passed') return 3;
  if (state === 'captcha_solving' || state === 'captcha_done' || state === 'captcha_timeout' || state === 'captcha_re_solving') return 4;
  if (state === 'entry_complete') return 5;
  if (['selecting_grade', 'grade_failed', 'grade_fallback', 'grade_exhausted', 'all_sold_out',
       'preferred_zone_unavailable',
       'selecting_zone', 'zone_done', 'zone_failed', 'zone_skipped'].includes(state)) return 5;
  if (['selecting_seat', 'seat_done', 'seat_failed', 'manual_seat_required', 'no_consecutive', 'no_consecutive_seats',
       'selecting_ticket', 'alive_notice',
       'snipe_refreshing', 'snipe_waiting', 'snipe_found', 'snipe_stopped'].includes(state)) return 6;
  if (state === 'ready_to_pay' || state === 'selecting_payment' ||
      state === 'filling_payment' || state === 'confirming_payment') return 7;
  if (state === 'payment_submitted') return 8;
  return -1;
}

function isErrorState(state) {
  return ['captcha_timeout', 'grade_failed', 'grade_exhausted', 'all_sold_out', 'preferred_zone_unavailable',
          'zone_failed', 'seat_failed', 'no_consecutive_seats', 'manual_seat_required', 'snipe_stopped'].includes(state);
}

const flowStopped = { melon: false, ticketlink: false, nol: false };

function resetFlowStepper() {
  for (let i = 0; i < FLOW_STEPS.length; i++) {
    const dot = document.getElementById(`flowDot${i}`);
    const label = document.getElementById(`flowLabel${i}`);
    const conn = document.getElementById(`flowConn${i}`);
    if (dot) dot.className = 'flow-dot';
    if (label) label.className = 'flow-label';
    if (conn) conn.className = 'flow-connector';
  }

  const flowConn7 = document.getElementById('flowConn7');
  const flowStep8 = document.getElementById('flowStep8');
  if (flowConn7) flowConn7.style.display = 'none';
  if (flowStep8) flowStep8.style.display = 'none';
}

async function broadcastToTabs(urlPatterns, message) {
  try {
    const tabs = await chrome.tabs.query({ url: urlPatterns });
    await Promise.all(tabs.map((t) => chrome.tabs.sendMessage(t.id, message).catch(() => {})));
    return tabs.length;
  } catch (e) {
    return 0;
  }
}

function updateFlowStepper(currentState) {
  const activeIdx = getStepIndex(currentState);
  if (activeIdx < 0) return;

  el.flowStepper.style.display = 'flex';

  if (activeIdx >= 7) {
    const flowConn7 = document.getElementById('flowConn7');
    const flowStep8 = document.getElementById('flowStep8');
    if (flowConn7) flowConn7.style.display = '';
    if (flowStep8) flowStep8.style.display = '';
  }

  for (let i = 0; i < FLOW_STEPS.length; i++) {
    const dot = document.getElementById(`flowDot${i}`);
    const label = document.getElementById(`flowLabel${i}`);
    const conn = document.getElementById(`flowConn${i}`);

    if (!dot || !label) continue;

    dot.className = 'flow-dot';
    label.className = 'flow-label';
    if (conn) conn.className = 'flow-connector';

    if (i < activeIdx) {

      dot.classList.add('completed');
      label.classList.add('completed');
      if (conn) conn.classList.add('completed');
    } else if (i === activeIdx) {

      if (isErrorState(currentState)) {
        dot.classList.add('error');
      } else {
        dot.classList.add('active');
      }
      label.classList.add('active');
      if (conn) conn.classList.add('completed');
    }

  }
}

function toggleDebugPanel() {
  const isOpen = el.debugPanel.classList.toggle('open');
  el.debugArrow.classList.toggle('open', isOpen);
  if (isOpen) {
    requestPageData();
  }
}

function renderDebugRows(container, obj) {
  container.replaceChildren();
  if (!obj || Object.keys(obj).length === 0) {
    const empty = document.createElement('div');
    empty.className = 'debug-empty';
    empty.textContent = '값이 없어요';
    container.appendChild(empty);
    return;
  }
  for (const [key, val] of Object.entries(obj)) {
    let displayVal = val;
    let cls = '';
    if (typeof val === 'object' && val !== null) {
      displayVal = JSON.stringify(val).substring(0, 100);
    } else if (typeof val === 'boolean') {
      cls = val ? 'highlight' : 'warn';
      displayVal = String(val);
    } else {
      displayVal = String(val || '');
      if (displayVal.length > 60) displayVal = displayVal.substring(0, 60) + '...';
    }
    const row = document.createElement('div');
    row.className = 'debug-row';
    const name = document.createElement('span');
    name.className = 'debug-key';
    name.textContent = key;
    const value = document.createElement('span');
    value.className = `debug-val ${cls}`;
    value.textContent = String(displayVal);
    row.append(name, value);
    container.appendChild(row);
  }
}

function renderDebugData(data) {
  if (!data) {
    el.debugFormFields.innerHTML = '<div class="debug-empty">읽지 못했어요</div>';
    el.debugGlobals.innerHTML = '<div class="debug-empty">읽지 못했어요</div>';
    el.debugCaptcha.innerHTML = '<div class="debug-empty">읽지 못했어요</div>';
    if (el.debugQueue) el.debugQueue.innerHTML = '<div class="debug-empty">읽지 못했어요</div>';
    return;
  }
  renderDebugRows(el.debugFormFields, data.formFields || {
    platform: data.platform || '사이트 정보',
    pageType: data.pageType || '',
    title: data.title || '',
    url: data.url || '',
  });
  renderDebugRows(el.debugGlobals, data.globals || data.selectorHealth);
  renderDebugRows(el.debugCaptcha, data.captcha || { 안내: '이 플랫폼은 보안문자 진단을 제공하지 않아요' });
  if (el.debugQueue) renderDebugRows(el.debugQueue, data.queue || { 대기열: data.queueActive ? '활성' : '현재 없음' });
}

async function requestPageData() {
  el.debugRefreshBtn.textContent = '...';
  el.debugRefreshBtn.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({ action: 'get-page-data', platform: currentPlatform });
    if (response && response.success) {
      renderDebugData(response.data);
      addLog('진단: 페이지 값을 읽었어요');
    } else {
      renderDebugData(null);
      addLog(`진단: ${(response && response.error) || '페이지에서 값을 받지 못했어요'}`, 'error');
    }
  } catch (err) {
    renderDebugData(null);
    addLog('진단: ' + err.message, 'error');
  } finally {
    el.debugRefreshBtn.textContent = '다시 읽기';
    el.debugRefreshBtn.disabled = false;
  }
}

function updateOcrEngineUI(engine) {
  el.claudeApiKeyGroup.style.display = (engine === 'claude' || engine === 'hybrid') ? 'block' : 'none';
}

function updateGradeModeUI(mode) {
  el.gradeKeywordsGroup.style.display = mode === 'keyword' ? 'block' : 'none';
  el.gradePriceGroup.style.display = mode === 'price' ? 'flex' : 'none';
  el.gradeIndexGroup.style.display = mode === 'index' ? 'block' : 'none';
}

function updateFlowModeUI() {
  const mode = el.flowMode.value;
  const descMap = {
    off: '예매창을 열기만 해요',
    entry: '대기열·보안문자까지 지나가요',
    full: '좌석까지 잡아요. 결제는 ‘결제 설정’대로 해요',
    snipe: '자리가 날 때까지 좌석을 다시 읽어요',
  };
  el.flowModeDesc.textContent = descMap[mode] || '';

  const gradeSection = document.querySelector('[data-sub="gradeSettings"]');
  const zoneSection = document.querySelector('[data-sub="zoneSettings"]');
  const seatSection = document.querySelector('[data-sub="seatSettings"]');
  const paymentSection = document.querySelector('[data-sub="paymentSettings"]');

  const gradeSub = gradeSection ? gradeSection.closest('.sub-section') : null;
  const zoneSub = zoneSection ? zoneSection.closest('.sub-section') : null;
  const seatSub = seatSection ? seatSection.closest('.sub-section') : null;
  const paymentSub = paymentSection ? paymentSection.closest('.sub-section') : null;

  if (mode === 'off' || mode === 'entry') {
    if (gradeSub) gradeSub.style.display = 'none';
    if (zoneSub) zoneSub.style.display = 'none';
    if (seatSub) seatSub.style.display = 'none';
    if (paymentSub) paymentSub.style.display = 'none';
  } else if (mode === 'full') {
    if (gradeSub) gradeSub.style.display = '';
    if (zoneSub) zoneSub.style.display = '';
    if (seatSub) seatSub.style.display = '';
    if (paymentSub) paymentSub.style.display = '';
  } else if (mode === 'snipe') {
    if (gradeSub) gradeSub.style.display = '';
    if (zoneSub) zoneSub.style.display = '';
    if (seatSub) seatSub.style.display = '';
    if (paymentSub) paymentSub.style.display = 'none';
  }

  if (el.snipeSettingsGroup) {
    el.snipeSettingsGroup.style.display = (mode === 'snipe') ? '' : 'none';
  }

  el.flowStepper.style.display = (mode !== 'off') ? 'flex' : 'none';
  if (el.snipeStatus) el.snipeStatus.style.display = 'none';
}

function updatePaymentUI() {
  const isOn = el.autoPayment.checked;
  if (el.paymentDetailGroup) {
    el.paymentDetailGroup.style.display = isOn ? 'block' : 'none';
  }
  if (el.customPhoneGroup) {
    el.customPhoneGroup.style.display = (el.phoneOption.value === 'custom') ? 'block' : 'none';
  }

  const flowConn7 = document.getElementById('flowConn7');
  const flowStep8 = document.getElementById('flowStep8');
  if (flowConn7) flowConn7.style.display = isOn ? '' : 'none';
  if (flowStep8) flowStep8.style.display = isOn ? '' : 'none';

  const flowLabel7 = document.getElementById('flowLabel7');
  if (flowLabel7) flowLabel7.textContent = isOn ? '결제' : '결제대기';
}

const tl = {
  statusDot: $('#tlStatusDot'),
  statusText: $('#tlStatusText'),
  currentTime: $('#tlCurrentTime'),
  countdown: $('#tlCountdown'),
  targetUrl: $('#tlTargetUrl'),
  targetDate: $('#tlTargetDate'),
  targetTime: $('#tlTargetTime'),
  productInfo: $('#tlProductInfo'),
  productName: $('#tlProductName'),
  productId: $('#tlProductId'),
  scheduleId: $('#tlScheduleId'),
  playSound: $('#tlPlaySound'),
  seatCount: $('#tlSeatCount'),
  seatCountDisplay: $('#tlSeatCountDisplay'),
  manualScheduleId: $('#tlManualScheduleId'),
  dateIndex: $('#tlDateIndex'),
  dateIndexDisplay: $('#tlDateIndexDisplay'),
  roundIndex: $('#tlRoundIndex'),
  roundIndexDisplay: $('#tlRoundIndexDisplay'),
  flowStepper: $('#tlFlowStepper'),
  startBtn: $('#tlStartBtn'),
  stopBtn: $('#tlStopBtn'),
  openNowBtn: $('#tlOpenNowBtn'),
  openNowBtnIdle: $('#tlOpenNowBtnIdle'),
  startBtnGroup: $('#tlStartBtnGroup'),
  stopBtnGroup: $('#tlStopBtnGroup'),
  logBox: $('#tlLogBox'),

  flowMode: $('#tlFlowMode'),
  entryMode: $('#tlEntryMode'),
  fireDelayMs: $('#tlFireDelayMs'),
  autoEnter: $('#tlAutoEnter'),
  refreshInterval: $('#tlRefreshInterval'),
  openPollInterval: $('#tlOpenPollInterval'),
  gradeMode: $('#tlGradeMode'),
  gradeKeywords: $('#tlGradeKeywords'),
  gradeKeywordRow: $('#tlGradeKeywordRow'),
  gradeIndex: $('#tlGradeIndex'),
  gradeIndexDisplay: $('#tlGradeIndexDisplay'),
  gradeIndexRow: $('#tlGradeIndexRow'),
  gradePriceOrder: $('#tlGradePriceOrder'),
  gradePriceRow: $('#tlGradePriceRow'),

  seatMode: $('#tlSeatMode'),
  zoneKeywords: $('#tlZoneKeywords'),
  zoneStrict: $('#tlZoneStrict'),
  excludeZones: $('#tlExcludeZones'),
  preferConsecutive: $('#tlPreferConsecutive'),
  seatPosition: $('#tlSeatPosition'),

  gradeFallback: $('#tlGradeFallback'),
  zoneRetryCount: $('#tlZoneRetryCount'),
  seatWait: $('#tlSeatWait'),
  edgeTrimPercent: $('#tlEdgeTrimPercent'),
  preferredRows: $('#tlPreferredRows'),
  targetSeats: $('#tlTargetSeats'),
  queueTimeoutMin: $('#tlQueueTimeoutMin'),
  ocrEnabled: $('#tlOcrEnabled'),
  ocrAutoSubmit: $('#tlOcrAutoSubmit'),
  ocrEngineVal: $('#tlOcrEngineVal'),
  ocrKeyVal: $('#tlOcrKeyVal'),
  ocrAdvice: $('#tlOcrAdvice'),

  pfClock: $('#tlPfClock'),
  pfPopup: $('#tlPfPopup'),
  pfLogin: $('#tlPfLogin'),
  pfPage: $('#tlPfPage'),
  pfSchedule: $('#tlPfSchedule'),
  pfAdvice: $('#tlPfAdvice'),
  preflightBtn: $('#tlPreflightBtn'),
  popupAllowBtn: $('#tlPopupAllowBtn'),
  popupResetBtn: $('#tlPopupResetBtn'),
};

let tlCountdownInterval = null;

function tlAddLog(msg, type = '') {
  appendLog(tl.logBox, msg, type);
}

const tlClockLabel = $('#tlClockLabel');
const nolClockNode = $('#nolCurrentTime');
const nolClockLabel = $('#nolClockLabel');
function tlUpdateCurrentTime() {
  renderClock(tl.currentTime, tlClockLabel, clockOffsets.ticketlink);
  renderClock(nolClockNode, nolClockLabel, clockOffsets.nol);
}

function extractProductId(url) {

  const match = url.match(/ticketlink\.co\.kr\/(?:product|reserve\/product)\/(\d+)/);
  return match ? match[1] : null;
}

async function tlDetectProduct() {
  const url = tl.targetUrl.value.trim();
  const productId = extractProductId(url);
  if (!productId) {
    tl.productInfo.style.display = 'none';
    return;
  }

  if (tl.productId.textContent !== productId) {
    tl.productName.textContent = '-';
    tl.productInfo.style.display = 'none';
  }
  tl.productId.textContent = productId;

  try {
    const response = await chrome.runtime.sendMessage({
      action: 'tl-get-product-info',
      productId: productId,
    });
    if (response && response.success) {
      if (response.name) {
        tl.productName.textContent = response.name;
        tl.productInfo.style.display = 'block';
      }
      if (response.scheduleId) {
        tl.scheduleId.textContent = response.scheduleId;
        if (!tl.manualScheduleId.value) {
          tl.manualScheduleId.value = response.scheduleId;
        }
      }
    }
  } catch (e) {

  }
}

function tlReadFireDelay() {
  if (!tl.fireDelayMs) return 150;
  const v = parseInt(tl.fireDelayMs.value, 10);
  if (isNaN(v)) return 150;
  return Math.max(-3000, Math.min(10000, v));
}

const TL_SEAT_WAIT_MIN_SEC = 2;

function tlPickOption(select, value, fallback) {
  if (!select) return;
  const want = String(value);
  select.value = [...select.options].some((o) => o.value === want) ? want : String(fallback);
}

function tlReadParitySettings() {
  const num = (node, d) => { const n = node ? parseInt(node.value, 10) : NaN; return Number.isFinite(n) ? n : d; };
  const fallback = num(tl.gradeFallback, 3);
  const wait = num(tl.seatWait, 0);
  return {
    gradeFallback: fallback > 0,
    gradeFallbackLimit: fallback > 0 ? fallback : 3,
    zoneRetryCount: Math.max(1, num(tl.zoneRetryCount, 3)),
    seatWait: wait >= TL_SEAT_WAIT_MIN_SEC,
    seatWaitInterval: Math.max(TL_SEAT_WAIT_MIN_SEC, wait),
    edgeTrimPercent: Math.max(0, num(tl.edgeTrimPercent, 12)),
  };
}

function tlShowParitySettings(s) {
  s = s || {};
  tlPickOption(tl.gradeFallback, (s.gradeFallback ?? true) ? (s.gradeFallbackLimit ?? 3) : 0, 3);
  tlPickOption(tl.zoneRetryCount, s.zoneRetryCount ?? 3, 3);
  const waitSec = s.seatWait === true ? Math.max(TL_SEAT_WAIT_MIN_SEC, parseInt(s.seatWaitInterval, 10) || TL_SEAT_WAIT_MIN_SEC) : 0;
  tlPickOption(tl.seatWait, waitSec, waitSec ? TL_SEAT_WAIT_MIN_SEC : 0);
  tlPickOption(tl.edgeTrimPercent, s.edgeTrimPercent ?? 12, 12);
}

async function tlSaveSettings() {
  const settings = {
    targetUrl: tl.targetUrl.value,
    targetDate: tl.targetDate.value,
    targetTime: tl.targetTime.value,
    playSound: tl.playSound.checked,
    seatCount: parseInt(tl.seatCount.value) || 1,
    manualScheduleId: tl.manualScheduleId.value,
    dateIndex: parseInt(tl.dateIndex.value) || 0,
    roundIndex: tl.roundIndex ? parseInt(tl.roundIndex.value) || 0 : 0,

    flowMode: tl.flowMode ? tl.flowMode.value : 'entry',

    entryMode: (tl.entryMode && tl.entryMode.value === 'watch') ? 'watch' : 'direct',

    fireDelayMs: tlReadFireDelay(),

    autoEnter: tl.autoEnter ? tl.autoEnter.checked : true,
    refreshInterval: tl.refreshInterval ? Math.max(1, parseInt(tl.refreshInterval.value) || 2) : 2,
    openPollInterval: tl.openPollInterval ? parseInt(tl.openPollInterval.value) || 250 : 250,

    gradeMode: tl.gradeMode ? tl.gradeMode.value : 'index',
    gradeKeywords: tl.gradeKeywords ? tl.gradeKeywords.value : '',
    gradeIndex: tl.gradeIndex ? parseInt(tl.gradeIndex.value) || 0 : 0,
    gradePriceOrder: tl.gradePriceOrder ? tl.gradePriceOrder.value : 'highest',

    seatMode: (tl.seatMode && tl.seatMode.value === 'direct') ? 'direct' : 'auto',
    zoneKeywords: tl.zoneKeywords ? tl.zoneKeywords.value : '',
    zoneStrict: tl.zoneStrict ? tl.zoneStrict.checked : false,
    excludeZones: tl.excludeZones ? tl.excludeZones.value : '',
    preferConsecutive: tl.preferConsecutive ? tl.preferConsecutive.checked : true,
    seatPosition: tl.seatPosition ? tl.seatPosition.value : 'front',

    ...tlReadParitySettings(),
    preferredRows: tl.preferredRows ? tl.preferredRows.value : '',
    targetSeats: tl.targetSeats ? tl.targetSeats.value : '',

    queueTimeoutMin: tl.queueTimeoutMin ? parseInt(tl.queueTimeoutMin.value) || 5 : 5,

    ocrEnabled: tl.ocrEnabled ? tl.ocrEnabled.checked : true,
    ocrAutoSubmit: tl.ocrAutoSubmit ? tl.ocrAutoSubmit.checked : false,
  };
  await chrome.storage.local.set({ tlSettings: settings });
  return settings;
}

async function tlLoadSettings() {
  const { tlSettings } = await chrome.storage.local.get('tlSettings');
  if (tlSettings) {
    tl.targetUrl.value = tlSettings.targetUrl || '';
    tl.targetDate.value = tlSettings.targetDate || '';
    tl.targetTime.value = tlSettings.targetTime || '20:00:00';
    tl.playSound.checked = tlSettings.playSound ?? true;
    tl.seatCount.value = tlSettings.seatCount ?? 1;
    tl.seatCountDisplay.textContent = tlSettings.seatCount ?? 1;
    tl.manualScheduleId.value = tlSettings.manualScheduleId || '';
    tl.dateIndex.value = tlSettings.dateIndex ?? 0;
    tl.dateIndexDisplay.textContent = tlSettings.dateIndex ?? 0;
    if (tl.roundIndex) {
      tl.roundIndex.value = tlSettings.roundIndex ?? 0;
      if (tl.roundIndexDisplay) tl.roundIndexDisplay.textContent = tlSettings.roundIndex ?? 0;
    }

    if (tl.flowMode) tl.flowMode.value = tlSettings.flowMode || 'entry';
    if (tl.entryMode) tl.entryMode.value = tlSettings.entryMode === 'watch' ? 'watch' : 'direct';
    if (tl.fireDelayMs) tl.fireDelayMs.value = tlSettings.fireDelayMs ?? 150;
    if (tl.autoEnter) tl.autoEnter.checked = tlSettings.autoEnter ?? true;

    if (tl.refreshInterval) tl.refreshInterval.value = tlSettings.refreshInterval ?? 2;
    if (tl.openPollInterval) tl.openPollInterval.value = tlSettings.openPollInterval ?? 250;
    if (tl.gradeMode) tl.gradeMode.value = tlSettings.gradeMode || 'index';
    if (tl.gradeKeywords) tl.gradeKeywords.value = tlSettings.gradeKeywords || '';
    if (tl.gradeIndex) {
      tl.gradeIndex.value = tlSettings.gradeIndex ?? 0;
      if (tl.gradeIndexDisplay) tl.gradeIndexDisplay.textContent = tlSettings.gradeIndex ?? 0;
    }
    if (tl.gradePriceOrder) tl.gradePriceOrder.value = tlSettings.gradePriceOrder || 'highest';
    if (tl.seatMode) tl.seatMode.value = tlSettings.seatMode === 'direct' ? 'direct' : 'auto';
    if (tl.zoneKeywords) tl.zoneKeywords.value = tlSettings.zoneKeywords || '';
    if (tl.zoneStrict) tl.zoneStrict.checked = tlSettings.zoneStrict ?? false;
    if (tl.excludeZones) tl.excludeZones.value = tlSettings.excludeZones || '';
    if (tl.preferConsecutive) tl.preferConsecutive.checked = tlSettings.preferConsecutive ?? true;
    if (tl.seatPosition) tl.seatPosition.value = ['front', 'balanced', 'center', 'back'].includes(tlSettings.seatPosition) ? tlSettings.seatPosition : 'front';
    tlShowParitySettings(tlSettings);
    if (tl.preferredRows) tl.preferredRows.value = tlSettings.preferredRows || '';
    if (tl.targetSeats) tl.targetSeats.value = tlSettings.targetSeats || '';
    if (tl.queueTimeoutMin) tl.queueTimeoutMin.value = tlSettings.queueTimeoutMin ?? 5;
    if (tl.ocrEnabled) tl.ocrEnabled.checked = tlSettings.ocrEnabled ?? true;
    if (tl.ocrAutoSubmit) tl.ocrAutoSubmit.checked = tlSettings.ocrAutoSubmit ?? false;
    tlUpdateGradeModeUI(tlSettings.gradeMode || 'index');
    tlUpdateOcrStatus();
  } else {
    const today = new Date();
    tl.targetDate.value = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
    tlUpdateGradeModeUI(tl.gradeMode ? tl.gradeMode.value : 'index');
    tlUpdateOcrStatus();
  }

  if (tl.targetUrl.value) {
    tlDetectProduct();
  }
}

const TL_FLOW_STEPS = {
  tl_product_loaded: 0,
  tl_waiting_open: 0,
  tl_open_detected: 0,
  tl_open_timeout: 0,
  tl_popup_blocked: 0,
  tl_direct_retry: 1,
  tl_direct_failed: 0,
  tl_entering: 1,
  tl_schedule_select: 2,
  tl_schedule_done: 2,
  tl_schedule_incomplete: 2,
  tl_schedule_stuck: 2,
  tl_schedule_nodate: 2,
  tl_reserve_entered: 3,
  tl_captcha: 3,
  tl_captcha_done: 3,
  tl_captcha_timeout: 3,
  tl_entry_complete: 3,
  tl_grade_select: 3,
  tl_grade_done: 3,
  tl_grade_failed: 3,
  tl_seat_select: 3,
  tl_zone_select: 3,
  tl_seat_pick: 3,
  tl_seat_done: 3,
  tl_seat_failed: 3,
  tl_manual_seat: 3,
  tl_count_select: 3,
  tl_count_done: 3,
  tl_count_failed: 3,
  tl_next_step: 3,
  tl_next_failed: 3,
  tl_grade_fallback: 3,
  tl_zone_rescan: 3,
  tl_seat_taken: 3,
  tl_seat_wait: 3,
  tl_seat_wait_end: 3,
  tl_site_alert: 3,
  tl_ready_to_pay: 4,
};

function tlResetFlowStepper() {
  if (!tl.flowStepper) return;
  for (let i = 0; i <= 4; i++) {
    ['Dot', 'Label', 'Conn'].forEach((k) => {
      const node = $(`#tlFlow${k}${i}`);
      if (node) node.classList.remove('completed', 'active', 'error');
    });
  }
  tl.flowStepper.style.display = 'none';
}

function tlUpdateFlowStepper(state) {
  const step = TL_FLOW_STEPS[state];
  if (step === undefined || !tl.flowStepper) return;

  tl.flowStepper.style.display = 'flex';
  for (let i = 0; i <= 4; i++) {
    const dot = $(`#tlFlowDot${i}`);
    const label = $(`#tlFlowLabel${i}`);
    const conn = $(`#tlFlowConn${i}`);
    const done = i <= step;
    if (dot) dot.classList.toggle('completed', done);
    if (label) label.classList.toggle('completed', done);
    if (conn) conn.classList.toggle('completed', i < step);
  }
}

async function tlUpdateOcrStatus() {
  if (!tl.ocrEngineVal) return;
  const { settings } = await chrome.storage.local.get('settings');
  const engine = (settings && settings.ocrEngine) || 'tesseract';
  const hasKey = !!(settings && settings.claudeApiKey);

  const label = { tesseract: 'Tesseract (이 PC)', claude: 'Claude Vision', hybrid: '하이브리드' }[engine] || engine;
  tl.ocrEngineVal.textContent = label;
  tl.ocrKeyVal.textContent = hasKey ? '등록돼 있어요' : '없어요';
  const keyRow = tl.ocrKeyVal.closest('.check');
  if (keyRow) keyRow.dataset.level = hasKey ? 'ok' : 'warn';

  let advice = '';
  if ((engine === 'claude' || engine === 'hybrid') && hasKey) {
    advice = '권장 설정이에요. 티켓링크 보안문자 통과율이 가장 높아요.';
    tl.ocrAdvice.style.color = 'var(--ok)';
  } else if (!hasKey) {
    advice = 'Tesseract만으로는 티켓링크 보안문자(흰 글자·회전·배경) 통과율이 낮아요. '
      + '멜론티켓 탭에서 Claude API 키를 넣고 엔진을 하이브리드로 바꾸면 크게 올라가요.';
    tl.ocrAdvice.style.color = 'var(--warn)';
  } else {
    advice = '키는 있는데 엔진이 Tesseract예요. 하이브리드로 바꾸는 걸 권해요.';
    tl.ocrAdvice.style.color = 'var(--warn)';
  }
  tl.ocrAdvice.textContent = advice;
}

function tlUpdateGradeModeUI(mode) {
  if (tl.gradeKeywordRow) tl.gradeKeywordRow.style.display = mode === 'keyword' ? 'block' : 'none';
  if (tl.gradeIndexRow) tl.gradeIndexRow.style.display = mode === 'index' ? 'flex' : 'none';
  if (tl.gradePriceRow) tl.gradePriceRow.style.display = mode === 'price' ? 'flex' : 'none';
}

function tlGetTargetTimestamp() {
  const d = tl.targetDate.value;
  const t = tl.targetTime.value;
  if (!d || !t) return null;
  return new Date(`${d}T${t}`).getTime();
}

function tlStartCountdown(openTs) {
  if (tlCountdownInterval) clearInterval(tlCountdownInterval);
  tl.countdown.classList.remove('inactive');

  tlCountdownInterval = setInterval(() => {
    const diff = openTs - Date.now();
    if (diff <= 0) {
      setCountdownText(tl.countdown, '00:00:00.000');
      clearInterval(tlCountdownInterval);
      tlCountdownInterval = null;
      return;
    }
    setCountdownText(tl.countdown, formatCountdown(diff));
  }, 47);
}

function tlStopCountdown() {
  if (tlCountdownInterval) {
    clearInterval(tlCountdownInterval);
    tlCountdownInterval = null;
  }
  setCountdownText(tl.countdown, '00:00:00.000');
  tl.countdown.classList.add('inactive');
}

function tlSetUIState(isRunning) {
  if (isRunning) {
    tl.startBtnGroup.style.display = 'none';
    tl.stopBtnGroup.style.display = 'block';
    tl.targetUrl.disabled = true;
    tl.targetDate.disabled = true;
    tl.targetTime.disabled = true;
    tl.statusDot.className = 'status-dot waiting';
    tl.statusText.textContent = '타이머가 돌고 있어요';
  } else {
    tl.startBtnGroup.style.display = 'block';
    tl.stopBtnGroup.style.display = 'none';
    tl.targetUrl.disabled = false;
    tl.targetDate.disabled = false;
    tl.targetTime.disabled = false;
    tl.statusDot.className = 'status-dot';
    tl.statusText.textContent = '시작 전이에요';
    tlStopCountdown();
  }
}

const TL_SITE_PATTERNS = ['https://www.ticketlink.co.kr/*', 'https://m.ticketlink.co.kr/*'];

let tlLastClock = null;
async function tlMeasureClock(fresh) {
  try {
    const res = await chrome.runtime.sendMessage({ action: 'measure-clock', site: 'ticketlink', fresh: !!fresh });
    tlLastClock = (res && res.success && res.clock) ? res.clock : null;
  } catch (e) {
    tlLastClock = null;
  }
  clockOffsets.ticketlink = tlLastClock ? tlLastClock.offsetMs : null;
  return tlLastClock;
}

function tlDescribeClock(clock) {
  const sec = (Math.abs(clock.offsetMs) / 1000).toFixed(2);
  if (Math.abs(clock.offsetMs) <= clock.errorMs + 50) return `PC 시계가 서버와 거의 같아요 (±${clock.errorMs}ms)`;
  return clock.offsetMs < 0
    ? `PC 시계가 서버보다 ${sec}초 빨라요`
    : `PC 시계가 서버보다 ${sec}초 느려요`;
}

async function tlGetPopupSetting() {
  try {
    if (!chrome.contentSettings || !chrome.contentSettings.popups) return null;
    const res = await chrome.contentSettings.popups.get({ primaryUrl: 'https://www.ticketlink.co.kr/' });
    return (res && res.setting) || null;
  } catch (e) {
    return null;
  }
}

async function tlAllowPopups() {
  try {
    for (const pattern of TL_SITE_PATTERNS) {
      await chrome.contentSettings.popups.set({ primaryPattern: pattern, setting: 'allow' });
    }
    tlAddLog('티켓링크 팝업을 허용했어요. 이제 예매창이 자동으로 열릴 수 있어요', 'success');
    showNotification('팝업을 허용했어요');
  } catch (e) {
    tlAddLog(`팝업을 허용하지 못했어요 (${e.message}). 티켓링크 탭 주소창의 사이트 설정에서 직접 허용해 주세요`, 'error');
    showNotification('팝업을 허용하지 못했어요', true);
  }
  await tlRunPreflight();
}

async function tlResetPopups() {
  try {
    await chrome.contentSettings.popups.clear({});
    const now = await tlGetPopupSetting();
    tlAddLog(now === 'allow'
      ? '확장이 넣은 허용은 지웠어요. 브라우저 설정에서 직접 허용해 둔 것은 그대로 남아 있어요'
      : '티켓링크 팝업 허용을 풀었어요', '');
  } catch (e) {
    tlAddLog(`허용을 풀지 못했어요 (${e.message})`, 'error');
  }
  await tlRunPreflight();
}

async function tlAskProductTab(productId) {
  const out = { tabState: 'none', page: null };
  if (!productId) return out;
  try {
    const tabs = await chrome.tabs.query({ url: TL_SITE_PATTERNS });
    const re = new RegExp(`/product/${productId}(?:\\D|$)`);
    const tab = tabs.find((t) => t.url && re.test(t.url) && !/\/reserve\//.test(t.url));
    if (!tab) return out;
    out.tabState = 'stale';
    const res = await chrome.tabs.sendMessage(tab.id, { action: 'tl-preflight' });
    if (res && res.success && res.data) {
      out.page = res.data;
      out.tabState = 'found';
    }
  } catch (e) {   }
  return out;
}

async function tlRunPreflight(opts) {
  const fresh = !!opts && (opts.clock === 'fresh' || (typeof Event !== 'undefined' && opts instanceof Event && opts.type === 'click'));
  const productId = extractProductId(tl.targetUrl.value.trim());
  const [popup, tabInfo, clock] = await Promise.all([
    tlGetPopupSetting(), tlAskProductTab(productId), tlMeasureClock(fresh),
  ]);
  const result = {
    popup, productId, tabState: tabInfo.tabState, page: tabInfo.page, clock,
    entryMode: (tl.entryMode && tl.entryMode.value === 'watch') ? 'watch' : 'direct',
  };
  tlRenderPreflight(result);
  return result;
}

function tlDescribePreflight(r, dateIdx, roundIdx) {
  const advice = [];
  const cell = (text, level) => ({ text, level: level || '' });
  let popup; let login = cell('-'); let page; let schedule = cell('-'); let clock;

  if (!r.clock) {
    clock = cell('재지 못했어요', 'warn');
    advice.push('⚠️ 시계 차이를 재지 못했어요. 윈도우에서 시간을 동기화해 두세요.');
  } else {
    const off = r.clock.offsetMs;
    const sec = (Math.abs(off) / 1000).toFixed(2);
    if (Math.abs(off) <= 300) {
      clock = cell(`정확해요 (${off >= 0 ? '+' : '−'}${sec}초)`, 'ok');
    } else {

      clock = cell(`${sec}초 ${off < 0 ? '빨라요' : '느려요'} · 자동으로 맞춰요`, 'ok');
    }
  }

  if (r.popup === 'allow') {
    popup = cell('허용돼 있어요', 'ok');
  } else if (r.popup === 'block') {
    popup = cell('막혀 있어요', 'bad');
    advice.push(r.entryMode === 'watch'
      ? '❌ 팝업이 막혀 있으면 예매창이 열리지 않아요. ‘팝업 허용하기’를 눌러 주세요.'
      : '❌ 팝업이 막혀 있으면 사이트가 예매창을 거부할 수 있어요. ‘팝업 허용하기’를 눌러 주세요.');
  } else {
    popup = cell('확인하지 못했어요', 'warn');
    advice.push('⚠️ 팝업 설정을 확인하지 못했어요. 사이트 설정에서 팝업이 허용인지 확인해 주세요.');
  }

  if (!r.productId) {
    page = cell('주소를 넣어 주세요', 'warn');
  } else if (r.tabState === 'none') {
    page = cell('열린 탭이 없어요', 'warn');
    advice.push('⚠️ 상품 페이지를 미리 열고 로그인해 두세요.');
  } else if (r.tabState === 'stale' || !r.page) {
    page = cell('탭을 새로고침해 주세요', 'warn');
    advice.push('⚠️ 상품 페이지 탭을 한 번 새로고침해 주세요.');
  } else {
    const b = r.page.reserveButton || {};
    if (!b.found) {
      page = cell('예매 버튼을 못 찾았어요', 'bad');
      advice.push('❌ 예매 버튼을 찾지 못했어요. 공연 주소를 확인해 주세요.');
    } else if (b.state === 'ended') {
      page = cell(`판매가 끝났어요 ("${b.label}")`, 'bad');
      advice.push('❌ 판매가 끝난 공연이에요.');
    } else if (b.state === 'special') {
      page = cell(`"${b.label}"`, 'bad');
      advice.push(`❌ 예매 버튼이 "${b.label}" 상태예요. 페이지를 직접 확인해 주세요.`);
    } else if (b.open) {
      page = cell(`예매할 수 있어요 ("${b.label}")`, 'ok');
    } else {
      page = cell(`오픈 전이에요 ("${b.label}")`, 'ok');
    }

    if (r.page.loggedIn === true) {
      login = cell('로그인돼 있어요', 'ok');
    } else if (r.page.loggedIn === false) {
      login = cell('로그인해 주세요', 'bad');
      advice.push('❌ 오픈 전에 로그인해 두세요.');
    } else {
      login = cell('확인하지 못했어요', 'warn');
    }

    if (r.page.hasScheduleUi) {
      const dates = r.page.dates || 0;
      const rounds = r.page.rounds || 0;
      const dateBad = dateIdx >= dates;
      const roundBad = !dateBad && rounds > 0 && roundIdx >= rounds;
      schedule = cell(`날짜 ${dates}개 · 회차 ${rounds}개`, (dateBad || roundBad) ? 'bad' : 'ok');
      if (dateBad) {
        advice.push(`❌ 날짜 순번 ${dateIdx}은(는) 없어요. 0~${Math.max(0, dates - 1)} 가운데 골라 주세요.`);
      } else if (roundBad) {
        advice.push(`❌ 회차 순번 ${roundIdx}은(는) 없어요. 0~${rounds - 1} 가운데 골라 주세요.`);
      }
    } else if (r.page.noScheduleNeeded) {
      schedule = cell('날짜를 고르지 않는 공연이에요', 'ok');
    } else {
      schedule = cell(b.open ? '고르는 곳이 없어요' : '오픈 뒤에 보여요', '');
    }
  }

  const ready = advice.length === 0;
  return { clock, popup, login, page, schedule, advice, ready };
}

function tlRenderPreflight(r) {
  if (!tl.pfPopup) return;
  const view = tlDescribePreflight(r, parseInt(tl.dateIndex.value) || 0, parseInt(tl.roundIndex.value) || 0);
  putCheck(tl.pfClock, view.clock);
  putCheck(tl.pfPopup, view.popup);
  putCheck(tl.pfLogin, view.login);
  putCheck(tl.pfPage, view.page);
  putCheck(tl.pfSchedule, view.schedule);

  tl.popupAllowBtn.style.display = r.popup === 'block' ? '' : 'none';
  tl.popupResetBtn.style.display = r.popup === 'allow' ? '' : 'none';

  renderAdvice(tl.pfAdvice, $('#tlPfSummary'), view);
}

let tlArmedTimer = null;
let tlFlowShown = false;
const tlStateLoggedAt = {};

async function tlSyncControls() {
  let tlArmed = null;
  let tlTimerState = null;
  try {
    ({ tlArmed, tlTimerState } = await chrome.storage.local.get(['tlArmed', 'tlTimerState']));
  } catch (e) {
    return;
  }
  const timerOn = !!(tlTimerState && tlTimerState.isRunning);
  const armed = !!(tlArmed && tlArmed.until > Date.now());
  const busy = timerOn || armed;

  if (tlArmedTimer) { clearTimeout(tlArmedTimer); tlArmedTimer = null; }

  tl.startBtnGroup.style.display = busy ? 'none' : 'block';
  tl.stopBtnGroup.style.display = busy ? 'block' : 'none';
  tl.targetUrl.disabled = busy;
  tl.targetDate.disabled = timerOn;
  tl.targetTime.disabled = timerOn;

  if (timerOn) return;

  if (armed) {
    const t = new Date(tlArmed.until);
    tl.statusDot.className = 'status-dot active';
    if (!tlFlowShown) {
      tl.statusText.textContent = `자동으로 진행하는 중이에요 (${p(t.getHours())}:${p(t.getMinutes())}까지)`;
    }

    tlArmedTimer = setTimeout(tlSyncControls, Math.max(500, tlArmed.until - Date.now() + 500));
  } else {
    tlStopCountdown();
    if (/^(자동으로 진행하는 중이에요|타이머가 돌고 있어요|예매창을 여는 중이에요|예매 버튼이 열리기를 기다리는 중이에요)/.test(tl.statusText.textContent)) {
      tl.statusDot.className = 'status-dot';
      tl.statusText.textContent = '시작 전이에요';
    }
  }
}

async function tlHandleStart() {
  flowStopped.ticketlink = false;
  tlResetFlowStepper();
  const url = tl.targetUrl.value.trim();
  if (!url) {
    showNotification('티켓링크 공연 주소를 넣어 주세요', true);
    return;
  }
  const productId = extractProductId(url);
  if (!productId) {
    showNotification('티켓링크 주소가 아니에요. 다시 확인해 주세요', true);
    return;
  }
  const targetTs = tlGetTargetTimestamp();
  if (!targetTs) {
    showNotification('오픈 시각을 알려 주세요', true);
    return;
  }
  if (!(await Account.gate())) return;
  const settings = await tlSaveSettings();

  tlAddLog('PC 시계와 서버 시계의 차이를 재고 있어요');
  const clock = await tlMeasureClock(true);
  const clockOffsetMs = clock ? clock.offsetMs : 0;
  const openTs = targetTs - clockOffsetMs + settings.fireDelayMs;
  if (openTs <= Date.now()) {
    showNotification('이미 지난 시각이에요. 오픈 시각을 다시 정해 주세요', true);
    return;
  }

  const timerState = {
    platform: 'ticketlink',
    isRunning: true,
    targetTimestamp: targetTs,
    openTimestamp: openTs,
    clockOffsetMs: clockOffsetMs,
    fireDelayMs: settings.fireDelayMs,
    productId: productId,
    targetUrl: url,
    playSound: settings.playSound,
    seatCount: settings.seatCount,
    flowMode: settings.flowMode,
    ocrEnabled: settings.ocrEnabled,
    ocrAutoSubmit: settings.ocrAutoSubmit,
  };
  await chrome.storage.local.set({ tlTimerState: timerState });

  const started = await chrome.runtime.sendMessage({ action: 'tl-startTimer', ...timerState }).catch(() => null);
  if (await Account.denied(started)) {
    await chrome.storage.local.set({ tlTimerState: { isRunning: false } });
    return;
  }

  tlFlowShown = false;
  tlSetUIState(true);
  tlStartCountdown(openTs);

  const openDate = new Date(targetTs);
  tlAddLog(`타이머를 시작했어요 · 오픈 ${p(openDate.getHours())}:${p(openDate.getMinutes())}:${p(openDate.getSeconds())}`
    + ` · ${settings.entryMode === 'watch' ? '버튼 감시' : '자동 호출'}`, 'success');
  if (clock) {
    tlAddLog(`시계 보정: ${tlDescribeClock(clock)}. 시작 시각을 그만큼 맞췄어요`, Math.abs(clock.offsetMs) > 500 ? 'error' : '');
  } else {
    tlAddLog('⚠️ 시계 차이를 재지 못했어요. PC 시계대로 시작해요', 'error');
  }
  tlAddLog(`대상: ${url}`);
  showNotification('타이머를 시작했어요');

  tlWarnFromPreflight(await tlRunPreflight());
}

function tlWarnFromPreflight(pf) {
  const view = tlDescribePreflight(pf, parseInt(tl.dateIndex.value) || 0, parseInt(tl.roundIndex.value) || 0);
  if (view.ready) {
    tlAddLog('준비 점검: 준비됐어요', 'success');
    return;
  }
  view.advice.forEach((line) => tlAddLog(`준비 점검: ${line.replace(/^(?:❌|⚠️)\s*/, '')}`, line.startsWith('❌') ? 'error' : ''));
  if (pf.popup === 'block') {
    showNotification('팝업이 막혀 있어요. ‘팝업 허용하기’를 눌러 주세요', true);
  }
}

async function tlHandleStop() {
  flowStopped.ticketlink = true;
  await chrome.storage.local.set({ tlTimerState: { isRunning: false } });
  chrome.runtime.sendMessage({ action: 'tl-stopTimer' });

  const n = await broadcastToTabs(
    ['https://www.ticketlink.co.kr/*', 'https://m.ticketlink.co.kr/*'],
    { action: 'tl-stop-flow' }
  );

  tlFlowShown = false;
  tlSetUIState(false);
  tlResetFlowStepper();
  tlAddLog(n ? `멈췄어요 · 열린 티켓링크 탭 ${n}개의 자동 진행도 멈췄어요` : '멈췄어요');
  showNotification('멈췄어요');
  tlSyncControls();
}

async function tlHandleOpenNow() {
  flowStopped.ticketlink = false;
  tlResetFlowStepper();
  const url = tl.targetUrl.value.trim();
  const productId = extractProductId(url);
  if (!productId) {
    showNotification('공연 주소를 넣어 주세요', true);
    return;
  }
  await tlSaveSettings();
  tlFlowShown = false;

  let res = null;
  try {
    res = await chrome.runtime.sendMessage({
      action: 'tl-openNow',
      targetUrl: url,
      productId: productId,
    });
  } catch (e) {   }
  if (await Account.denied(res)) return;
  tlAddLog(tl.entryMode && tl.entryMode.value === 'watch'
    ? '지금 바로 진입해요 · 상품 페이지를 새로고침하고 예매 버튼을 기다려요'
    : '지금 바로 진입해요 · 예매창을 바로 열어요 (자동 호출)', 'success');
  showNotification('진입하는 중이에요');
  await tlSyncControls();

  tlWarnFromPreflight(await tlRunPreflight());
}

async function tlCheckRunningState() {
  const { tlTimerState } = await chrome.storage.local.get('tlTimerState');
  if (tlTimerState && tlTimerState.isRunning) {
    tlSetUIState(true);
    tlStartCountdown(tlTimerState.openTimestamp || tlTimerState.targetTimestamp);
    tlAddLog('돌고 있던 타이머를 이어서 보여 드려요');
  }
  await tlSyncControls();
}

function switchPlatform(platform) {
  currentPlatform = platform;

  const tabMelon = $('#tabMelon');
  const tabTl = $('#tabTicketlink');
  tabMelon.className = 'platform-tab' + (platform === 'melon' ? ' active-melon' : '');
  tabTl.className = 'platform-tab' + (platform === 'ticketlink' ? ' active-ticketlink' : '');
  const tabNol = $('#tabNol');
  if (tabNol) tabNol.className = 'platform-tab' + (platform === 'nol' ? ' active-nol' : '');

  $('#melonPanel').classList.toggle('active', platform === 'melon');
  $('#ticketlinkPanel').classList.toggle('active', platform === 'ticketlink');
  const nolPanel = $('#nolPanel');
  if (nolPanel) nolPanel.classList.toggle('active', platform === 'nol');

  document.body.classList.toggle('tl-theme', platform === 'ticketlink');
  document.body.classList.toggle('nol-theme', platform === 'nol');

  try {
    chrome.storage.local.set({ selectedPlatform: platform });
  } catch (e) {

  }
}

async function init() {

  const { selectedPlatform } = await chrome.storage.local.get('selectedPlatform');
  if (selectedPlatform) {
    switchPlatform(selectedPlatform);
  }

  $('#tabMelon').addEventListener('click', () => switchPlatform('melon'));
  $('#tabTicketlink').addEventListener('click', () => switchPlatform('ticketlink'));
  if ($('#tabNol')) $('#tabNol').addEventListener('click', () => switchPlatform('nol'));

  await loadSettings();
  await checkRunningState();

  setInterval(() => {
    updateCurrentTime();
    tlUpdateCurrentTime();
  }, 47);
  updateCurrentTime();
  tlUpdateCurrentTime();

  el.startBtn.addEventListener('click', handleStart);
  el.stopBtn.addEventListener('click', handleStop);
  el.injectNowBtn.addEventListener('click', handleInjectNow);
  const injectNowIdle = $('#injectNowBtnIdle');
  if (injectNowIdle) injectNowIdle.addEventListener('click', handleInjectNow);
  const melonPfBtn = $('#melonPreflightBtn');
  if (melonPfBtn) melonPfBtn.addEventListener('click', melonRunPreflight);
  el.targetUrl.addEventListener('change', melonRunPreflight);
  melonRunPreflight();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.timerState) return;
    const now = changes.timerState.newValue;
    const old = changes.timerState.oldValue;
    if (now && now.isRunning && old && old.isRunning && now.refreshTimestamp
      && now.refreshTimestamp !== old.refreshTimestamp) {
      if (typeof now.clockOffsetMs === 'number') clockOffsets.melon = now.clockOffsetMs;
      startCountdown(now.refreshTimestamp);
    }
  });
  el.debugToggle.addEventListener('click', toggleDebugPanel);
  el.debugRefreshBtn.addEventListener('click', requestPageData);

  [el.targetUrl, el.targetDate, el.targetTime, el.refreshOffset,
   el.autoInject, el.injectDelay, el.playSound,
   el.ocrEnabled, el.ocrAutoSubmit, el.ocrEngine, el.audioFallbackEnabled,
   el.flowMode, el.gradeMode, el.gradeKeywords,
   el.gradePriceOrder, el.zoneKeywords, el.zoneStrict, el.preferConsecutive,
   el.seatPosition, el.edgeTrimPercent, el.zoneRetryCount,
   el.gradeFallback, el.gradeFallbackLimit,
   el.skipZoneSelection].forEach((input) => {
    input.addEventListener('change', saveSettings);
  });
  el.gradeKeywords.addEventListener('input', saveSettings);
  el.zoneKeywords.addEventListener('input', saveSettings);
  el.claudeApiKey.addEventListener('input', () => { saveSettings(); setTimeout(tlUpdateOcrStatus, 50); });
  el.preferredRows.addEventListener('input', saveSettings);
  el.targetSeats.addEventListener('input', saveSettings);
  el.excludeZones.addEventListener('input', saveSettings);

  el.ocrEngine.addEventListener('change', () => {
    updateOcrEngineUI(el.ocrEngine.value);
    setTimeout(tlUpdateOcrStatus, 50);
    saveSettings();
  });

  el.gradeMode.addEventListener('change', () => {
    updateGradeModeUI(el.gradeMode.value);
    saveSettings();
  });

  el.flowMode.addEventListener('change', () => {
    updateFlowModeUI();
    saveSettings();
  });

  el.snipeInterval.addEventListener('change', saveSettings);
  el.snipeInterval.addEventListener('input', saveSettings);

  el.stopSnipeBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, { action: 'stopSnipe' });
    }
    if (el.snipeStatus) el.snipeStatus.style.display = 'none';
  });

  el.autoPayment.addEventListener('change', () => {
    updatePaymentUI();
    saveSettings();
  });
  [el.depositBank, el.taxDeduction, el.phoneOption].forEach((input) => {
    input.addEventListener('change', () => {
      if (input === el.phoneOption) updatePaymentUI();
      saveSettings();
    });
  });
  el.customPhone.addEventListener('input', saveSettings);

  await tlLoadSettings();
  await tlCheckRunningState();

  tl.startBtn.addEventListener('click', tlHandleStart);
  tl.stopBtn.addEventListener('click', tlHandleStop);
  tl.openNowBtn.addEventListener('click', tlHandleOpenNow);
  if (tl.openNowBtnIdle) tl.openNowBtnIdle.addEventListener('click', tlHandleOpenNow);

  if (tl.preflightBtn) tl.preflightBtn.addEventListener('click', tlRunPreflight);
  if (tl.popupAllowBtn) tl.popupAllowBtn.addEventListener('click', tlAllowPopups);
  if (tl.popupResetBtn) tl.popupResetBtn.addEventListener('click', tlResetPopups);
  tl.targetUrl.addEventListener('change', tlRunPreflight);
  tlRunPreflight();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.tlArmed || changes.tlTimerState) tlSyncControls();
    const ts = changes.tlTimerState && changes.tlTimerState.newValue;
    if (ts && ts.isRunning && ts.openTimestamp) tlStartCountdown(ts.openTimestamp);
  });

  [tl.targetUrl, tl.targetDate, tl.targetTime,
   tl.playSound, tl.entryMode, tl.fireDelayMs,
   tl.flowMode, tl.autoEnter, tl.refreshInterval,
   tl.openPollInterval, tl.gradePriceOrder, tl.queueTimeoutMin,
   tl.ocrEnabled, tl.ocrAutoSubmit,
   tl.seatMode, tl.zoneStrict, tl.preferConsecutive, tl.seatPosition,
   tl.gradeFallback, tl.zoneRetryCount, tl.seatWait, tl.edgeTrimPercent].forEach((input) => {
    if (input) input.addEventListener('change', tlSaveSettings);
  });
  if (tl.gradeKeywords) tl.gradeKeywords.addEventListener('input', tlSaveSettings);
  [tl.zoneKeywords, tl.excludeZones, tl.preferredRows, tl.targetSeats].forEach((input) => {
    if (input) input.addEventListener('input', tlSaveSettings);
  });
  if (tl.gradeMode) {
    tl.gradeMode.addEventListener('change', () => {
      tlUpdateGradeModeUI(tl.gradeMode.value);
      tlSaveSettings();
    });
  }
  tl.manualScheduleId.addEventListener('input', tlSaveSettings);
  tl.targetUrl.addEventListener('input', () => {
    tlSaveSettings();
    tlDetectProduct();
  });

  document.querySelectorAll('.section-header').forEach((header) => {
    header.addEventListener('click', () => {
      const secId = header.getAttribute('data-sec');
      const body = document.getElementById(secId);
      if (!body) return;
      const isOpen = body.classList.contains('open');
      body.classList.toggle('open', !isOpen);
      header.classList.toggle('open', !isOpen);
    });
  });

  document.querySelectorAll('.sub-header').forEach((header) => {
    header.addEventListener('click', () => {
      const subId = header.getAttribute('data-sub');
      const body = document.getElementById(subId);
      if (!body) return;
      const isOpen = body.classList.contains('open');
      body.classList.toggle('open', !isOpen);
      header.classList.toggle('open', !isOpen);
    });
  });

  chrome.runtime.onMessage.addListener((msg) => {

    if (msg.action === 'timerFired') {
      el.statusDot.className = 'status-dot active';
      el.statusText.textContent = '자동 호출을 실행했어요';
      addLog('새로고침하고 자동 호출까지 마쳤어요', 'success');
      showNotification('자동 호출을 실행했어요');
    }
    if (msg.action === 'log') {
      if (msg.platform === 'nol') {

      } else if (msg.platform === 'ticketlink') {
        tlAddLog(msg.text, msg.type || '');
      } else {
        addLog(msg.text, msg.type || '');
      }
    }
    if (msg.action === 'flow-status-update') {
      if (flowStopped.melon) return;
      updateFlowStepper(msg.state);
      const stateLabel = getStateLabel(msg.state);
      const isErr = isErrorState(msg.state);
      addLog(`진행: ${stateLabel}`, isErr ? 'error' : 'success');
      if (msg.queueData) {
        addLog(`대기열: 앞에 ${msg.queueData.nwait}명 · 약 ${msg.queueData.time_left}초 남았어요`);
      }
      if (msg.state === 'entry_complete') {
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = '들어왔어요. 이제 직접 진행해 주세요';
        showNotification('들어왔어요. 이제 직접 진행해 주세요');
      } else if (msg.state === 'snipe_refreshing' || msg.state === 'snipe_waiting') {
        if (el.snipeStatus) el.snipeStatus.style.display = '';
        if (el.snipeStatusText) {
          el.snipeStatusText.textContent = `자리가 나기를 기다리는 중이에요 (${msg.attempt || 0}번째)`;
        }
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = `자리가 나기를 기다리는 중이에요 (${msg.attempt || 0}번째)`;
      } else if (msg.state === 'snipe_found') {
        if (el.snipeStatus) el.snipeStatus.style.display = 'none';
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = '자리가 났어요. 고르는 중이에요';
        showNotification('자리가 났어요. 고르는 중이에요');
      } else if (msg.state === 'snipe_stopped') {
        if (el.snipeStatus) el.snipeStatus.style.display = 'none';
        el.statusText.textContent = '좌석 대기를 멈췄어요';
      } else if (msg.state === 'payment_submitted') {
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = '결제했어요. 입금 기한을 확인해 주세요';
        showNotification('무통장입금으로 결제했어요. 입금 기한을 확인해 주세요');
      } else if (msg.state === 'ready_to_pay') {
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = '결제 직전이에요. 직접 결제해 주세요';
        markAttention(el.statusText, true);
        showNotification('결제 직전이에요. 직접 결제해 주세요');
      } else if (msg.state === 'selecting_payment' || msg.state === 'filling_payment' ||
                 msg.state === 'confirming_payment') {
        el.statusDot.className = 'status-dot active';
        el.statusText.textContent = stateLabel;
      } else if (isErr) {
        el.statusText.textContent = stateLabel;
        markAttention(el.statusText, true, 'error');
      }
    }

    if (msg.action === 'tl-timerFired') {
      tl.statusDot.className = 'status-dot active';
      const direct = !(tl.entryMode && tl.entryMode.value === 'watch');
      tlFlowShown = true;
      tl.statusText.textContent = direct ? '예매창을 여는 중이에요' : '예매 버튼이 열리기를 기다리는 중이에요';
      tlAddLog(direct
        ? '⏰ 오픈 시각이에요. 예매창을 바로 열어요 (자동 호출)'
        : '⏰ 오픈 시각이에요. 상품 페이지를 새로고침하고 예매 버튼을 기다려요', 'success');
      showNotification(direct ? '예매창을 여는 중이에요' : '예매 버튼을 기다리기 시작했어요');
    }
    if (msg.action === 'tl-flow-status-update') {
      if (flowStopped.ticketlink) return;

      const logKey = `${msg.state}|${msg.stateLabel || ''}`;
      const lastAt = tlStateLoggedAt[logKey] || 0;
      if (Date.now() - lastAt > (msg.isError ? 10000 : 20000)) {
        tlStateLoggedAt[logKey] = Date.now();
        tlAddLog(`진행: ${msg.stateLabel || msg.state}`, msg.isError ? 'error' : 'success');
      }
      tlUpdateFlowStepper(msg.state);
      tlFlowShown = true;

      if (msg.state === 'tl_ready_to_pay') {
        tl.statusDot.className = 'status-dot active';
        tl.statusText.textContent = '좌석을 잡았어요. 직접 결제해 주세요';
        markAttention(tl.statusText, true);
        showNotification('좌석을 잡았어요. 직접 결제해 주세요');
      } else if (msg.state === 'tl_entry_complete') {
        tl.statusDot.className = 'status-dot active';
        tl.statusText.textContent = '예매창에 들어왔어요. 이제 직접 진행해 주세요';
        showNotification('예매창에 들어왔어요. 이제 직접 진행해 주세요');
      } else if (msg.isError) {

        tl.statusText.textContent = msg.stateLabel || '확인이 필요해요';
        markAttention(tl.statusText, true, 'error');
        showNotification(msg.stateLabel || '확인이 필요해요', true);
      } else if (msg.stateLabel) {
        tl.statusText.textContent = msg.stateLabel;
      }
    }
  });

  addLog('확장 프로그램이 준비됐어요');
  tlAddLog('확장 프로그램이 준비됐어요');
}

const initReady = init();

const nol = {
  statusDot: $('#nolStatusDot'),
  statusText: $('#nolStatusText'),
  countdown: $('#nolCountdown'),
  countdownLabel: $('#nolCountdownLabel'),
  targetUrl: $('#nolTargetUrl'),
  targetDate: $('#nolTargetDate'),
  targetTime: $('#nolTargetTime'),
  fillOpenBtn: $('#nolFillOpenBtn'),
  pfClock: $('#nolPfClock'),
  pfLogin: $('#nolPfLogin'),
  pfPage: $('#nolPfPage'),
  pfRound: $('#nolPfRound'),
  pfAdvice: $('#nolPfAdvice'),
  preflightBtn: $('#nolPreflightBtn'),
  entryMode: $('#nolEntryMode'),
  leadRow: $('#nolLeadRow'),
  leadSec: $('#nolLeadSec'),
  delayRow: $('#nolDelayRow'),
  fireDelayMs: $('#nolFireDelayMs'),
  useRound: $('#nolUseRound'),
  dateIndex: $('#nolDateIndex'),
  dateIndexDisplay: $('#nolDateIndexDisplay'),
  roundIndex: $('#nolRoundIndex'),
  roundIndexDisplay: $('#nolRoundIndexDisplay'),
  playSound: $('#nolPlaySound'),
  autoNotice: $('#nolAutoNotice'),
  seatAssist: $('#nolSeatAssist'),
  seatDetail: $('#nolSeatDetail'),
  seatCount: $('#nolSeatCount'),
  seatCountDisplay: $('#nolSeatCountDisplay'),
  seatAdjacent: $('#nolSeatAdjacent'),

  seatSummary: $('#nolSeatSummary'),
  seatGrades: $('#nolSeatGrades'),
  seatZones: $('#nolSeatZones'),
  seatExcludeZones: $('#nolSeatExcludeZones'),
  seatPosition: $('#nolSeatPosition'),
  seatRows: $('#nolSeatRows'),
  seatTargets: $('#nolSeatTargets'),
  seatGradeMode: $('#nolSeatGradeMode'),
  seatGradesGroup: $('#nolSeatGradesGroup'),
  seatGradesLabel: $('#nolSeatGradesLabel'),
  seatGradeLimitRow: $('#nolSeatGradeLimitRow'),
  seatZoneOrder: $('#nolSeatZoneOrder'),
  seatZonesOnly: $('#nolSeatZonesOnly'),
  seatZonesOnlyRow: $('#nolSeatZonesOnlyRow'),
  seatSideZones: $('#nolSeatSideZones'),
  seatSideRow: $('#nolSeatSideRow'),
  seatFrontRows: $('#nolSeatFrontRows'),
  seatAutoZoom: $('#nolSeatAutoZoom'),
  seatKeepTrying: $('#nolSeatKeepTrying'),
  seatAutoComplete: $('#nolSeatAutoComplete'),
  seatEdgeTrim: $('#nolSeatEdgeTrim'),
  seatGradeLimit: $('#nolSeatGradeLimit'),
  priceAuto: $('#nolPriceAuto'),
  payFill: $('#nolPayFill'),
  payBank: $('#nolPayBank'),
  paySummary: $('#nolPaySummary'),
  startBtn: $('#nolStartBtn'),
  stopBtn: $('#nolStopBtn'),
  goNowBtn: $('#nolGoNowBtn'),
  goNowBtn2: $('#nolGoNowBtn2'),
  startBtnGroup: $('#nolStartBtnGroup'),
  stopBtnGroup: $('#nolStopBtnGroup'),
  logBox: $('#nolLogBox'),
};

const NOL_TAB_PATTERNS = ['https://nol.yanolja.com/*', 'https://tickets.interpark.com/*', 'https://poticket.interpark.com/*'];
let nolCountdownInterval = null;
let nolArmedTimer = null;
let nolFlowShown = false;
let nolLastClock = null;
const nolStateLoggedAt = {};

function nolAddLog(msg, type = '') {
  appendLog(nol.logBox, msg, type);
}

function nolExtractGoodsCode(url) {
  const s = String(url || '').trim();
  let m = s.match(/nol\.(?:yanolja|interpark)\.com\/ticket\/(?:places\/[^/]+\/)?products\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  m = s.match(/tickets?\.interpark\.com\/goods\/([A-Za-z0-9]+)/i);
  if (m) return m[1];
  m = s.match(/[?&]GoodsCode=([A-Za-z0-9]+)/i);
  return m ? m[1] : null;
}

function nolProductUrl(goodsCode) {
  return `https://nol.yanolja.com/ticket/products/${goodsCode}`;
}

function nolReadInt(node, fallback, min, max) {
  const v = parseInt(node && node.value, 10);
  if (isNaN(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

async function nolSaveSettings() {
  const settings = {
    targetUrl: nol.targetUrl.value,
    targetDate: nol.targetDate.value,
    targetTime: nol.targetTime.value,
    entryMode: nol.entryMode.value === 'gate' ? 'gate' : 'call',

    leadSec: nolReadInt(nol.leadSec, 30, nol.entryMode.value === 'gate' ? 5 : 0, 600),
    fireDelayMs: nolReadInt(nol.fireDelayMs, 300, 0, 10000),
    useRound: nol.useRound.checked,
    dateIndex: parseInt(nol.dateIndex.value) || 0,
    roundIndex: parseInt(nol.roundIndex.value) || 0,
    playSound: nol.playSound.checked,

    autoNotice: nol.autoNotice.checked,
    seatAssist: nol.seatAssist.checked ? 'pick' : 'off',
    seatCount: nolReadInt(nol.seatCount, 2, 1, 4),
    seatAdjacent: nol.seatAdjacent.checked,

    seatGrades: nol.seatGrades ? nol.seatGrades.value : '',
    seatZones: nol.seatZones ? nol.seatZones.value : '',
    seatExcludeZones: nol.seatExcludeZones ? nol.seatExcludeZones.value : '',
    seatPosition: nol.seatPosition && ['front', 'balanced', 'center', 'back', 'view'].includes(nol.seatPosition.value) ? nol.seatPosition.value : 'front',
    seatPosV: 2,

    seatGradeMode: nolGradeMode(),
    seatGradeOrder: ['high', 'low'].includes(nolGradeMode()) ? nolGradeMode() : 'listed',

    seatZoneOrder: nol.seatZoneOrder && nol.seatZoneOrder.value === 'site' ? 'site' : 'front',
    seatZoneV: 2,
    seatZonesOnly: nol.seatZonesOnly ? nol.seatZonesOnly.checked : true,
    seatSideZones: nol.seatSideZones && ['off', 'low', 'mid', 'high'].includes(nol.seatSideZones.value) ? nol.seatSideZones.value : 'mid',
    seatFrontRows: nol.seatFrontRows ? nolPickNumber(nol.seatFrontRows.value, [0, 1, 2, 3, 5], 0) : 0,

    seatAutoZoom: nol.seatAutoZoom ? nol.seatAutoZoom.checked : true,
    seatKeepTrying: nol.seatKeepTrying ? nol.seatKeepTrying.checked : true,
    seatAutoComplete: nol.seatAutoComplete ? nol.seatAutoComplete.checked : true,

    seatEdgeTrim: nol.seatEdgeTrim ? nolPickNumber(nol.seatEdgeTrim.value, [0, 8, 12, 20], 12) : 12,
    seatGradeLimit: nol.seatGradeLimit ? nolPickNumber(nol.seatGradeLimit.value, [0, 2, 3, 5, 99], 3) : 3,

    priceAuto: nol.priceAuto ? nol.priceAuto.checked : false,
    payFill: nol.payFill ? nol.payFill.checked : false,
    payBank: nol.payBank ? nol.payBank.value : '',
    seatRows: nol.seatRows ? nol.seatRows.value : '',
    seatTargets: nol.seatTargets ? nol.seatTargets.value : '',
  };
  await chrome.storage.local.set({ nolSettings: settings });
  nolUpdateSeatSummary();
  return settings;
}

function nolGradeMode() {
  return nol.seatGradeMode && ['names', 'high', 'low'].includes(nol.seatGradeMode.value) ? nol.seatGradeMode.value : 'any';
}

function nolUpdateSeatRows() {
  const mode = nolGradeMode();
  const zoned = !!(nol.seatZones && nol.seatZones.value.trim());
  if (nol.seatGradesGroup) nol.seatGradesGroup.style.display = mode === 'any' ? 'none' : 'block';
  if (nol.seatGradesLabel) nol.seatGradesLabel.textContent = mode === 'names' ? '등급 이름 (쉼표로 구분, 앞쪽 먼저)' : '등급 이름 (적으면 그 등급만)';
  if (nol.seatGradeLimitRow) nol.seatGradeLimitRow.style.display = mode === 'any' ? 'none' : 'flex';
  if (nol.seatZonesOnlyRow) nol.seatZonesOnlyRow.style.display = zoned ? 'flex' : 'none';
  if (nol.seatSideRow) nol.seatSideRow.style.display = zoned ? 'none' : 'flex';
}

function nolPickNumber(value, allowed, fallback) {
  const n = parseInt(value, 10);
  return allowed.includes(n) ? n : fallback;
}

function nolUpdatePaySummary() {
  if (!nol.paySummary) return;
  const parts = [];
  if (nol.priceAuto && nol.priceAuto.checked) parts.push('예매하기까지');
  if (nol.payFill && nol.payFill.checked) parts.push('무통장');
  nol.paySummary.dataset.value = parts.join(' · ') || '직접';
}

function nolUpdateSeatSummary() {
  nolUpdatePaySummary();
  nolUpdateSeatRows();
  if (!nol.seatSummary) return;
  const n = nolReadInt(nol.seatCount, 2, 1, 4);
  const mode = nolGradeMode();

  const extra = [nol.seatZones, nol.seatExcludeZones, nol.seatRows, nol.seatTargets].some((input) => input && input.value.trim() !== '')
    || mode === 'high' || mode === 'low' || (mode === 'names' && !!nol.seatGrades && nol.seatGrades.value.trim() !== '')
    || (!!nol.seatFrontRows && nol.seatFrontRows.value !== '0');
  nol.seatSummary.dataset.value = `${n}매` + (n >= 2 && nol.seatAdjacent.checked ? ' · 붙은 자리' : '') + (extra ? ' · 조건 있음' : '');
}

async function nolLoadSettings() {
  const { nolSettings: st } = await chrome.storage.local.get('nolSettings');
  if (st) {
    nol.targetUrl.value = st.targetUrl || '';
    nol.targetDate.value = st.targetDate || '';
    nol.targetTime.value = st.targetTime || '20:00:00';
    nol.entryMode.value = st.entryMode === 'gate' ? 'gate' : 'call';
    nol.leadSec.value = st.leadSec ?? 30;
    nol.fireDelayMs.value = st.fireDelayMs ?? 300;
    nol.useRound.checked = !!st.useRound;
    nol.dateIndex.value = st.dateIndex ?? 0;
    nol.dateIndexDisplay.textContent = st.dateIndex ?? 0;
    nol.roundIndex.value = st.roundIndex ?? 0;
    nol.roundIndexDisplay.textContent = st.roundIndex ?? 0;
    nol.playSound.checked = st.playSound ?? true;
    nol.autoNotice.checked = st.autoNotice ?? true;
    nol.seatAssist.checked = st.seatAssist === 'pick';
    nol.seatCount.value = Math.max(1, Math.min(4, parseInt(st.seatCount, 10) || 2));
    nol.seatCountDisplay.textContent = nol.seatCount.value;
    nol.seatAdjacent.checked = st.seatAdjacent ?? true;

    if (nol.seatGrades) nol.seatGrades.value = st.seatGrades || '';
    if (nol.seatZones) nol.seatZones.value = st.seatZones || '';
    if (nol.seatExcludeZones) nol.seatExcludeZones.value = st.seatExcludeZones || '';

    if (nol.seatPosition) nol.seatPosition.value = ['front', 'balanced', 'center', 'back'].includes(st.seatPosition) ? st.seatPosition : (st.seatPosition === 'view' && st.seatPosV === 2 ? 'view' : 'front');

    if (nol.seatGradeMode) {
      nol.seatGradeMode.value = ['any', 'names', 'high', 'low'].includes(st.seatGradeMode) ? st.seatGradeMode
        : (['high', 'low'].includes(st.seatGradeOrder) ? st.seatGradeOrder : (String(st.seatGrades || '').trim() ? 'names' : 'any'));
    }

    if (nol.seatZoneOrder) nol.seatZoneOrder.value = st.seatZoneV === 2 && st.seatZoneOrder === 'site' ? 'site' : 'front';
    if (nol.seatZonesOnly) nol.seatZonesOnly.checked = st.seatZonesOnly ?? true;
    if (nol.seatSideZones) nol.seatSideZones.value = ['off', 'low', 'mid', 'high'].includes(st.seatSideZones) ? st.seatSideZones : 'mid';
    if (nol.seatFrontRows) nol.seatFrontRows.value = String(nolPickNumber(st.seatFrontRows, [0, 1, 2, 3, 5], 0));
    if (nol.seatAutoZoom) nol.seatAutoZoom.checked = st.seatAutoZoom ?? true;
    if (nol.seatKeepTrying) nol.seatKeepTrying.checked = st.seatKeepTrying ?? true;
    if (nol.seatAutoComplete) nol.seatAutoComplete.checked = st.seatAutoComplete ?? true;

    if (nol.seatEdgeTrim) nol.seatEdgeTrim.value = String(nolPickNumber(st.seatEdgeTrim, [0, 8, 12, 20], 12));
    if (nol.seatGradeLimit) nol.seatGradeLimit.value = String(nolPickNumber(st.seatGradeLimit, [0, 2, 3, 5, 99], 3));
    if (nol.priceAuto) nol.priceAuto.checked = st.priceAuto === true;
    if (nol.payFill) nol.payFill.checked = st.payFill === true;
    if (nol.payBank) nol.payBank.value = [...nol.payBank.options].some((o) => o.value === st.payBank) ? st.payBank : '';
    if (nol.seatRows) nol.seatRows.value = st.seatRows || '';
    if (nol.seatTargets) nol.seatTargets.value = st.seatTargets || '';
  } else {
    const today = new Date();
    nol.targetDate.value = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
  }
  nolUpdateModeUI();
}

function nolUpdateModeUI() {
  const call = nol.entryMode.value !== 'gate';
  nol.leadRow.style.display = 'flex';
  nol.delayRow.style.display = call ? 'flex' : 'none';
  nol.seatDetail.style.display = nol.seatAssist.checked ? 'block' : 'none';
  nolUpdateSeatSummary();
  nol.leadSec.min = call ? '0' : '5';
  const desc = $('#nolLeadDesc');
  if (desc) {
    desc.textContent = call
      ? '0이면 오픈 순간 바로 호출해요. 선예매 인증이 있으면 120초 이상'
      : '선예매 인증이 있으면 120초 이상';
  }
  nol.countdownLabel.textContent = '오픈까지';
}

function nolPlanTimes(settings, targetTs, clockOffsetMs) {
  const openAt = targetTs - clockOffsetMs;
  const leadMs = settings.leadSec * 1000;
  if (settings.entryMode === 'gate') return { openAt, goAt: openAt - leadMs, callAt: null };
  return { openAt, goAt: leadMs > 0 ? openAt - leadMs : null, callAt: openAt + settings.fireDelayMs };
}

function nolGetTargetTimestamp() {
  const d = nol.targetDate.value;
  const t = nol.targetTime.value;
  if (!d || !t) return null;
  const ts = new Date(`${d}T${t}`).getTime();
  return isNaN(ts) ? null : ts;
}

function nolStartCountdown(fireTs) {
  if (nolCountdownInterval) clearInterval(nolCountdownInterval);
  nol.countdown.classList.remove('inactive');
  nolCountdownInterval = setInterval(() => {
    const diff = fireTs - Date.now();
    if (diff <= 0) {
      setCountdownText(nol.countdown, '00:00:00.000');
      clearInterval(nolCountdownInterval);
      nolCountdownInterval = null;
      return;
    }
    setCountdownText(nol.countdown, formatCountdown(diff));
  }, 47);
}

function nolStopCountdown() {
  if (nolCountdownInterval) { clearInterval(nolCountdownInterval); nolCountdownInterval = null; }
  setCountdownText(nol.countdown, '00:00:00.000');
  nol.countdown.classList.add('inactive');
}

function nolPlayCue(kind, times) {
  if (!nol.playSound.checked) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const n = Math.max(1, Math.min(5, times || 1));
    for (let i = 0; i < n; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = kind === 'go' ? 1320 : 880;
      const t = ctx.currentTime + i * 0.25;
      const len = kind === 'go' ? 0.6 : 0.16;
      gain.gain.setValueAtTime(0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + len);
      osc.start(t); osc.stop(t + len + 0.02);
    }
  } catch (e) {   }
}

async function nolMeasureClock(fresh) {
  try {
    const res = await chrome.runtime.sendMessage({ action: 'nol-measure-clock', fresh: !!fresh });
    nolLastClock = (res && res.success && res.clock) ? res.clock : null;
  } catch (e) {
    nolLastClock = null;
  }
  clockOffsets.nol = nolLastClock ? nolLastClock.offsetMs : null;
  return nolLastClock;
}

async function nolAskProductTab(goodsCode) {
  const out = { tabState: 'none', page: null };
  if (!goodsCode) return out;
  try {
    const tabs = await chrome.tabs.query({ url: 'https://nol.yanolja.com/ticket/products/*' });
    const re = new RegExp(`/ticket/products/${goodsCode}(?:[/?#]|$)`);
    const tab = tabs.find((t) => t.url && re.test(t.url));
    if (!tab) return out;
    out.tabState = 'stale';
    const res = await chrome.tabs.sendMessage(tab.id, { action: 'nol-preflight' });
    if (res && res.success && res.data && res.data.pageType === 'product') {
      out.page = res.data;
      out.tabState = 'found';
    }
  } catch (e) {   }
  return out;
}

async function nolRunPreflight(opts) {
  const fresh = !!opts && (opts.clock === 'fresh' || (typeof Event !== 'undefined' && opts instanceof Event && opts.type === 'click'));
  await nolSaveSettings();
  const goodsCode = nolExtractGoodsCode(nol.targetUrl.value);
  const [clock, tabInfo] = await Promise.all([nolMeasureClock(fresh), nolAskProductTab(goodsCode)]);
  const result = { clock, goodsCode, tabState: tabInfo.tabState, page: tabInfo.page, useRound: nol.useRound.checked };
  nolRenderPreflight(result);
  return result;
}

function nolDescribePreflight(r) {
  const advice = [];
  const cell = (text, level) => ({ text, level: level || '' });
  let clock; let login = cell('-'); let page; let round = cell('-');

  if (!r.clock) {
    clock = cell('재지 못했어요', 'warn');
    advice.push('⚠️ 시계 차이를 재지 못했어요. 윈도우에서 시간을 동기화해 두세요.');
  } else {
    const off = r.clock.offsetMs;
    const sec = (Math.abs(off) / 1000).toFixed(2);
    if (Math.abs(off) <= 300) clock = cell(`정확해요 (${off >= 0 ? '+' : '−'}${sec}초)`, 'ok');
    else {

      clock = cell(`${sec}초 ${off < 0 ? '빨라요' : '느려요'} · 자동으로 맞춰요`, 'ok');
    }
  }

  if (!r.goodsCode) {
    page = cell('주소를 넣어 주세요', 'warn');
  } else if (r.tabState === 'none') {
    page = cell('열린 탭이 없어요', 'bad');
    advice.push('❌ 상품 페이지를 미리 열어 두세요.');
  } else if (r.tabState === 'stale' || !r.page) {
    page = cell('탭을 새로고침해 주세요', 'bad');
    advice.push('❌ 상품 페이지 탭을 한 번 새로고침해 주세요.');
  } else {
    const pg = r.page;
    const title = (pg.aside && pg.aside.title) || '';
    if (!pg.placeCode) {
      page = cell('공연 정보를 못 읽었어요', 'bad');
      advice.push('❌ 공연 정보를 읽지 못했어요. 주소를 확인하고 새로고침해 주세요.');
    } else if (/판매종료|판매취소/.test(title)) {
      page = cell(title, 'bad');
      advice.push(`❌ "${title}" 상태인 상품이에요.`);
    } else {
      page = cell(title ? title : '판매 중이에요', 'ok');
    }

    if (!pg.auth) {
      login = cell('확인하지 못했어요', 'warn');
    } else if (!pg.auth.isLoggedIn) {
      login = cell('로그인해 주세요', 'bad');
      advice.push('❌ 오픈 전에 로그인해 두세요.');
    } else if (!pg.auth.isIdentityValid) {
      login = cell('본인인증을 해 주세요', 'bad');
      advice.push('❌ 상품 페이지에서 예매하기를 눌러 본인인증을 먼저 마쳐 두세요.');
    } else {
      login = cell('로그인·인증을 마쳤어요', 'ok');
    }

    if (pg.rounds === null || pg.rounds === undefined) {
      round = cell('목록을 못 읽었어요', r.useRound ? 'bad' : '');
      if (r.useRound) advice.push('❌ 회차 목록을 읽지 못했어요. 이대로면 회차 없이 들어가요.');
    } else if (!r.useRound) {
      round = cell(`공연일 ${pg.dates}개 · 회차 ${pg.rounds}개 (정하지 않았어요)`, '');
    } else if (pg.pick && pg.pick.ok) {
      round = cell(pg.pick.label, 'ok');
    } else {
      round = cell('순번이 범위를 벗어났어요', 'bad');
      advice.push(`❌ ${(pg.pick && pg.pick.reason) || '회차 순번이 범위를 벗어났어요'}. 이대로면 회차 없이 들어가요.`);
    }
  }

  return { clock, login, page, round, advice, ready: advice.length === 0 };
}

function nolRenderPreflight(r) {
  const view = nolDescribePreflight(r);
  putCheck(nol.pfClock, view.clock);
  putCheck(nol.pfLogin, view.login);
  putCheck(nol.pfPage, view.page);
  putCheck(nol.pfRound, view.round);
  renderAdvice(nol.pfAdvice, $('#nolPfSummary'), view);
}

async function nolFillOpenTime() {
  const goodsCode = nolExtractGoodsCode(nol.targetUrl.value);
  if (!goodsCode) { showNotification('NOL 티켓 상품 주소를 넣어 주세요', true); return; }
  const info = await nolAskProductTab(goodsCode);
  const raw = info.page && info.page.bookingOpenTime;
  if (!raw) {
    showNotification('오픈 시각을 읽지 못했어요. 상품 페이지가 열려 있는지 확인해 주세요', true);
    nolAddLog('오픈 시각을 읽지 못했어요 (상품 페이지 탭이 열려 있어야 해요)', 'error');
    return;
  }
  const d = new Date(raw.replace(' ', 'T') + '+09:00');
  if (isNaN(d.getTime()) || d.getFullYear() >= 9999) {
    showNotification('오픈 시각이 아직 정해지지 않은 상품이에요', true);
    return;
  }
  nol.targetDate.value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  nol.targetTime.value = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  await nolSaveSettings();
  nolAddLog(`일반예매 오픈 시각: ${raw} (한국 시간)` + (d.getTime() < Date.now() ? ' · 이미 지난 시각이에요' : ''), 'success');
  showNotification('오픈 시각을 불러왔어요');
}

function nolTimerLabel(ts) {
  const at = new Date(ts.openTimestamp);
  const hms = `${p(at.getHours())}:${p(at.getMinutes())}:${p(at.getSeconds())}`;
  if (ts.phase === 'call') return ts.leadSec > 0 ? '타이머가 돌고 있어요 · 오픈되면 자동으로 호출해요' : `타이머가 돌고 있어요 · ${hms}에 자동으로 호출해요`;
  return `타이머가 돌고 있어요 · ${hms}에 게이트로 가요`;
}

const NOL_FLOW_STEPS = {
  nol_going: 0, nol_gate: 0, nol_gate_waiting: 0, nol_gate_cert: 0, nol_gate_hidden: 0,
  nol_calling: 1, nol_gate_open: 1, nol_entering: 1,
  nol_waiting: 2,
  nol_booking: 3, nol_notice: 3, nol_schedule: 3, nol_schedule_done: 3, nol_schedule_failed: 3,
  nol_captcha: 3, nol_booking_modal: 3, nol_booking_alert: 3, nol_seat: 3, nol_seat_info: 3, nol_seat_none: 3, nol_seat_failed: 3,
  nol_seat_zoom: 3, nol_seat_nav: 3, nol_seat_watch: 3, nol_seat_taken: 3, nol_seat_order: 3, nol_seat_complete: 3,
  nol_price: 3, nol_price_stop: 3, nol_pay_stop: 3, nol_pay_ready: 4,
  nol_seat_picked: 4, nol_booking_done: 4,
};
const NOL_LAST_STEP = 4;

const NOL_ERROR_STATES = /^nol_(error|login_required|gate_dialog|schedule_failed|seat_failed|booking_alert)$/;

function nolResetFlowStepper() {
  const box = $('#nolFlowStepper');
  if (!box) return;
  for (let i = 0; i <= NOL_LAST_STEP; i++) {
    ['Dot', 'Label', 'Conn'].forEach((k) => {
      const node = $(`#nolFlow${k}${i}`);
      if (node) node.classList.remove('completed', 'active', 'error');
    });
  }
  box.style.display = 'none';
}

function nolUpdateFlowStepper(state) {
  const step = NOL_FLOW_STEPS[state];
  const box = $('#nolFlowStepper');
  if (step === undefined || !box) return;
  box.style.display = 'flex';
  for (let i = 0; i <= NOL_LAST_STEP; i++) {
    const dot = $(`#nolFlowDot${i}`);
    const label = $(`#nolFlowLabel${i}`);
    const conn = $(`#nolFlowConn${i}`);

    const done = i <= step || (dot && dot.classList.contains('completed'));
    if (dot) dot.classList.toggle('completed', done);
    if (label) label.classList.toggle('completed', done);
    if (conn) conn.classList.toggle('completed', i < step || conn.classList.contains('completed'));
  }
}

async function nolSyncControls() {
  let nolArmed = null;
  let nolTimerState = null;
  try {
    ({ nolArmed, nolTimerState } = await chrome.storage.local.get(['nolArmed', 'nolTimerState']));
  } catch (e) {
    return;
  }
  const timerOn = !!(nolTimerState && nolTimerState.isRunning);
  const armed = !!(nolArmed && nolArmed.until > Date.now());
  const busy = timerOn || armed;
  if (nolArmedTimer) { clearTimeout(nolArmedTimer); nolArmedTimer = null; }

  nol.startBtnGroup.style.display = busy ? 'none' : 'block';
  nol.stopBtnGroup.style.display = busy ? 'block' : 'none';
  nol.targetUrl.disabled = busy;
  nol.targetDate.disabled = timerOn;
  nol.targetTime.disabled = timerOn;

  if (timerOn) {
    nol.statusDot.className = 'status-dot waiting';
    if (!nolFlowShown) nol.statusText.textContent = nolTimerLabel(nolTimerState);
    return;
  }
  if (armed) {
    nol.statusDot.className = 'status-dot active';
    if (!nolFlowShown) nol.statusText.textContent = '진행하는 중이에요';
    nolArmedTimer = setTimeout(nolSyncControls, Math.max(500, nolArmed.until - Date.now() + 500));
  } else {
    nolStopCountdown();
    if (/^(타이머가 돌고 있어요|진행하는 중이에요|게이트로 가는 중이에요)/.test(nol.statusText.textContent)) {
      nol.statusDot.className = 'status-dot';
      nol.statusText.textContent = '시작 전이에요';
    }
  }
}

function nolWarnFromPreflight(pf) {
  const view = nolDescribePreflight(pf);
  if (view.ready) { nolAddLog('준비 점검: 준비됐어요', 'success'); return; }
  view.advice.forEach((line) => nolAddLog(`준비 점검: ${line.replace(/^(?:❌|⚠️)\s*/, '')}`, line.startsWith('❌') ? 'error' : ''));
}

async function nolHandleStart() {
  flowStopped.nol = false;
  nolFlowShown = false;
  nolResetFlowStepper();
  const goodsCode = nolExtractGoodsCode(nol.targetUrl.value);
  if (!goodsCode) { showNotification('NOL 티켓 상품 주소를 넣어 주세요', true); return; }
  const targetTs = nolGetTargetTimestamp();
  if (!targetTs) { showNotification('오픈 시각을 알려 주세요', true); return; }
  if (!(await Account.gate())) return;

  const settings = await nolSaveSettings();
  nolAddLog('PC 시계와 서버 시계의 차이를 재고 있어요');
  const clock = await nolMeasureClock(true);
  const clockOffsetMs = clock ? clock.offsetMs : 0;

  const plan = nolPlanTimes(settings, targetTs, clockOffsetMs);
  if (plan.openAt + 60000 < Date.now()) {
    showNotification('오픈 시각이 이미 지났어요. ‘지금 바로 호출’을 눌러 주세요', true);
    return;
  }

  const call = settings.entryMode === 'call';
  const phase = plan.goAt !== null && !(call && Date.now() >= plan.openAt) ? 'go' : 'call';
  const fireTs = Math.max(Date.now(), phase === 'go' ? plan.goAt : plan.callAt);

  const timerState = {
    platform: 'nol',
    isRunning: true,
    targetTimestamp: targetTs,
    openTimestamp: fireTs,
    openAt: plan.openAt,
    phase,
    clockOffsetMs,
    mode: settings.entryMode,
    leadSec: settings.leadSec,
    fireDelayMs: settings.fireDelayMs,
    goodsCode,
    targetUrl: nolProductUrl(goodsCode),
  };
  await chrome.storage.local.set({ nolTimerState: timerState });
  const started = await chrome.runtime.sendMessage({ action: 'nol-startTimer', ...timerState }).catch(() => null);
  if (await Account.denied(started)) {
    await chrome.storage.local.set({ nolTimerState: { isRunning: false } });
    return;
  }

  nolStartCountdown(plan.openAt);
  await nolSyncControls();

  const od = new Date(targetTs);
  let how;
  if (!call) how = `오픈 ${settings.leadSec}초 전에 게이트로 가서, 버튼이 켜지면 알려 드려요`;
  else if (settings.leadSec > 0) how = `오픈 ${settings.leadSec}초 전에 게이트로 가서, 오픈되면 자동으로 호출해요`;
  else how = '오픈 순간 상품 페이지에서 바로 호출해요';
  nolAddLog(`타이머를 시작했어요 · 오픈 ${p(od.getHours())}:${p(od.getMinutes())}:${p(od.getSeconds())} · ${how}`, 'success');
  if (phase === 'go' && fireTs <= Date.now() + 50) nolAddLog('미리 갈 시각이 이미 지나서 지금 바로 게이트로 가요', '');
  if (clock) {
    const sec = (Math.abs(clock.offsetMs) / 1000).toFixed(2);
    nolAddLog(Math.abs(clock.offsetMs) <= 300
      ? `시계: 서버와 거의 같아요 (${clock.offsetMs}ms)`
      : `시계 보정: PC 시계가 서버보다 ${sec}초 ${clock.offsetMs < 0 ? '빨라요' : '느려요'}. 그만큼 맞췄어요`,
    Math.abs(clock.offsetMs) > 500 ? 'error' : '');
  } else {
    nolAddLog('시계 차이를 재지 못했어요. PC 시계대로 진행해요', 'error');
  }
  showNotification('타이머를 시작했어요');
  nolWarnFromPreflight(await nolRunPreflight());
}

async function nolHandleStop() {
  flowStopped.nol = true;
  nolFlowShown = false;
  await chrome.storage.local.set({ nolTimerState: { isRunning: false } });
  try { await chrome.runtime.sendMessage({ action: 'nol-stopTimer' }); } catch (e) {   }
  const n = await broadcastToTabs(NOL_TAB_PATTERNS, { action: 'nol-stop-flow' });
  nolStopCountdown();
  nolResetFlowStepper();
  nol.statusDot.className = 'status-dot';
  nol.statusText.textContent = '시작 전이에요';
  nolAddLog(n ? `멈췄어요 · 열린 NOL 티켓 탭 ${n}개의 동작도 멈췄어요` : '멈췄어요');
  showNotification('멈췄어요');
  await nolSyncControls();
}

async function nolHandleGoNow() {
  flowStopped.nol = false;
  nolFlowShown = false;
  nolResetFlowStepper();
  const goodsCode = nolExtractGoodsCode(nol.targetUrl.value);
  if (!goodsCode) { showNotification('NOL 티켓 상품 주소를 넣어 주세요', true); return; }
  const settings = await nolSaveSettings();
  let res = null;
  try {
    res = await chrome.runtime.sendMessage({
      action: 'nol-goNow', goodsCode, mode: settings.entryMode, targetUrl: nolProductUrl(goodsCode),
    });
  } catch (e) {   }
  if (await Account.denied(res)) return;
  nolAddLog(settings.entryMode === 'call'
    ? '지금 바로 호출해요 · 게이트로 가요 (아직 오픈 전이면 게이트에서 기다렸다가 자동으로 호출해요)'
    : '지금 게이트로 가요 (버튼이 켜지면 직접 눌러 주세요)', 'success');
  showNotification('게이트로 가는 중이에요');
  await nolSyncControls();
}

async function nolInit() {
  await nolLoadSettings();

  nol.startBtn.addEventListener('click', nolHandleStart);
  nol.stopBtn.addEventListener('click', nolHandleStop);
  nol.goNowBtn.addEventListener('click', nolHandleGoNow);
  nol.goNowBtn2.addEventListener('click', nolHandleGoNow);
  nol.preflightBtn.addEventListener('click', nolRunPreflight);
  nol.fillOpenBtn.addEventListener('click', nolFillOpenTime);
  nol.entryMode.addEventListener('change', () => { nolUpdateModeUI(); nolSaveSettings(); });
  [nol.targetUrl, nol.targetDate, nol.targetTime, nol.leadSec, nol.fireDelayMs, nol.playSound].forEach((input) => {
    input.addEventListener('change', nolSaveSettings);
  });
  nol.useRound.addEventListener('change', nolRunPreflight);
  nol.targetUrl.addEventListener('change', nolRunPreflight);
  [nol.autoNotice, nol.seatAssist, nol.seatAdjacent].forEach((input) => {
    input.addEventListener('change', () => { nolUpdateModeUI(); nolSaveSettings(); });
  });
  [nol.seatGrades, nol.seatZones, nol.seatExcludeZones, nol.seatRows, nol.seatTargets].forEach((input) => {
    if (input) input.addEventListener('input', nolSaveSettings);
  });
  [nol.seatPosition, nol.seatGradeMode, nol.seatZoneOrder, nol.seatZonesOnly, nol.seatSideZones, nol.seatFrontRows, nol.seatAutoZoom, nol.seatKeepTrying, nol.seatAutoComplete,
   nol.seatEdgeTrim, nol.seatGradeLimit, nol.priceAuto, nol.payFill, nol.payBank].forEach((input) => {
    if (input) input.addEventListener('change', nolSaveSettings);
  });

  const { nolTimerState } = await chrome.storage.local.get('nolTimerState');
  if (nolTimerState && nolTimerState.isRunning && (nolTimerState.openAt || nolTimerState.openTimestamp)) {
    nolStartCountdown(nolTimerState.openAt || nolTimerState.openTimestamp);
    nolAddLog('돌고 있던 타이머를 이어서 보여 드려요');
  }
  await nolSyncControls();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.nolArmed || changes.nolTimerState) nolSyncControls();
    const ts = changes.nolTimerState && changes.nolTimerState.newValue;
    if (ts && ts.isRunning && (ts.openAt || ts.openTimestamp)) nolStartCountdown(ts.openAt || ts.openTimestamp);
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.action !== 'string') return;
    if (msg.action === 'log' && msg.platform === 'nol') {
      nolAddLog(msg.text, msg.type || '');
      return;
    }
    if (msg.action === 'nol-timerFired') {
      if (msg.phase === 'call') {

        nolAddLog('오픈 시각이에요. 자동 호출이 됐는지 확인해요', 'success');
        return;
      }
      nolFlowShown = true;
      nol.statusDot.className = 'status-dot active';
      nol.statusText.textContent = '게이트로 가는 중이에요';
      nolAddLog(msg.mode === 'gate'
        ? '게이트로 미리 가요. 버튼이 켜지면 직접 눌러 주세요'
        : '게이트로 미리 가요. 오픈되면 자동으로 호출해요', 'success');
      return;
    }
    if (msg.action === 'nol-cue') {
      if (!flowStopped.nol) nolPlayCue(msg.kind, msg.times);
      return;
    }
    if (msg.action === 'nol-flow-status-update') {
      if (flowStopped.nol) return;
      const key = `${msg.state}|${msg.stateLabel || ''}`;
      if (!msg.quiet && Date.now() - (nolStateLoggedAt[key] || 0) > 15000) {
        nolStateLoggedAt[key] = Date.now();
        nolAddLog(msg.stateLabel || msg.state, msg.isError ? 'error' : 'success');
      }
      nolFlowShown = true;
      nolUpdateFlowStepper(msg.state);
      nol.statusDot.className = 'status-dot active';
      nol.statusText.textContent = msg.stateLabel || msg.state;
      markAttention(nol.statusText, !!msg.isError || msg.state === 'nol_gate_open', NOL_ERROR_STATES.test(msg.state) ? 'error' : '');
      if (msg.quiet) return;
      if (msg.state === 'nol_gate_open') showNotification(msg.stateLabel || '예매 버튼을 직접 눌러 주세요', true);
      else if (msg.state === 'nol_calling') showNotification('자동 호출 · 게이트를 다시 불러와요');
      else if (msg.state === 'nol_booking') showNotification('예매창에 들어왔어요');
      else if (msg.isError) showNotification(msg.stateLabel || '확인이 필요해요', true);
    }
  });

  nolAddLog('NOL 티켓이 준비됐어요');
  if (nol.targetUrl.value) nolRunPreflight();
}

const nolReady = nolInit();

const UpdateChecker = {
  NOTICE_FRESH_MS: 60 * 1000,

  SHEETS: {
    update: {
      title: '타이머가 돌고 있어요',
      body: '지금 적용하면 열어 둔 예매 사이트 탭을 새로고침해야 계속 동작해요. 그냥 두면 예매가 끝난 뒤 알아서 적용돼요.',
      action: '지금 적용',
    },
    reload: {
      title: '타이머가 돌고 있어요',
      body: '다시 불러오면 열어 둔 예매 사이트 탭을 새로고침해야 계속 동작해요.',
      action: '다시 불러오기',
    },
  },
  sheetKind: null,
  sheetWired: false,
  localVersion: null,
  busy: false,

  async init() {
    this.badge = $('#updateStatusBadge');
    this.commitInfo = $('#updateCommitInfo');
    this.checkBtn = $('#checkUpdateBtn');
    this.reloadBtn = $('#reloadExtBtn');
    this.applyBtn = $('#applyUpdateBtn');
    if (!this.badge || !this.checkBtn) return;

    this.localVersion = chrome.runtime.getManifest().version;
    this.checkBtn.addEventListener('click', () => this.checkForUpdate());
    if (this.reloadBtn) this.reloadBtn.addEventListener('click', () => this.requestReload());
    if (this.applyBtn) this.applyBtn.addEventListener('click', () => this.requestApply());

    chrome.storage.local.remove(['installedCommit', 'updateResult', 'lastUpdateCheck', 'pendingUpdate']).catch(() => {});

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.updateState && !this.busy) this.render(changes.updateState.newValue || {});
    });

    if (await this.showUpdateNotice()) return;
    this.render(await this.loadState());
  },

  async loadState() {
    try {
      return (await chrome.storage.local.get('updateState')).updateState || {};
    } catch (e) {
      return {};
    }
  },

  setBadge(kind, text) {
    this.badge.className = 'update-badge' + (kind ? ' ' + kind : '');
    this.badge.textContent = text;
  },

  showApply(show) {
    if (!this.applyBtn) return;
    this.applyBtn.style.display = show ? '' : 'none';
    this.applyBtn.disabled = false;
  },

  render(st) {
    const local = this.localVersion;
    this.showApply(false);
    this.commitInfo.textContent = 'v' + local;
    this.commitInfo.title = '';

    if (st.applying) {
      this.setBadge('checking', '업데이트하는 중…');
      return;
    }
    if (st.helperMissing) {
      this.setBadge('error', '설치.bat 다시 실행');
      this.commitInfo.title = '업데이트 도우미가 없어요. 설치.bat 을 한 번 더 실행해 주세요.'
        + (st.applyError ? '\n(' + st.applyError + ')' : '');
      return;
    }
    if (this.isNewerVersion(st.latest, local)) {
      this.commitInfo.textContent = `v${local} → v${st.latest}`;
      if (st.applyError) {
        this.setBadge('error', '업데이트하지 못했어요');
        this.commitInfo.title = st.applyError + '\n‘적용’을 눌러 다시 해 보세요.';
      } else {
        this.setBadge('has-update', '새 버전 있어요');
        this.commitInfo.title = '예매 중이 아니고 확장 창·예매 사이트 탭이 닫혀 있을 때 알아서 적용돼요.\n지금 하려면 ‘적용’을 누르세요.';
      }
      this.showApply(true);
      return;
    }
    this.setBadge('up-to-date', '자동 업데이트');
    this.commitInfo.title = '새 버전이 나오면 알아서 받아요. 예매 중이면 끝난 뒤에 적용돼요.';
  },

  isNewerVersion(remote, local) {
    const a = String(remote || '').split('.').map((n) => parseInt(n, 10) || 0);
    const b = String(local || '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  },

  async checkForUpdate() {
    this.busy = true;
    this.setBadge('checking', '확인하는 중…');
    this.checkBtn.disabled = true;
    try {
      const res = await chrome.runtime.sendMessage({ action: 'update-check' });
      this.render((res && res.state) || await this.loadState());
      if (!res || !res.ok) {
        this.setBadge('error', '확인하지 못했어요');
        this.commitInfo.title = (res && res.error) || '';
      } else if (!res.hasUpdate) {
        this.setBadge('up-to-date', '최신이에요');
      }
    } catch (e) {
      this.setBadge('error', '확인하지 못했어요');
      this.commitInfo.title = e.message;
      console.error('[UpdateChecker] 확인 실패:', e);
    } finally {
      this.busy = false;
      this.checkBtn.disabled = false;
    }
  },

  async requestApply() {
    if (await this.hasActiveRun() && this.openSheet('update')) return;
    this.doApply();
  },

  async doApply() {
    this.busy = true;
    this.setBadge('checking', '업데이트하는 중…');
    this.checkBtn.disabled = true;
    if (this.applyBtn) this.applyBtn.disabled = true;
    let res = null;
    try {
      res = await chrome.runtime.sendMessage({ action: 'update-apply' });
    } catch (e) {
      res = null;
    }
    if (res && res.ok) {
      this.setBadge('up-to-date', '다시 여는 중…');
      return;
    }
    this.busy = false;
    this.checkBtn.disabled = false;
    this.render(await this.loadState());
  },

  async hasActiveRun() {
    try {
      const st = await chrome.storage.local.get(['timerState', 'tlTimerState', 'tlArmed', 'nolTimerState', 'nolArmed']);
      const now = Date.now();
      return !!((st.timerState && st.timerState.isRunning)
        || (st.tlTimerState && st.tlTimerState.isRunning) || (st.tlArmed && st.tlArmed.until > now)
        || (st.nolTimerState && st.nolTimerState.isRunning) || (st.nolArmed && st.nolArmed.until > now));
    } catch (e) {
      return false;
    }
  },

  async requestReload() {
    if (await this.hasActiveRun() && this.openSheet('reload')) return;
    this.reloadExtension();
  },

  async reloadExtension() {
    try {
      await chrome.runtime.sendMessage({ action: 'reload-extension', updated: false, commit: '' });
    } catch (e) {   }

    setTimeout(() => chrome.runtime.reload(), 1500);
  },

  async showUpdateNotice() {
    let notice = null;
    try {
      notice = (await chrome.storage.local.get('updateNotice')).updateNotice || null;
      if (notice) await chrome.storage.local.remove('updateNotice');
    } catch (e) {
      return false;
    }
    const age = notice ? Date.now() - Number(notice.at) : -1;
    if (!(age >= 0 && age <= this.NOTICE_FRESH_MS)) return false;
    this.setBadge('up-to-date', '업데이트했어요');
    this.commitInfo.textContent = 'v' + this.localVersion;
    this.showApply(false);
    setTimeout(async () => { if (!this.busy) this.render(await this.loadState()); }, 4000);
    return true;
  },

  sheetNodes() {
    if (typeof document === 'undefined') return null;
    const box = $('#updateSheet');
    const dim = $('#updateDim');
    return box && dim ? { box, dim } : null;
  },

  isSheetOpen() {
    const n = this.sheetNodes();
    return !!(n && n.box.classList.contains('open'));
  },

  setSheetNote(text) {
    const note = this.sheetNodes() ? $('#updateSheetNote') : null;
    if (note) note.textContent = text || '';
  },

  openSheet(kind) {
    const n = this.sheetNodes();
    const text = this.SHEETS[kind];
    if (!n || !text) return false;
    if (!this.sheetWired) {
      this.sheetWired = true;
      n.dim.addEventListener('click', () => this.closeSheet());
      $('#updateSheetClose').addEventListener('click', () => this.closeSheet());
      $('#updateSheetAction').addEventListener('click', () => this.sheetAction());
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.isSheetOpen()) this.closeSheet(); });
    }
    this.sheetKind = kind;
    $('#updateSheetTitle').textContent = text.title;
    $('#updateSheetText').textContent = text.body;
    $('#updateSheetAction').textContent = text.action;
    $('#updateSheetAction').disabled = false;
    this.setSheetNote('');
    n.box.classList.add('open');
    n.dim.hidden = false;
    n.box.focus({ preventScroll: true });
    return true;
  },

  closeSheet() {
    const n = this.sheetNodes();
    if (!n) return;
    n.box.classList.remove('open');
    n.dim.hidden = true;
  },

  sheetAction() {
    const kind = this.sheetKind;
    this.closeSheet();
    if (kind === 'update') this.doApply();
    else this.reloadExtension();
  },
};

UpdateChecker.init();

const ShareSheet = {
  BACKUP_MS: 24 * 60 * 60 * 1000,
  wired: false,
  parsed: null,
  backup: null,
  site: 'melon',
  posts: [],
  selectedId: null,
  loading: false,
  listSeq: 0,
  pickSeq: 0,

  maps() {
    return { melon: el, ticketlink: tl, nol };
  },

  saver(site) {
    return { melon: saveSettings, ticketlink: tlSaveSettings, nol: nolSaveSettings }[site] || null;
  },

  nodes() {
    const box = $('#shareSheet');
    const dim = $('#shareDim');
    return box && dim ? { box, dim } : null;
  },

  init() {
    const btn = $('#shareOpenBtn');
    if (btn) btn.addEventListener('click', () => this.open());
    this.showAppliedNotice();
  },

  wire() {
    if (this.wired) return;
    this.wired = true;
    const n = this.nodes();
    n.dim.addEventListener('click', () => this.close());
    $('#shareClose').addEventListener('click', () => this.close());
    $('#sharePostBtn').addEventListener('click', () => this.post());
    $('#shareTitle').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      this.post();
    });
    $('#shareApply').addEventListener('click', () => this.apply());
    $('#shareUndoBtn').addEventListener('click', () => this.undo());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.isOpen()) this.close(); });
  },

  isOpen() {
    const n = this.nodes();
    return !!(n && n.box.classList.contains('open'));
  },

  async open() {
    const n = this.nodes();
    if (!n) return;
    this.wire();
    this.site = currentPlatform;
    $('#shareSheetTitle').textContent = SettingsShare.siteName(this.site) + ' 세팅';
    $('#shareTitle').value = '';
    $('#shareTitle').placeholder = this.defaultTitle(this.site);
    this.parsed = null;
    this.selectedId = null;
    this.posts = [];
    this.pickSeq++;
    this.setNote('');
    this.renderPreview();
    n.box.classList.add('open');
    n.dim.hidden = false;
    n.box.focus({ preventScroll: true });
    await Promise.all([this.renderUndo(), this.load()]);
  },

  close() {
    const n = this.nodes();
    if (!n) return;
    this.listSeq++;
    this.pickSeq++;
    n.box.classList.remove('open');
    n.dim.hidden = true;
  },

  setNote(text) {
    const note = $('#shareNote');
    if (note) note.textContent = text || '';
  },

  defaultTitle(site) {
    const m = this.maps()[site];
    const d = m && m.targetDate ? m.targetDate.value : '';
    const t = m && m.targetTime ? m.targetTime.value : '';
    const name = SettingsShare.siteName(site);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return name;
    const [, mo, da] = d.split('-');
    return `${name} ${parseInt(mo, 10)}/${parseInt(da, 10)}` + (t ? ' ' + t.slice(0, 5) : '');
  },

  optionOk(site, key, value) {
    const map = this.maps()[site];
    const node = map && map[key];
    if (!node || node.tagName !== 'SELECT') return true;
    return [...node.options].some((o) => o.value === String(value));
  },

  async needLogin(res) {
    if (!res || !res.needLogin) return false;
    this.close();
    await Account.denied(res);
    return true;
  },

  async decodePost(post, site) {
    if (!post || post.site !== site) return null;
    try {
      const parsed = await SettingsShare.decode(post.code, (s, key, value) => this.optionOk(s, key, value));
      return parsed.site === site ? { ...post, parsed } : null;
    } catch (e) {
      return null;
    }
  },

  async load() {
    const site = this.site;
    const seq = ++this.listSeq;
    this.loading = true;
    this.renderList();
    const res = await Account.ask({ action: 'board-list', site });
    if (seq !== this.listSeq) return;
    if (!res || !res.success || !Array.isArray(res.posts)) {
      this.loading = false;
      this.renderList();
      if (await this.needLogin(res)) return;
      this.setNote((res && res.message) || '글을 불러오지 못했어요');
      return;
    }
    const posts = await Promise.all(res.posts.map((post) => this.decodePost(post, site)));
    if (seq !== this.listSeq) return;
    this.loading = false;
    this.posts = posts.filter(Boolean);
    this.renderList();
  },

  ago(ts) {
    const at = Number(ts);
    if (!(at > 0)) return '';
    const min = Math.floor((Date.now() - at) / 60000);
    if (min < 1) return '방금';
    if (min < 60) return `${min}분 전`;
    const hour = Math.floor(min / 60);
    if (hour < 24) return `${hour}시간 전`;
    const day = Math.floor(hour / 24);
    if (day < 30) return `${day}일 전`;
    const d = new Date(at);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  },

  renderList() {
    const list = $('#boardList');
    const empty = $('#boardEmpty');
    const admin = !!(Account.user && Account.user.role === 'admin');
    list.textContent = '';
    this.posts.forEach((p) => list.append(this.item(p, p.mine || admin)));
    empty.hidden = this.posts.length > 0;
    empty.textContent = this.loading ? '불러오는 중…' : '아직 올라온 세팅이 없어요';
  },

  item(p, canDelete) {
    const row = document.createElement('div');
    row.className = 'board-item';
    row.dataset.id = p.id;
    row.tabIndex = 0;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(p.id === this.selectedId));
    const top = document.createElement('div');
    top.className = 'board-top';
    const title = document.createElement('div');
    title.className = 'share-preview-title';
    title.textContent = p.title || p.parsed.title || SettingsShare.siteName(p.site);
    top.append(title);
    if (canDelete) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-s board-del';
      del.textContent = '삭제';
      del.addEventListener('click', (e) => { e.stopPropagation(); this.remove(p, del); });
      del.addEventListener('keydown', (e) => e.stopPropagation());
      top.append(del);
    }
    const lines = document.createElement('div');
    lines.className = 'share-preview-lines';
    SettingsShare.summary(p.site, p.parsed.data).forEach((line) => {
      const div = document.createElement('div');
      div.textContent = line;
      lines.append(div);
    });
    const meta = document.createElement('div');
    meta.className = 'board-meta';
    meta.textContent = [p.author, this.ago(p.createdAt)].filter(Boolean).join(' · ');
    row.append(top, lines, meta);
    row.addEventListener('click', () => this.pick(p));
    row.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.pick(p);
    });
    return row;
  },

  markSelected() {
    document.querySelectorAll('#boardList .board-item').forEach((row) => {
      row.setAttribute('aria-selected', String(row.dataset.id === this.selectedId));
    });
  },

  async pick(p) {
    const seq = ++this.pickSeq;
    this.selectedId = p.id;
    this.parsed = p.parsed;
    this.markSelected();
    this.setNote('');
    this.renderPreview();
    let busy = false;
    try { busy = (await readBusySites())[p.site]; } catch (e) { busy = false; }
    if (seq !== this.pickSeq || !busy) return;
    $('#shareApply').disabled = true;
    this.setNote(`${SettingsShare.siteName(p.site)} 타이머가 도는 중이라 지금은 못 바꿔요`);
  },

  renderPreview() {
    $('#shareApply').disabled = !this.parsed;
  },

  async post() {
    const site = this.site;
    const save = this.saver(site);
    const btn = $('#sharePostBtn');
    if (!save || btn.disabled) return;
    this.setNote('');
    btn.disabled = true;
    try {
      const settings = await save();
      const title = $('#shareTitle').value.trim() || this.defaultTitle(site);
      const code = await SettingsShare.encode(site, title, settings);
      const res = await Account.ask({ action: 'board-post', site, title, code });
      if (!res || !res.success) {
        if (await this.needLogin(res)) return;
        this.setNote((res && res.message) || '올리지 못했어요');
        return;
      }
      $('#shareTitle').value = '';
      showNotification('올렸어요');
      const added = await this.decodePost(res.post, site);
      if (added && site === this.site && this.isOpen()) {
        this.posts = [added, ...this.posts.filter((x) => x.id !== added.id)];
        this.renderList();
      }
    } catch (e) {
      this.setNote(e && e.shareMessage ? e.message : '올리지 못했어요');
    } finally {
      btn.disabled = false;
    }
  },

  async remove(p, btn) {
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.textContent = '정말 삭제';
      setTimeout(() => {
        if (btn.disabled) return;
        btn.classList.remove('confirm');
        btn.textContent = '삭제';
      }, 4000);
      return;
    }
    btn.disabled = true;
    const res = await Account.ask({ action: 'board-delete', id: p.id });
    if (!res || !res.success) {
      btn.disabled = false;
      if (await this.needLogin(res)) return;
      this.setNote((res && res.message) || '지우지 못했어요');
      return;
    }
    this.posts = this.posts.filter((x) => x.id !== p.id);
    if (this.selectedId === p.id) {
      this.selectedId = null;
      this.parsed = null;
      this.pickSeq++;
      this.setNote('');
      this.renderPreview();
    }
    this.renderList();
    showNotification('지웠어요');
  },

  async apply() {
    const p = this.parsed;
    if (!p) return;
    $('#shareApply').disabled = true;
    try {
      if ((await readBusySites())[p.site]) {
        this.setNote(`${SettingsShare.siteName(p.site)} 타이머가 도는 중이라 지금은 못 바꿔요`);
        return;
      }
      const key = SettingsShare.storageKey(p.site);
      const current = (await chrome.storage.local.get(key))[key] || {};
      await chrome.storage.local.set({
        shareBackup: { site: p.site, settings: current, at: Date.now() },
        [key]: SettingsShare.merge(current, p.data),
        selectedPlatform: p.site,
      });
      try { sessionStorage.setItem('shareApplied', 'apply'); } catch (e) {   }
      location.reload();
    } catch (e) {
      $('#shareApply').disabled = false;
      this.setNote('적용하지 못했어요');
    }
  },

  async renderUndo() {
    let backup = null;
    try { backup = (await chrome.storage.local.get('shareBackup')).shareBackup || null; } catch (e) { backup = null; }
    const ok = !!(backup && SettingsShare.storageKey(backup.site) && backup.settings && Date.now() - Number(backup.at) < this.BACKUP_MS);
    this.backup = ok ? backup : null;
    $('#shareUndoBtn').hidden = !ok;
  },

  async undo() {
    const b = this.backup;
    if (!b) return;
    try {
      if ((await readBusySites())[b.site]) {
        this.setNote(`${SettingsShare.siteName(b.site)} 타이머가 도는 중이라 지금은 못 바꿔요`);
        return;
      }
      await chrome.storage.local.set({ [SettingsShare.storageKey(b.site)]: b.settings, selectedPlatform: b.site });
      await chrome.storage.local.remove('shareBackup');
      try { sessionStorage.setItem('shareApplied', 'undo'); } catch (e) {   }
      location.reload();
    } catch (e) {
      this.setNote('되돌리지 못했어요');
    }
  },

  showAppliedNotice() {
    let kind = null;
    try {
      kind = sessionStorage.getItem('shareApplied');
      sessionStorage.removeItem('shareApplied');
    } catch (e) {
      kind = null;
    }
    if (kind === 'apply') showNotification('받은 세팅을 적용했어요');
    else if (kind === 'undo') showNotification('적용 전으로 되돌렸어요');
  },
};

ShareSheet.init();

async function readBusySites() {
  const st = await chrome.storage.local.get(['timerState', 'tlTimerState', 'tlArmed', 'nolTimerState', 'nolArmed']);
  const now = Date.now();
  return {
    melon: !!(st.timerState && st.timerState.isRunning),
    ticketlink: !!((st.tlTimerState && st.tlTimerState.isRunning) || (st.tlArmed && st.tlArmed.until > now)),
    nol: !!((st.nolTimerState && st.nolTimerState.isRunning) || (st.nolArmed && st.nolArmed.until > now)),
  };
}

async function syncTabBadges() {
  let sites;
  try {
    sites = await readBusySites();
  } catch (e) {
    return;
  }
  const busy = { tabMelon: sites.melon, tabTicketlink: sites.ticketlink, tabNol: sites.nol };
  Object.keys(busy).forEach((id) => {
    const tab = document.getElementById(id);
    if (!tab) return;
    if (busy[id]) { tab.dataset.busy = '1'; tab.title = '돌아가는 중이에요'; } else { delete tab.dataset.busy; tab.removeAttribute('title'); }
  });
}

Promise.all([initReady, nolReady]).catch((e) => console.error('[티켓매크로] 초기화 오류:', e)).then(() => {

  ['#countdown', '#tlCountdown', '#nolCountdown'].forEach((sel) => {
    const node = $(sel);
    if (node && !node.dataset.text) setCountdownText(node, node.textContent.trim() || '00:00:00.000');
  });

  const ticketInputs = {
    melon: ['#targetUrl', '#targetDate', '#targetTime'],
    ticketlink: ['#tlTargetUrl', '#tlTargetDate', '#tlTargetTime'],
    nol: ['#nolTargetUrl', '#nolTargetDate', '#nolTargetTime'],
  };
  Object.keys(ticketInputs).forEach((kind) => {
    ticketInputs[kind].forEach((sel) => {
      const input = $(sel);
      if (!input) return;
      input.addEventListener('input', () => renderTicket(kind));
      input.addEventListener('change', () => renderTicket(kind));
    });
    renderTicket(kind);
  });

  const fill = $('#nolFillOpenBtn');
  if (fill) fill.addEventListener('click', () => setTimeout(() => renderTicket('nol'), 600));

  refreshOrdinals();
  document.querySelectorAll('.index-btn').forEach((btn) => btn.addEventListener('click', refreshOrdinals));
  document.querySelectorAll('[data-ordinal-summary][data-when]').forEach((node) => {
    const gate = document.getElementById(node.dataset.when);
    if (gate) gate.addEventListener('change', refreshOrdinals);
  });
  syncRelevance();

  document.querySelectorAll('[data-pf-toggle]').forEach((head) => {
    const section = head.closest('.pf');
    if (!section) return;
    head.setAttribute('role', 'button');
    head.setAttribute('tabindex', '0');
    const toggle = () => { head.setAttribute('aria-expanded', String(section.classList.toggle('open'))); };
    head.setAttribute('aria-expanded', 'false');
    head.addEventListener('click', (e) => { if (!e.target.closest('button')) toggle(); });
    head.addEventListener('keydown', (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target.closest('button')) return;
      e.preventDefault();
      toggle();
    });
  });

  document.querySelectorAll('[data-log-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dock = btn.closest('.dock');
      if (!dock) return;
      const open = dock.classList.toggle('log-open');
      btn.setAttribute('aria-expanded', String(open));
      const box = dock.querySelector('.log-box');
      if (box) box.scrollTop = box.scrollHeight;
    });
  });

  const sheetDim = document.createElement('div');
  sheetDim.className = 'sheet-dim';
  sheetDim.hidden = true;
  document.body.appendChild(sheetDim);
  const sheets = [];
  const openSheets = () => sheets.filter((x) => x.body.classList.contains('open'));
  const closeSheets = () => { openSheets().forEach((x) => x.header.click()); };
  const makeSheet = (header, body, title) => {
    const head = document.createElement('div');
    head.className = 'sheet-head';
    head.textContent = title;
    const scroll = document.createElement('div');
    scroll.className = 'sheet-scroll';
    while (body.firstChild) scroll.appendChild(body.firstChild);
    const foot = document.createElement('div');
    foot.className = 'sheet-foot';
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-primary';
    done.textContent = '확인';
    done.addEventListener('click', () => { if (body.classList.contains('open')) header.click(); });
    foot.appendChild(done);
    body.append(head, scroll, foot);
    body.setAttribute('role', 'dialog');
    body.setAttribute('aria-label', title);
    body.tabIndex = -1;
    sheets.push({ header, body });
    header.addEventListener('click', () => {
      const open = body.classList.contains('open');
      sheetDim.hidden = openSheets().length === 0;
      if (open) { scroll.scrollTop = 0; body.focus({ preventScroll: true }); }
    });
  };
  document.querySelectorAll('.section-header, .sub-header').forEach((header) => {
    const bodyId = header.getAttribute('data-sec') || header.getAttribute('data-sub');
    const body = bodyId && document.getElementById(bodyId);
    if (body) makeSheet(header, body, header.textContent.trim());
  });
  if ($('#debugToggle') && $('#debugPanel')) makeSheet($('#debugToggle'), $('#debugPanel'), '페이지 진단');
  sheetDim.addEventListener('click', closeSheets);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

  document.querySelectorAll('.section-header, .sub-header').forEach((header) => {
    const bodyId = header.getAttribute('data-sec') || header.getAttribute('data-sub');
    const body = bodyId && document.getElementById(bodyId);
    if (!body) return;
    header.setAttribute('role', 'button');
    header.setAttribute('tabindex', '0');
    header.setAttribute('aria-controls', bodyId);
    const sync = () => header.setAttribute('aria-expanded', String(body.classList.contains('open')));
    header.addEventListener('click', sync);
    header.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      header.click();
    });
    sync();
  });

  syncTabBadges();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.timerState || changes.tlTimerState || changes.tlArmed || changes.nolTimerState || changes.nolArmed) syncTabBadges();
  });
});
