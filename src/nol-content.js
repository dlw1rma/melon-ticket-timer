

(function () {
  'use strict';

  const PREFIX = '[NOL티켓]';
  const log = (...a) => console.log(PREFIX, ...a);
  const warn = (...a) => console.warn(PREFIX, ...a);

  const HOSTS = {
    product: 'nol.yanolja.com',
    booking: 'tickets.interpark.com',
    legacyBooking: 'poticket.interpark.com',
    sso: 'https://sso.yanolja.com',
    gates: 'https://tickets.interpark.com',
  };

  const BIZ_CODE = '61776';
  const CHANNEL = 'Gates';

  const MAX_CALLS = 3;
  const CALL_GAP_MS = 800;
  const AUTO_ENTER_WAIT_MS = 1500;
  const MANUAL_WAIT_MS = 6000;
  const CERT_SETTLE_MS = 700;

  const SEL = {

    aside: '#booking-aside-container',
    asideTitle: '#booking-aside-container h3',

    gateButtons: '.buttons',
    gateBookingBtn: '.buttons button[class*="_button_"]',
    gateStepTitle: 'main h2, [class*="_header_"] h2',
    gateDialogText: '[class*="_dialog_"] h2',

    waitMyRank: '[class*="StatusBox_mainText__"] > strong',

    osMonth: '[class*="EntCalendar_month__"]',
    osMonthPrev: '#swiperButtonPrev',
    osMonthNext: '#swiperButtonNext',
    osDayGrid: '[class*="EntCalendar_grid__"]',
    osDayBtn: 'button[class*="EntCalendar_dateButton__"]',
    osDayNum: '[class*="EntCalendar_number__"]',
    osRoundBtn: 'button[class*="TimeBlock_timeButton__"]',
    osRoundClock: '[class*="TimeBlock_clock__"]',
    osWaitlistBtn: 'button[class*="TimeBlock_waitingButton__"]',
    osNextBtn: '[class*="ScheduleContent_footerButton__"] button',

    osModal: '[class*="ModalLayout_outerWrap__"]',
    osModalTitle: '[class*="ModalLayout_headerTitle__"]',
    osModalFooterBtn: '[class*="ModalLayout_footer__"] button',
    osCaptcha: '[class*="ModalCaptchaText_layerWrap__"]',
    osCaptchaInput: 'input[class*="ModalCaptchaText_captchaInput__"]',

    osAlert: '[role="alertdialog"], [class*="dialog__container"]',
    osAlertText: '#dialogMessage, [class*="dialog__title"]',

    osSeatMap: '[class*="SeatMap_seatMap__"]',
    osSeat: 'circle.js-seat',
    osSeatClass: 'SeatMap_seatSvg__',
    osSeatDisabled: 'SeatMap_disabled__',
    osSeatSelected: 'SeatMap_selected__',
    osSeatSvg: '[class*="SeatMap_seatGroup__"] svg, [class*="SeatMap_seatMap__"] svg[viewBox]',

    osBlockImg: '[class*="SeatMap_blockImg__"]',
    osZoomFit: 'button[aria-label="좌석도 전체보기"]',

    osZoomWrap: '[class*="EntZoomableWrapper_wrapper__"], [class*="SeatPlan_wrapper__"]',
    osSeatPlan: '[class*="SeatPlan_svgWrap__"], [class*="SeatPlan_seatPlan__"]',

    osSelectedPanel: '[class*="InfoSelected_outerWrap__"]',
    osSelectedItems: '[class*="InfoSelected_contentItem__"]',
    osSelectedCount: '[class*="InfoSelected_headerLength__"]',
    osCompleteBtn: '[class*="InfoSelected_footer__"] button',
    osToast: '[class*="toast__content"]',

    prGroup: '[class*="PriceGroup_group__"]',
    prTitle: '[class*="PriceGroup_title__"]',
    prCur: '[class*="PriceGroup_countCurrent__"]',
    prMax: '[class*="PriceGroup_countMax__"]',
    prItem: 'li[class*="PriceItem_typeItem__"]',
    prPlus: 'button[class*="stepper__incrementButton"]',
    prInput: 'input[role="spinbutton"]',
    prFooter: '[class*="PriceContent_footer__"]',
    prAmount: '[class*="PriceContent_info__"]',
    prOrder: '[class*="PriceContent_footer__"] button.entButtonGlobal',
    prModal: '[class*="ModalPriceNotice_"], [class*="ModalRandomNumber_"], [class*="ModalMembershipCertify_"], [class*="ModalHpointCertify_"], [class*="CertifyFailDialog_"]',

    payTab: 'button[class*="PayMethodOthers_tabButton__"]',
    payTabActive: 'PayMethodOthers_active__',
    payGroup: '[class*="PayMethod_details__"]',
    payGroupOpen: 'PayMethod_open__',
    paySummary: 'button[class*="PayMethod_summary__"]',
    payBank: '#bankOption',
    payTicketLine: '[class*="TicketInfo_seatInfoLine__"]',
    payTicketCount: '[class*="TicketInfo_count__"]',
    paySumRow: '[class*="PaySummary_row__"]',
  };

  const NOTICE_TITLE = '예매 안내';
  const NOTICE_BUTTON = '확인하고 예매하기';
  const SEAT_MAX_ATTEMPTS = 5;
  const SEAT_SETTLE_MS = 1500;
  const SEAT_MARK_MS = 1500;
  const SEAT_QUICK_MS = 300;
  const NET_GRACE_MS = 60;
  const SEAT_RETRY_AFTER_MS = 15000;
  const SEAT_LIMIT_MS = 10 * 60 * 1000;
  const NAV_SETTLE_MS = 3000;
  const NAV_STABLE_MS = 150;
  const NAV_BLIND_STABLE_MS = 250;
  const NAV_STILL_MS = 120;
  const NAV_STATUS_MS = 4500;
  const NAV_BLIND_MS = 1200;
  const NAV_FRESH_MS = 4500;
  const NAV_DWELL_MS = 4000;
  const NAV_EMPTY_MS = 700;
  const NAV_UNSURE_MS = 1500;
  const NAV_DRAG_MS = 400;
  const NET_APPLY_MS = 150;
  const NAV_PROBE = [8, 24];
  const NAV_ROUND_REST_MS = 3000;
  const NAV_USER_IDLE_MS = 4000;
  const COMPLETE_LABEL = '선택 완료';
  const COMPLETE_WAIT_MS = 3000;
  const COMPLETE_MAX_PRESSES = 12;
  const BUSY_TEXT = '이전 요청을 처리 중';

  const TAKEN_RE = /이미\s*선점|이미\s*선택|다른\s*고객/;
  const PRICE_WAIT_MS = 8000;
  const ORDER_WAIT_MS = 10000;
  const PAY_WAIT_MS = 10000;

  const BANNER_ID = '__nol_banner__';

  const Life = {
    dead: false,
    stopped: false,
    intervals: new Set(),
    observers: new Set(),
    alive() {
      if (this.dead) return false;
      let ok = false;
      try { ok = !!(chrome.runtime && chrome.runtime.id); } catch (e) { ok = false; }
      if (!ok) this.shutdown();
      return ok;
    },
    canAct() { return !this.stopped && this.alive(); },
    setInterval(fn, ms) {
      const id = setInterval(() => { if (this.canAct()) fn(); }, ms);
      this.intervals.add(id);
      return id;
    },
    clearInterval(id) { clearInterval(id); this.intervals.delete(id); },

    observe(target, options, fn) {
      const mo = new MutationObserver((list) => {
        if (!this.canAct()) return;
        const banner = document.getElementById(BANNER_ID);
        if (banner && list.every((m) => m.target === banner || banner.contains(m.target))) return;
        fn(list);
      });
      mo.observe(target, options);
      this.observers.add(mo);
      return mo;
    },
    clearAll() {
      for (const id of this.intervals) clearInterval(id);
      this.intervals.clear();
      for (const mo of this.observers) mo.disconnect();
      this.observers.clear();
      const b = document.getElementById(BANNER_ID);
      if (b) b.remove();
    },
    stopFlow() {
      this.stopped = true;
      this.clearAll();
      console.log(PREFIX, '정지 요청 → 이 탭의 동작을 멈춤');
    },
    shutdown() {
      if (this.dead) return;
      this.dead = true;
      this.clearAll();
      if (this.timer) clearInterval(this.timer);
      console.log(PREFIX, '확장 프로그램이 꺼졌거나 새로고침됨 → 이 탭의 동작을 모두 멈춤');
    },
  };
  Life.timer = setInterval(() => { Life.alive(); }, 1000);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function pageType() {
    const host = location.hostname;
    const p = location.pathname;
    if (host === HOSTS.product) return /^\/ticket\/products\/[^/]+/.test(p) ? 'product' : 'other';
    if (host === HOSTS.booking) {
      if (/^\/(gates\/)?([a-z]{2}\/)?error(\/|$)/.test(p) || /^\/onestop\/error/.test(p)) return 'error';
      if (/^\/gates\//.test(p)) return 'gate';
      if (/^\/waiting(\/|$)/.test(p)) return 'waiting';
      if (/^\/onestop(\/|$)/.test(p)) return 'booking';
      return 'other';
    }
    if (host === HOSTS.legacyBooking) return /\/Book\//i.test(p) ? 'booking' : 'other';
    return 'other';
  }

  function goodsCodeHere() {
    let m = location.pathname.match(/^\/ticket\/products\/([A-Za-z0-9]+)/);
    if (m) return m[1];
    m = location.pathname.match(/^\/gates\/(?:[a-z]{2}\/)?(?:ticket|global)\/([A-Za-z0-9]+)/);
    if (m) return m[1];
    m = location.search.match(/[?&](?:gc|goodsCode)=([A-Za-z0-9]+)/);
    return m ? m[1] : null;
  }

  let memberOk = false;

  async function loadSettings() {
    if (!Life.alive()) return null;
    try {
      const { nolSettings, auth } = await chrome.storage.local.get(['nolSettings', 'auth']);
      memberOk = TMGate.ok(auth);
      return nolSettings || {};
    } catch (e) {
      return Life.alive() ? {} : null;
    }
  }

  async function readArmed() {
    if (!Life.alive()) return null;
    try {
      const { nolArmed } = await chrome.storage.local.get('nolArmed');
      if (!nolArmed || !nolArmed.until || Date.now() > nolArmed.until) return null;
      const here = goodsCodeHere();
      if (nolArmed.goodsCode && here && String(nolArmed.goodsCode) !== String(here)) return null;
      return nolArmed;
    } catch (e) {
      return null;
    }
  }

  async function readRun(armed) {
    const fresh = { at: armed.at, calls: 0, lastCallAt: 0, certSeen: false, pick: null };
    try {
      const { nolRun } = await chrome.storage.local.get('nolRun');
      return nolRun && nolRun.at === armed.at ? Object.assign(fresh, nolRun) : fresh;
    } catch (e) {
      return fresh;
    }
  }

  async function writeRun(run) {
    try {
      await chrome.storage.local.set({ nolRun: run });
      return true;
    } catch (e) {
      return false;
    }
  }

  let keptAt = 0;
  function keepArmed() {
    if (!Life.canAct() || Date.now() - keptAt < 60000) return;
    keptAt = Date.now();
    try { chrome.runtime.sendMessage({ action: 'nol-keep-armed' }).catch(() => {}); } catch (e) {   }
  }

  function updateState(state, label, isError, quiet) {
    if (!Life.alive()) return;
    try {
      chrome.runtime.sendMessage({
        action: 'nol-flow-status-update', state, stateLabel: label || state, isError: !!isError, quiet: !!quiet,
      }).catch(() => {});
    } catch (e) {   }
  }

  function cue(kind, times) {
    if (!Life.alive()) return;
    try { chrome.runtime.sendMessage({ action: 'nol-cue', kind, times: times || 1 }).catch(() => {}); } catch (e) {   }
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const n = times || 1;
      for (let i = 0; i < n; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = kind === 'go' ? 1320 : 880;
        const t = ctx.currentTime + i * 0.25;
        const len = kind === 'go' ? 0.6 : 0.16;
        gain.gain.setValueAtTime(0.2, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + len);
        osc.start(t); osc.stop(t + len + 0.02);
      }
    } catch (e) {   }
  }

  const TONES = { info: '#3182f6', wait: '#fe9800', act: '#3182f6', ok: '#03b26c' };
  function showBanner(text, tone) {
    let d = document.getElementById(BANNER_ID);
    if (!d) {
      d = document.createElement('div');
      d.id = BANNER_ID;
      d.setAttribute('role', 'status');
      (document.body || document.documentElement).appendChild(d);
    }
    const key = `${tone}|${text}`;
    if (d.dataset.key === key) return;
    d.dataset.key = key;
    const color = TONES[tone] || TONES.info;
    const urgent = tone === 'act';
    d.textContent = text;
    d.style.cssText = [
      'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)', 'z-index:2147483647',
      'box-sizing:border-box', 'max-width:calc(100vw - 24px)', 'width:max-content',
      `padding:${urgent ? '16px 22px' : '12px 18px 12px 34px'}`,
      'border-radius:16px',
      `background:${urgent ? color : `radial-gradient(circle at 18px 50%, ${color} 4px, transparent 4.5px), #333d4b`}`, 'color:#fff',
      `font:600 ${urgent ? '17px/25.5px' : '15px/22.5px'} -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",Pretendard,"Noto Sans KR","Malgun Gothic",sans-serif`,
      'text-align:center', 'word-break:keep-all',
      'box-shadow:0 8px 24px rgba(0,0,0,.2)',
      'pointer-events:none',
      'user-select:none',
    ].join(';');
  }

  if (window.RD) {
    RD.onMiss((m) => showBanner('⚠️ 화면이 바뀐 것 같아요. 선택자 점검이 필요해요 (' + m.name + ')', 'wait'));
    window.__nolHealth = function () {
      const has = (s) => !!RD.pick(s, { visible: false });
      let group = '상품 페이지';
      let lms = [{ name: '예매 상자', sel: SEL.aside, optional: true }];
      if (has(SEL.osSeatMap) || has(SEL.osDayGrid) || has(SEL.osSelectedPanel)) {
        group = '예매창(onestop)';
        lms = [{ name: '좌석도', sel: SEL.osSeatMap, optional: true }, { name: '선택 패널', sel: SEL.osSelectedPanel, optional: true }, { name: '달력', sel: SEL.osDayGrid, optional: true }];
      } else if (has(SEL.gateButtons)) { group = '게이트'; lms = [{ name: '버튼 상자', sel: SEL.gateButtons }]; }
      const res = RD.watch(group, lms, {});
      console.log('[NOL] 화면 점검(' + group + '):', res.ok ? '정상' : '빠진 것 → ' + res.missing.join(', '));
      return res;
    };
  }

  const ProductPage = {

    readPageData() {
      const goodsCode = goodsCodeHere();
      let placeCode = null;
      let bookingOpenTime = null;
      let playEndDate = null;
      try {
        const html = document.documentElement.innerHTML;
        if (goodsCode) {
          const m = html.match(new RegExp(goodsCode + ':([A-Za-z0-9]{4,})'));
          if (m) placeCode = m[1];
        }
        if (!placeCode) {
          const m = html.match(/placeCode\\?"\s*:\s*\\?"([A-Za-z0-9]{4,})/);
          if (m) placeCode = m[1];
        }
        const o = html.match(/bookingOpenTime\\?"\s*:\s*\\?"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
        if (o) bookingOpenTime = o[1];

        const ends = html.match(/playEndDate\\?"\s*:\s*\\?"(\d{4}-\d{2}-\d{2})/g) || [];
        for (const e of ends) {
          const d = e.match(/(\d{4}-\d{2}-\d{2})/)[1];
          if (!playEndDate || d > playEndDate) playEndDate = d;
        }
      } catch (e) {   }
      return { goodsCode, placeCode, bookingOpenTime, playEndDate };
    },

    async readAuth() {
      try {
        const res = await fetch('/ticket/products/api/auth?includeTier=true', { credentials: 'same-origin' });
        if (!res.ok) return null;
        const j = await res.json();
        return { isLoggedIn: !!j.isLoggedIn, isIdentityValid: !!j.isIdentityValid };
      } catch (e) {
        return null;
      }
    },

    async readSchedules(goodsCode, placeCode, playEndDate) {
      if (!goodsCode || !placeCode) return null;
      try {
        const pad = (n) => String(n).padStart(2, '0');
        const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const from = new Date();

        let to = new Date(Date.now() + 365 * 86400000);
        const end = playEndDate ? new Date(playEndDate + 'T00:00:00') : null;
        if (end && !isNaN(end.getTime()) && end.getTime() > Date.now() - 86400000) {
          to = new Date(end.getFullYear(), end.getMonth() + 1, 0);
        }
        const url = new URL('/ticket/products/api/schedules', location.origin);
        url.searchParams.set('goodsKey', `${goodsCode}:${placeCode}`);
        url.searchParams.set('playStartDate', ymd(from));
        url.searchParams.set('playEndDate', ymd(to));
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) return null;
        const j = await res.json();
        const list = (j && j.content) || [];
        return list
          .map((s) => ({ playSeq: String(s.playSeq), playDate: s.playDate, playTime: s.playTime }))
          .sort((a, b) => (a.playDate + a.playTime).localeCompare(b.playDate + b.playTime));
      } catch (e) {
        return null;
      }
    },

    pickRound(schedules, dateIndex, roundIndex) {
      if (!schedules || schedules.length === 0) return { ok: false, reason: '회차 목록을 불러오지 못했어요' };
      const dates = [...new Set(schedules.map((s) => s.playDate))];
      if (dateIndex >= dates.length) {
        return { ok: false, reason: `날짜 순번 ${dateIndex}이(가) 범위를 벗어났어요 (공연일 ${dates.length}개)` };
      }
      const rounds = schedules.filter((s) => s.playDate === dates[dateIndex]);
      if (roundIndex >= rounds.length) {
        return { ok: false, reason: `회차 순번 ${roundIndex}이(가) 범위를 벗어났어요 (${dates[dateIndex]}의 회차 ${rounds.length}개)` };
      }
      const r = rounds[roundIndex];
      return { ok: true, playSeq: r.playSeq, playDate: r.playDate, playTime: r.playTime, label: `${r.playDate} ${r.playTime}` };
    },

    rememberPick(goodsCode, dateIndex, roundIndex, pick) {
      try {
        sessionStorage.setItem('__nol_pick__', JSON.stringify({
          goodsCode, dateIndex, roundIndex, playSeq: pick.playSeq, playDate: pick.playDate, playTime: pick.playTime, label: pick.label, at: Date.now(),
        }));
      } catch (e) {   }
    },
    recallPick(goodsCode, dateIndex, roundIndex) {
      try {
        const v = JSON.parse(sessionStorage.getItem('__nol_pick__') || 'null');
        if (v && v.goodsCode === goodsCode && v.dateIndex === dateIndex && v.roundIndex === roundIndex
          && Date.now() - v.at < 6 * 3600000) {
          const parts = String(v.label || '').split(' ');
          return { ok: true, playSeq: v.playSeq, playDate: v.playDate || parts[0] || '', playTime: v.playTime || parts[1] || '', label: v.label };
        }
      } catch (e) {   }
      return null;
    },

    bridgeUrl({ goodsCode, placeCode, playSeq }) {
      const gate = new URL('/gates/partner', HOSTS.gates);
      gate.searchParams.append('bc', BIZ_CODE);
      gate.searchParams.append('gc', goodsCode);
      gate.searchParams.append('pc', placeCode);
      if (playSeq) gate.searchParams.append('ps', playSeq);
      gate.searchParams.append('cc', CHANNEL);
      const sso = new URL('/sso/v1/bridge/token', HOSTS.sso);
      sso.searchParams.append('source', 'YANOLJA');
      sso.searchParams.append('serviceDomainCode', 'NOL_TICKET');
      sso.searchParams.append('redirectUrl', gate.toString());
      return sso.toString();
    },

    asideState() {
      const aside = document.querySelector(SEL.aside);
      if (!aside) return { found: false, title: '' };
      const h = aside.querySelector('h3');
      return { found: true, title: h ? (h.textContent || '').trim() : '' };
    },

    async preflight(settings) {
      const data = this.readPageData();
      const [auth, schedules] = await Promise.all([
        this.readAuth(),
        this.readSchedules(data.goodsCode, data.placeCode, data.playEndDate),
      ]);
      const out = {
        pageType: 'product', goodsCode: data.goodsCode, placeCode: data.placeCode,
        bookingOpenTime: data.bookingOpenTime,
        auth, aside: this.asideState(),
        dates: schedules ? [...new Set(schedules.map((s) => s.playDate))].length : null,
        rounds: schedules ? schedules.length : null,
        pick: null,
      };
      if (settings && settings.useRound) {
        const di = parseInt(settings.dateIndex) || 0;
        const ri = parseInt(settings.roundIndex) || 0;
        out.pick = this.pickRound(schedules, di, ri);

        if (out.pick.ok) this.rememberPick(data.goodsCode, di, ri, out.pick);
      }
      return out;
    },

    async go(opts) {
      const isCallRequest = !!(opts && opts.call);
      if (!Life.canAct()) return { success: false, error: 'stopped' };
      const armed = await readArmed();
      if (!armed) return { success: false, error: 'not armed' };
      const settings = await loadSettings();
      if (!settings) return { success: false, error: 'extension disabled' };
      const isCall = isCallRequest && armed.mode === 'call';

      const data = this.readPageData();
      if (!data.goodsCode || !data.placeCode) {
        warn('상품·공연장 번호를 읽지 못함');
        return { success: false, error: 'no place code' };
      }

      const auth = await Promise.race([this.readAuth(), sleep(isCall ? 200 : 1500).then(() => undefined)]);
      if (auth && (!auth.isLoggedIn || !auth.isIdentityValid)) {
        const why = !auth.isLoggedIn ? '로그인이 필요해요' : '본인인증이 필요해요';
        warn(why + ' → 이동하지 않음');
        updateState('nol_login_required', `${why}. 상품 페이지에서 예매하기를 눌러 먼저 마쳐 주세요`, true);
        showBanner(`${why}. 예매하기를 직접 눌러 로그인·본인인증을 먼저 마쳐 주세요`, 'act');
        if (settings.playSound !== false) cue('tick', 3);
        return { success: false, error: why };
      }
      if (!Life.canAct()) return { success: false, error: 'stopped' };

      const plan = { goodsCode: data.goodsCode, placeCode: data.placeCode, playSeq: null, label: '', pick: null };
      if (settings.useRound) {
        const di = parseInt(settings.dateIndex) || 0;
        const ri = parseInt(settings.roundIndex) || 0;
        let pick = this.recallPick(data.goodsCode, di, ri);
        if (!pick) {
          const schedules = await this.readSchedules(data.goodsCode, data.placeCode, data.playEndDate);
          pick = this.pickRound(schedules, di, ri);
        }
        if (!pick.ok) {

          warn('회차 지정 실패 → 회차 없이 이동: ' + pick.reason);
          updateState('nol_round_skipped', `회차를 정하지 못했어요. 예매창에서 직접 골라 주세요 (${pick.reason})`, true);
        } else {
          plan.playSeq = pick.playSeq;
          plan.label = pick.label;
          plan.pick = { playDate: pick.playDate, playTime: pick.playTime, playSeq: pick.playSeq, label: pick.label };
        }
      }

      if (!Life.canAct()) return { success: false, error: 'stopped' };
      {
        const run = await readRun(armed);
        if (isCall) {

          run.calls += 1;
          run.lastCallAt = Date.now();
        }

        run.pick = plan.pick || null;
        await writeRun(run);
        if (!Life.canAct()) return { success: false, error: 'stopped' };
      }
      const url = this.bridgeUrl(plan);
      const what = isCall ? '자동 호출 · 게이트로 가요' : '게이트로 가요';
      log(what + (plan.label ? ` (회차 ${plan.label})` : ''));
      updateState('nol_going', plan.label ? `${what} (${plan.label})` : what);

      setTimeout(() => { if (Life.canAct()) window.location.href = url; }, 0);
      return { success: true, playSeq: plan.playSeq, call: isCall };
    },
  };

  const GatePage = {
    s: null,

    bookingBtn() { return document.querySelector(SEL.gateBookingBtn); },

    isBusy(btn) {
      return !!btn && (btn.getAttribute('aria-busy') === 'true' || /_loading_/.test(String(btn.className || '')));
    },

    isCertStep() {
      const h = document.querySelector(SEL.gateStepTitle);
      if (h && /인증이\s*필요/.test(h.textContent || '')) return true;
      const box = document.querySelector(SEL.gateButtons);
      return !!(box && box.querySelector('button') && !this.bookingBtn());
    },

    async init(armed, settings) {
      const run = await readRun(armed);
      if (!Life.canAct()) return;
      const callMode = armed.mode === 'call';
      this.s = {
        armed, run, callMode,
        sound: settings.playSound !== false,
        openAt: armed.openAt || 0,
        startedAt: Date.now(),
        announced: false,
        sawDisabled: false,
        lastBeepSec: null,
        warnedHidden: false,
        certSince: 0, certTold: false,
        enabledSince: 0,
        enteringTold: false,
        blocked: false,
        recalling: false,
      };
      log(`게이트 도착 (${callMode ? '자동 호출' : '직접 클릭'}${run.calls ? `, 호출 ${run.calls}번째` : ''})`);
      updateState('nol_gate', run.calls ? `게이트에 도착했어요 (자동 호출 ${run.calls}번째)` : '게이트에 도착했어요');
      showBanner('게이트에 도착했어요. 정보를 확인하는 중이에요', 'info');

      const tick = () => this.tick();
      Life.setInterval(tick, 100);

      Life.observe(document.documentElement, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'class', 'aria-busy'],
      }, tick);
    },

    tick() {
      const s = this.s;
      if (!s || s.recalling || pageType() !== 'gate') return;
      const run = s.run;

      if (document.hidden && !s.announced && !s.warnedHidden) {
        s.warnedHidden = true;
        updateState('nol_gate_hidden', '게이트 탭이 가려져 있어요. 화면에 띄워 두세요 (가려지면 사이트의 카운트다운이 멈춰요)', true);
        if (s.sound) cue('tick', 3);
      }
      if (!document.hidden) s.warnedHidden = false;

      if (!s.blocked) {
        const dlg = document.querySelector(SEL.gateDialogText);
        const text = dlg ? (dlg.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100) : '';
        if (text) {
          s.blocked = true;
          warn('사이트 안내창: ' + text);
          updateState('nol_gate_dialog', `사이트 안내: ${text}`, true);
          showBanner(`사이트 안내: ${text}`, 'act');
          if (s.sound) cue('tick', 3);
          return;
        }
      }
      if (s.blocked) return;

      const btn = this.bookingBtn();
      const canCall = s.callMode && !run.certSeen && run.calls < MAX_CALLS;

      if (!btn) {
        if (this.isCertStep()) {
          if (!s.certSince) s.certSince = Date.now();
          if (!s.certTold && Date.now() - s.certSince >= CERT_SETTLE_MS) {
            s.certTold = true;
            if (!run.certSeen) { run.certSeen = true; writeRun(run); }
            updateState('nol_gate_cert', s.callMode
              ? '게이트에서 인증(선예매·본인확인)을 먼저 마쳐 주세요. 인증이 있는 공연은 오픈되면 예매 버튼을 직접 눌러야 해요'
              : '게이트에서 인증(선예매·본인확인)을 먼저 마쳐 주세요', true);
            showBanner('인증을 먼저 마쳐 주세요. 끝나면 예매 버튼이 나타나요', 'wait');
            if (s.sound) cue('tick', 2);
          }
        } else {
          s.certSince = 0;
        }

        if (!s.announced && s.openAt && Date.now() >= s.openAt && Date.now() - s.startedAt > 1500) {
          s.announced = true;
          showBanner('오픈 시각이에요. 화면의 예매 버튼을 눌러 주세요', 'act');
          updateState('nol_gate_open', '오픈 시각이에요. 예매 버튼을 직접 눌러 주세요');
          if (s.sound) cue('go', 3);
        }
        return;
      }
      s.certSince = 0;

      if (this.isBusy(btn)) {
        if (!s.enteringTold) {
          s.enteringTold = true;
          updateState('nol_entering', '대기열로 들어가는 중이에요');
          showBanner('대기열로 들어가는 중이에요', 'info');
        }
        return;
      }

      if (btn.disabled) {
        if (!s.sawDisabled) {
          s.sawDisabled = true;
          updateState('nol_gate_waiting', canCall
            ? '게이트에서 오픈을 기다려요. 오픈되면 자동으로 호출해요'
            : '게이트에서 오픈을 기다려요. 오픈되면 예매 버튼을 직접 눌러 주세요');
        }
        const left = s.openAt ? Math.ceil((s.openAt - Date.now()) / 1000) : null;
        const when = left !== null && left > 0 ? `오픈까지 약 ${left}초 남았어요` : '곧 오픈해요';
        showBanner(canCall
          ? `${when}. 오픈되면 자동으로 호출해요 (이 탭을 화면에 띄워 두세요)`
          : `${when}. 버튼이 켜지면 직접 눌러 주세요 (확장은 이 버튼을 누르지 않아요)`, 'wait');

        if (s.sound && left !== null && left >= 1 && left <= 3 && left !== s.lastBeepSec) {
          s.lastBeepSec = left;
          cue('tick', 1);
        }
        return;
      }

      if (s.sawDisabled) {

        if (canCall) { this.recall('open'); return; }
        if (!s.announced) {
          s.announced = true;
          log('예매 버튼이 켜짐 → 알림');
          const tried = s.callMode && run.calls >= MAX_CALLS;
          showBanner(tried ? `자동 호출 ${MAX_CALLS}번으로 넘어가지 않았어요. 지금 예매 버튼을 눌러 주세요` : '지금이에요! 화면의 예매 버튼을 눌러 주세요', 'act');
          updateState('nol_gate_open', tried ? '자동 호출로 넘어가지 않았어요. 예매 버튼을 직접 눌러 주세요' : '오픈했어요! 예매 버튼을 직접 눌러 주세요');
          if (s.sound) cue('go', 3);
        }
        return;
      }

      if (!s.enabledSince) {
        s.enabledSince = Date.now();
        showBanner('오픈했어요. 사이트가 대기열로 넘기는 중이에요', 'info');
      }
      if (!s.announced && Date.now() - s.enabledSince > (s.callMode ? AUTO_ENTER_WAIT_MS : MANUAL_WAIT_MS)) {

        s.announced = true;
        showBanner('화면의 예매 버튼을 눌러 진행해 주세요', 'act');
        updateState('nol_gate_open', '예매 버튼을 직접 눌러 진행해 주세요');
        if (s.sound) cue('go', 2);
      }
    },

    async recall(reason) {
      const s = this.s;
      if (!Life.canAct()) return { success: false, skipped: 'stopped' };
      if (pageType() !== 'gate') return { success: false, skipped: 'not-gate' };
      if (s && s.recalling) return { success: true, skipped: 'in-progress' };

      let run;
      if (reason === 'open' && s) {
        run = s.run;
      } else {
        const armed = await readArmed();
        if (!armed || armed.mode !== 'call') return { success: false, skipped: 'not-call-mode' };
        run = await readRun(armed);

        if (run.calls > 0) return { success: true, skipped: 'already-called', calls: run.calls };
        if (s && s.recalling) return { success: true, skipped: 'in-progress' };
      }
      if (run.certSeen || (s && s.certSince) || this.isCertStep()) return { success: false, skipped: 'cert' };
      if (s && s.blocked) return { success: false, skipped: 'dialog' };
      if (run.calls >= MAX_CALLS) return { success: false, skipped: 'limit', calls: run.calls };
      if (run.lastCallAt && Date.now() - run.lastCallAt < CALL_GAP_MS) return { success: true, skipped: 'too-soon', calls: run.calls };
      if (this.isBusy(this.bookingBtn())) return { success: true, skipped: 'entering' };

      if (s) s.recalling = true;
      run.calls += 1;
      run.lastCallAt = Date.now();
      const saved = await writeRun(run);
      if (!saved || !Life.canAct()) {
        if (s) s.recalling = false;
        return { success: false, skipped: 'stopped' };
      }
      log(`자동 호출 ${run.calls}/${MAX_CALLS} (${reason === 'open' ? '버튼이 켜짐' : '보조 발동'})`);
      updateState('nol_calling', `자동 호출 ${run.calls}번째 · 게이트를 다시 불러와요`);
      showBanner('자동 호출 · 게이트를 다시 불러와요', 'info');
      if (s && s.sound) cue('go', 1);
      setTimeout(() => { if (Life.canAct()) window.location.reload(); }, 0);
      return { success: true, calls: run.calls };
    },
  };

  const WaitingPage = {
    init(armed, settings) {
      log('대기열');
      updateState('nol_waiting', '대기열이에요. 차례가 되면 자동으로 넘어가요');
      showBanner('대기열이에요. 새로고침하지 말고 기다려 주세요 (차례가 되면 자동으로 넘어가요)', 'info');
      if (settings.playSound !== false) cue('tick', 2);

      let last = '';
      keepArmed();
      Life.setInterval(() => {
        if (pageType() !== 'waiting') return;
        keepArmed();
        const n = document.querySelector(SEL.waitMyRank);
        const rank = n ? (n.textContent || '').trim() : '';
        if (!rank || rank === last) return;
        last = rank;
        updateState('nol_waiting', `대기열 ${rank}번째예요. 차례가 되면 자동으로 넘어가요`, false, true);
      }, 2000);
    },
  };

  function isShown(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  const textOf = (el) => ((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
  async function waitUntil(fn, timeout, every) {
    const end = Date.now() + timeout;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() >= end || !Life.canAct()) return null;
      await sleep(every || 100);
    }
  }

  function hhmm(t) {
    const d = String(t || '').replace(/\D/g, '');
    return d.length >= 4 ? d.slice(0, 2) + ':' + d.slice(2, 4) : String(t || '');
  }

  function bookingStep() {
    const p = location.pathname;
    const q = location.search;
    if (/^\/onestop\/schedule/.test(p)) return 'schedule';
    if (/^\/onestop\/seat/.test(p)) {
      if (/[?&]step=price/.test(q)) return 'price';
      if (/[?&]step=auto/.test(q)) return 'auto';
      return 'seat';
    }
    if (/^\/onestop\/(preorder|payment|complete)/.test(p)) return 'payment';
    return 'entry';
  }

  const SchedulePick = {

    async run(pick) {
      const want = String(pick.playDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!want) return { error: '고른 날짜를 알 수 없어요' };
      const wantMonth = Number(want[1]) * 12 + Number(want[2]) - 1;
      const wantDay = Number(want[3]);
      const wantTime = hhmm(pick.playTime);

      const monthNow = () => {
        const el = [...document.querySelectorAll(SEL.osMonth)].find(isShown);
        const m = el && textOf(el).match(/(\d{4})\D+(\d{1,2})/);
        return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
      };
      if (monthNow() === null) return 'wait';
      for (let i = 0; monthNow() !== wantMonth; i++) {
        if (i >= 14) return { error: `달력에서 ${want[1]}년 ${Number(want[2])}월을 찾지 못했어요` };
        const cur = monthNow();
        const btn = document.querySelector(cur < wantMonth ? SEL.osMonthNext : SEL.osMonthPrev);
        if (!btn || btn.disabled) return { error: `달력에서 ${want[1]}년 ${Number(want[2])}월로 갈 수 없어요` };
        btn.click();
        await waitUntil(() => monthNow() !== cur, 1500, 80);
        if (!Life.canAct()) return 'stopped';
      }

      const numberOf = (b) => Number(textOf(b.querySelector(SEL.osDayNum) || b).replace(/\D/g, ''));

      const hittable = (b) => {
        const r = b.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && (hit === b || b.contains(hit));
      };
      const dayButton = () => {
        const all = [...document.querySelectorAll(SEL.osDayBtn)].filter(isShown);
        const active = all.filter((b) => b.closest('.swiper-slide-active'));
        let pool = active.length ? active : all.filter(hittable);
        if (pool.length === 0) pool = all;
        const same = pool.filter((b) => numberOf(b) === wantDay);
        return same.length === 1 ? same[0] : (same.find((b) => !b.disabled) || same[0] || null);
      };
      const day = await waitUntil(dayButton, 3000, 100);
      if (!Life.canAct()) return 'stopped';
      if (!day) return { error: `달력에서 ${Number(want[2])}월 ${wantDay}일을 찾지 못했어요` };
      if (day.disabled) return { error: `${Number(want[2])}월 ${wantDay}일은 예매할 수 없는 날이에요` };
      if (day.getAttribute('aria-pressed') !== 'true') {
        day.click();
        await waitUntil(() => { const d = dayButton(); return d && d.getAttribute('aria-pressed') === 'true'; }, 2500, 80);
        if (!Life.canAct()) return 'stopped';
      }

      const rounds = () => [...document.querySelectorAll(SEL.osRoundBtn)].filter(isShown);
      await waitUntil(() => rounds().length > 0, 3000, 100);
      if (!Life.canAct()) return 'stopped';
      const findRound = () => rounds().find((b) => hhmm(textOf(b.querySelector(SEL.osRoundClock) || b)) === wantTime);
      const chosen = () => { const r = findRound(); return !!r && r.getAttribute('aria-selected') === 'true'; };
      const round = findRound();
      if (!round) return { error: `${pick.label} 회차를 찾지 못했어요 (회차 ${rounds().length}개)` };
      if (!chosen()) {
        round.click();
        await waitUntil(chosen, 2500, 80);
        if (!Life.canAct()) return 'stopped';
        if (!chosen()) return { error: `${pick.label} 회차가 선택되지 않았어요` };
      }

      const findNext = () => [...document.querySelectorAll(SEL.osNextBtn)].find((b) => isShown(b) && /다음/.test(textOf(b)));
      const ready = (b) => b && !/isUIDisabled/.test(String(b.className || ''));
      await waitUntil(() => ready(findNext()), 1500, 80);
      if (!Life.canAct()) return 'stopped';
      const next = findNext();
      if (!next) return { error: '‘다음’ 버튼을 찾지 못했어요' };
      if (!ready(next)) return { error: '‘다음’ 버튼이 아직 눌리지 않아요' };
      return { next };
    },
  };

  const SeatRules = {

    SIDE_CUT: { low: 0.75, mid: 0.6, high: 0.45 },

    list(text) {
      return String(text || '').split(',').map((x) => x.trim()).filter(Boolean);
    },

    rowVal(text) {
      const t = String(text || '').trim();
      if (/^\d+$/.test(t)) return parseInt(t, 10);
      if (/^[A-Za-z]$/.test(t)) return t.toUpperCase().charCodeAt(0) - 64;
      return null;
    },

    range(text) {
      const t = String(text || '').replace(/열/g, '').trim();
      if (!t) return null;
      const parts = t.split(/\s*[-~]\s*/);
      const a = this.rowVal(parts[0]);
      const b = this.rowVal(parts.length > 1 ? parts[1] : parts[0]);
      if (a === null || b === null) return null;
      return { lo: Math.min(a, b), hi: Math.max(a, b) };
    },

    from(settings) {
      const s = settings || {};

      const names = this.list(s.seatGrades);
      const gradeMode = ['any', 'names', 'high', 'low'].includes(s.seatGradeMode) ? s.seatGradeMode
        : (['high', 'low'].includes(s.seatGradeOrder) ? s.seatGradeOrder : (names.length ? 'names' : 'any'));
      const frontRows = parseInt(s.seatFrontRows, 10);
      const rules = {
        count: Math.max(1, Math.min(4, parseInt(s.seatCount, 10) || 1)),
        adjacentOnly: s.seatAdjacent !== false,
        gradeMode,
        grades: gradeMode === 'any' ? [] : names,
        zones: this.list(s.seatZones),
        exclude: this.list(s.seatExcludeZones),
        position: ['front', 'center', 'back', 'balanced'].includes(s.seatPosition) ? s.seatPosition : 'view',
        rows: this.range(s.seatRows),
        rowsText: String(s.seatRows || '').trim(),
        targets: this.list(s.seatTargets),

        gradeOrder: gradeMode === 'high' || gradeMode === 'low' ? gradeMode : 'listed',

        zoneOrder: s.seatZoneOrder === 'front' ? 'front' : 'site',

        zonesOnly: s.seatZonesOnly !== false,

        frontRows: [1, 2, 3, 5].includes(frontRows) ? frontRows : 0,

        side: s.seatSideZones === 'off' ? 0 : (this.SIDE_CUT[s.seatSideZones] || this.SIDE_CUT.mid),
        autoZoom: s.seatAutoZoom !== false,
        keepTrying: s.seatKeepTrying !== false,
        autoComplete: s.seatAutoComplete !== false,

        edgeTrim: Math.max(0, Math.min(40, parseFloat(s.seatEdgeTrim) || 0)),

        gradeLimit: (() => { const n = parseInt(s.seatGradeLimit, 10); return n === 0 ? 1 : (n > 0 ? Math.min(n, 99) : 99); })(),
      };

      rules.named = rules.grades.length > 0 || rules.zones.length > 0 || rules.exclude.length > 0
        || rules.rowsText !== '' || rules.targets.length > 0 || rules.frontRows > 0;
      return rules;
    },

    has(text, key) {
      const n = String(text || '').replace(/\s+/g, '').toLowerCase();
      const k = String(key || '').replace(/\s+/g, '').toLowerCase();
      if (!n || !k) return false;
      const kind = (ch) => (/[0-9]/.test(ch) ? 'd' : (/[a-z]/.test(ch) ? 'a' : ''));
      const head = kind(k[0]);
      const tail = kind(k[k.length - 1]);
      for (let i = n.indexOf(k); i >= 0; i = n.indexOf(k, i + 1)) {
        if (head && kind(n[i - 1] || '') === head) continue;
        if (tail && kind(n[i + k.length] || '') === tail) continue;
        return true;
      }
      return false;
    },

    blockName(block) {
      const t = String(block || '');
      const at = t.indexOf(':');
      return at >= 0 ? t.slice(at + 1) : t;
    },

    inZone(info, key) {
      if (!info) return false;
      if (this.has(info.floor + ' ' + info.row, key)) return true;
      const name = this.blockName(info.block);
      if (!name) return false;
      if (this.has(name, key)) return true;

      const bare = String(key).replace(/\s+/g, '').replace(/(구역|블록|블럭|존|zone)$/i, '').toLowerCase();
      return !!bare && bare === name.replace(/\s+/g, '').toLowerCase();
    },

    nameOf(info) {
      if (!info) return '';
      return [info.floor, info.row, info.no ? info.no + '번' : ''].filter(Boolean).join(' ');
    },

    rowOf(info) {
      if (!info) return null;
      const m = String(info.row || '').match(/([0-9A-Za-z]+)\s*열/);
      const v = m ? this.rowVal(m[1]) : null;
      if (v !== null) return v;
      return typeof info.ri === 'number' ? info.ri : null;
    },

    rowNum(info) {
      if (!info) return null;
      const m = String(info.row || '').match(/([0-9]+|[A-Za-z])\s*열/);
      return m ? this.rowVal(m[1]) : null;
    },

    zoneLabel(info) {
      if (!info) return '';
      const row = String(info.row || '').trim();
      const m = row.match(/^(.*?)\s*(?:[0-9]+|[A-Za-z]{1,2}|[가-힣])\s*열\s*$/);
      const head = (m ? m[1] : '').trim();
      return [String(info.floor || '').trim(), head].filter(Boolean).join(' ');
    },

    floorNo(info) {
      if (!info) return null;
      const m = (String(info.floor || '') + ' ' + String(info.row || '')).match(/(\d+)\s*층/);
      return m ? parseInt(m[1], 10) : null;
    },

    frontCalc(list) {
      const zones = new Map();
      for (const p of (list || [])) {
        if (!p || !p.zone) continue;
        let z = zones.get(p.zone);
        if (!z) {
          z = { key: p.zone, at: zones.size, floors: new Set(), n: 0, sx: 0, sy: 0, m: 0, sr: 0, srr: 0, srx: 0, sry: 0, mx: 0, my: 0, t: null };
          zones.set(p.zone, z);
        }
        z.floors.add(typeof p.floor === 'number' ? p.floor : 'x');
        if (typeof p.x !== 'number' || typeof p.y !== 'number' || !isFinite(p.x) || !isFinite(p.y)) continue;
        z.n++; z.sx += p.x; z.sy += p.y;
        if (typeof p.row === 'number' && isFinite(p.row)) {
          z.m++; z.sr += p.row; z.srr += p.row * p.row; z.srx += p.row * p.x; z.sry += p.row * p.y; z.mx += p.x; z.my += p.y;
        }
      }
      const all = [...zones.values()];
      const floorOf = (z) => (z.floors.size === 1 && !z.floors.has('x') ? [...z.floors][0] : null);
      const floorOk = all.every((z) => floorOf(z) !== null) && new Set(all.map(floorOf)).size > 1;

      const dirs = [];
      for (const z of all) {
        if (z.m < 4) continue;
        const cr = z.sr / z.m;
        const varR = z.srr / z.m - cr * cr;
        if (varR < 0.2) continue;
        const dx = (z.srx / z.m - cr * (z.mx / z.m)) / varR;
        const dy = (z.sry / z.m - cr * (z.my / z.m)) / varR;
        const len = Math.hypot(dx, dy);
        if (!(len > 1e-6)) continue;
        z.t = { x: -dx / len, y: -dy / len };
        dirs.push(z);
      }
      let score = null;
      let stage = '';
      let model = null;
      if (dirs.length) {
        let rx = 0;
        let ry = 0;
        let w = 0;
        dirs.forEach((z) => { rx += z.t.x * z.m; ry += z.t.y * z.m; w += z.m; });
        const sum = Math.hypot(rx, ry);
        if (sum / w >= 0.9) {
          const ux = rx / sum;
          const uy = ry / sum;
          score = (z) => -((z.sx / z.n) * ux + (z.sy / z.n) * uy);
          stage = 'stage-side';
          model = { kind: 'side', ux, uy };
        } else if (dirs.length >= 2) {

          let a11 = 0;
          let a12 = 0;
          let a22 = 0;
          let b1 = 0;
          let b2 = 0;
          dirs.forEach((z) => {
            const cx = z.mx / z.m;
            const cy = z.my / z.m;
            const p11 = 1 - z.t.x * z.t.x;
            const p12 = -z.t.x * z.t.y;
            const p22 = 1 - z.t.y * z.t.y;
            a11 += z.m * p11; a12 += z.m * p12; a22 += z.m * p22;
            b1 += z.m * (p11 * cx + p12 * cy); b2 += z.m * (p12 * cx + p22 * cy);
          });
          const det = a11 * a22 - a12 * a12;
          if (det > 1e-4 * w * w) {
            const px = (b1 * a22 - b2 * a12) / det;
            const py = (a11 * b2 - a12 * b1) / det;
            let ahead = 0;
            dirs.forEach((z) => { if ((px - z.mx / z.m) * z.t.x + (py - z.my / z.m) * z.t.y > 0) ahead += z.m; });
            if (ahead / w >= 0.6) {
              score = (z) => Math.hypot(z.sx / z.n - px, z.sy / z.n - py);
              stage = 'stage-point';
              model = { kind: 'point', px, py };
            }
          }
        }
      }
      return { all, floorOf, floorOk, dirs, score, stage, model };
    },

    frontOrder(list, calc) {
      const c = calc || this.frontCalc(list);
      const out = { rank: new Map(), basis: 'none' };
      if (c.all.length < 2) return out;
      if (!c.score && !c.floorOk) return out;

      const keyOf = (z) => [c.floorOk ? c.floorOf(z) : 0, c.score ? (z.n ? c.score(z) : Infinity) : 0];
      const sorted = c.all.map((z) => ({ z, k: keyOf(z) })).sort((p, q) => (p.k[0] - q.k[0]) || ((p.k[1] - q.k[1]) || 0) || (p.z.at - q.z.at));
      let rank = -1;
      let prev = null;
      sorted.forEach((it) => {
        const same = prev && prev[0] === it.k[0] && (prev[1] === it.k[1] || Math.abs(prev[1] - it.k[1]) < 1e-9);
        if (!same) rank++;
        prev = it.k;
        out.rank.set(it.z.key, rank);
      });
      out.basis = [c.floorOk ? 'floor' : '', c.stage].filter(Boolean).join('+');
      return out;
    },

    frontModel(list, calc) {
      const c = calc || this.frontCalc(list);
      const dirs = new Map();
      c.dirs.forEach((z) => dirs.set(z.key, z.t));
      return { model: c.model, basis: c.stage || 'none', dirs };
    },
  };

  const Net = {
    po: null,
    starts: [],
    strongSeen: false,
    STRONG: /\/onestop\/(gql|api)(\/|\?|$)/,
    NOISE: /\/onestop\/log(\/|\?|$)|analytics|collect|beacon|sentry|amplitude|kinesis|google|facebook|doubleclick/i,

    STATUS: /\/onestop\/api\/(externalSeatStatus|seatStatus)(\?|$)/,
    statusSeen: false,
    statusKeys: false,
    statusAt: new Map(),
    statusLog: [],
    lastStatus: null,
    lastStatusEnd: 0,

    META: /\/onestop\/api\/(externalSeatMeta|seatMeta)(\?|$)/,
    metaAt: new Map(),
    lastMetaEnd: 0,
    start() {
      if (this.po || typeof PerformanceObserver !== 'function') return;
      try {
        const po = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest') continue;
            const name = String(e.name || '');
            const strong = this.STRONG.test(name);
            if (!strong && this.NOISE.test(name)) continue;
            if (strong) this.strongSeen = true;

            const isStatus = strong && this.STATUS.test(name);
            const isMeta = strong && !isStatus && this.META.test(name);
            this.starts.push([e.startTime, strong && !isStatus && !isMeta]);
            if (!isStatus && !isMeta) continue;
            const end = e.responseEnd > 0 ? e.responseEnd : e.startTime + (e.duration || 0);
            if (isStatus) this.noteStatus(name, e.startTime, end);
            else this.noteMeta(name, end);
          }
          if (this.starts.length > 200) this.starts.splice(0, this.starts.length - 100);
        });
        po.observe({ type: 'resource', buffered: false });
        this.po = po;
        Life.observers.add({ disconnect: () => { try { po.disconnect(); } catch (e) {   } this.po = null; this.starts = []; } });
      } catch (e) {
        this.po = null;
      }
    },
    blockKeys(name) {
      try { return new URL(name, location.href).searchParams.getAll('blockKeys').filter(Boolean); } catch (err) { return []; }
    },
    noteMeta(name, e) {
      this.blockKeys(name).forEach((k) => this.metaAt.set(k, e));
      if (e > this.lastMetaEnd) this.lastMetaEnd = e;
    },
    noteStatus(name, s, e) {
      const keys = this.blockKeys(name);
      this.statusSeen = true;
      if (keys.length) this.statusKeys = true;
      const it = { s, e, keys };
      keys.forEach((k) => { const cur = this.statusAt.get(k); if (!cur || cur.s <= s) this.statusAt.set(k, it); });
      this.statusLog.push(it);
      if (this.statusLog.length > 80) this.statusLog.splice(0, this.statusLog.length - 40);
      if (!this.lastStatus || this.lastStatus.s <= s) this.lastStatus = it;
      if (e > this.lastStatusEnd) this.lastStatusEnd = e;
    },

    statusOf(key) {
      return this.statusKeys ? (this.statusAt.get(key) || null) : this.lastStatus;
    },

    keysSince(t0) {
      const out = new Set();
      for (let i = this.statusLog.length - 1; i >= 0; i--) {
        const it = this.statusLog[i];
        if (it.s >= t0 - 1) it.keys.forEach((k) => out.add(k));
      }
      return out;
    },

    doneSince(t0) {
      for (let i = this.starts.length - 1; i >= 0; i--) {
        const it = this.starts[i];
        if (it[0] >= t0 - 1 && (it[1] || !this.strongSeen)) return true;
      }
      return false;
    },
  };

  async function until(fn, capMs, every) {
    const end = performance.now() + capMs;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (performance.now() >= end || !Life.canAct()) return null;
      await sleep(every || 15);
    }
  }
  const alertEl = () => [...document.querySelectorAll(SEL.osAlert)].find(isShown) || null;
  const firstMatch = (keys, test) => { for (let i = 0; i < keys.length; i++) if (test(keys[i])) return i; return keys.length; };

  const SeatInfo = {
    LIMIT: 40000,
    byId: new Map(),
    missing: new Map(),
    gradePrice: new Map(),
    gradeNamePrice: new Map(),
    gradeRows: [],
    gradeCache: null,
    failedAt: 0,
    fails: 0,
    reason: '',
    readMs: 0,
    version: 0,
    tables: null,

    async get(seats) {
      const now = Date.now();
      const unknown = [];
      for (const x of seats) {
        if (this.byId.has(x.id)) continue;
        const t = this.missing.get(x.id);
        if (t && now - t < 3000) continue;
        unknown.push(x.id);
      }
      let reason = '';
      if (unknown.length) {

        const gap = this.fails ? [250, 1000, 3000][Math.min(this.fails, 3) - 1] : 0;
        if (this.fails && now - this.failedAt < gap) {
          reason = 'retry-later';
        } else {
          const t0 = performance.now();
          const args = { limit: this.LIMIT, pack: true };

          if (this.byId.size && unknown.length < seats.length && unknown.length <= 4000) args.only = unknown.map((id) => id.slice(11));
          let res = null;
          try {
            const r = await chrome.runtime.sendMessage({ action: 'exec-main-world', funcName: 'nolSeatInfo', args: [args] });
            res = r && r.success ? r.result : null;
          } catch (e) {
            res = null;
          }
          if (!res || typeof res !== 'object' || !res.pack || !Array.isArray(res.pack.rows)) {
            this.failedAt = Date.now();
            this.fails++;
            reason = 'no-response';
          } else {
            this.merge(res, seats);
            this.readMs = Math.round(performance.now() - t0);
            if (res.ok) {
              this.fails = 0;
              this.reason = '';
              const t = Date.now();
              for (const id of unknown) if (!this.byId.has(id)) this.missing.set(id, t);
            } else {
              this.failedAt = Date.now();
              this.fails++;
              this.reason = String(res.reason || '');
              reason = this.reason;
            }
          }
        }
      }
      return this.view(seats, reason);
    },

    merge(res, seats) {
      const p = res.pack;
      const pos = new Map();
      for (const x of seats) pos.set(x.id, x);
      for (const r of p.rows) {
        if (!Array.isArray(r)) continue;
        const id = 'seat_block_' + r[0];
        const g = p.grades[r[2]] || ['', ''];
        const info = {
          id, block: String(p.blocks[r[1]] || ''), grade: String(g[0] || ''), gcode: String(g[1] || ''), floor: String(p.floors[r[3]] || ''),
          row: String(r[4] || ''), no: String(r[5] || ''), ri: typeof r[6] === 'number' ? r[6] : null, ci: typeof r[7] === 'number' ? r[7] : null,
          gid: r[8] || null, price: typeof r[9] === 'number' ? r[9] : null,
        };
        info.zone = SeatRules.zoneLabel(info);
        const at = pos.get(id);
        info.x = at ? at.cx : null;
        info.y = at ? at.cy : null;
        this.byId.set(id, info);
        this.missing.delete(id);
      }
      if (Array.isArray(res.grades) && res.grades.length) this.gradeRows = res.grades;
      (Array.isArray(res.grades) ? res.grades : []).forEach((g) => {
        if (!g || typeof g.price !== 'number') return;
        if (g.code) this.gradePrice.set(String(g.code), g.price);
        if (g.name) this.gradeNamePrice.set(String(g.name), g.price);
      });
      this.version++;
    },

    view(seats, reason) {
      let read = 0;
      let named = 0;
      let grid = 0;
      let sample = '';
      const blocks = [];
      const zones = [];
      const blockSet = new Set();
      const seenZ = new Set();
      for (const x of seats) {
        const i = this.byId.get(x.id);
        if (!i) continue;
        read++;
        if (i.floor || i.row || i.no) { named++; if (!sample) sample = SeatRules.nameOf(i); }
        if (i.ri !== null && i.ci !== null) grid++;
        if (i.block && !blockSet.has(i.block)) { blockSet.add(i.block); if (blocks.length < 12) blocks.push(i.block); }
        if (i.zone && !seenZ.has(i.zone)) { seenZ.add(i.zone); if (zones.length < 12) zones.push(i.zone); }
      }
      return {
        ok: read > 0, total: seats.length, read, named, grid, byId: this.byId, blocks, zones, zoneCount: seenZ.size, blockSet, sample,
        reason: reason || (read > 0 ? '' : (this.reason || 'no-seat-props')), ms: this.readMs,
      };
    },

    priceOf(info) {
      if (!info) return null;
      if (typeof info.price === 'number') return info.price;
      const byCode = this.gradePrice.get(info.gcode);
      if (typeof byCode === 'number') return byCode;
      const byName = this.gradeNamePrice.get(info.grade);
      return typeof byName === 'number' ? byName : null;
    },

    rowBucket(i) {
      if (!i) return null;
      const zone = i.zone || i.block || '';
      const n = SeatRules.rowNum(i);
      if (n !== null) return { key: zone, row: n };
      return typeof i.ri === 'number' ? { key: zone + '\u0001' + i.block, row: i.ri } : null;
    },

    table() {
      if (this.tables && this.tables.version === this.version) return this.tables;
      const blocks = new Map();
      const zones = new Map();
      const rows = new Map();
      const pts = [];
      this.byId.forEach((i) => {
        const zone = i.zone || i.block;
        pts.push({ zone, floor: SeatRules.floorNo(i), x: i.x, y: i.y, row: SeatRules.rowNum(i) });
        const placed = typeof i.x === 'number' && typeof i.y === 'number' && isFinite(i.x) && isFinite(i.y);
        if (zone) {
          let z = zones.get(zone);
          if (!z) { z = { key: zone, rep: i, n: 0, sx: 0, sy: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, grades: new Map() }; zones.set(zone, z); }
          if (placed) {
            z.n++; z.sx += i.x; z.sy += i.y;
            if (i.x < z.x0) z.x0 = i.x;
            if (i.x > z.x1) z.x1 = i.x;
            if (i.y < z.y0) z.y0 = i.y;
            if (i.y > z.y1) z.y1 = i.y;
          }
          const gk = i.gcode || i.grade;
          if (gk && !z.grades.has(gk)) z.grades.set(gk, i.grade);
        }
        const bucket = this.rowBucket(i);
        if (bucket) {
          let r = rows.get(bucket.key);
          if (!r) { r = { vals: new Set(), min: Infinity, front: [], list: [] }; rows.set(bucket.key, r); }
          r.vals.add(bucket.row);
          if (placed) {
            if (bucket.row < r.min) { r.min = bucket.row; r.front = []; }
            if (bucket.row === r.min && r.front.length < 40) r.front.push([i.x, i.y]);
          }
        }
        if (!i.block) return;
        let b = blocks.get(i.block);
        if (!b) { b = { reps: new Map(), lo: null, hi: null }; blocks.set(i.block, b); }
        const key = i.floor + '\u0001' + i.zone + '\u0001' + i.grade;
        if (!b.reps.has(key)) b.reps.set(key, i);
        const price = this.priceOf(i);
        if (price !== null) { b.lo = b.lo === null ? price : Math.min(b.lo, price); b.hi = b.hi === null ? price : Math.max(b.hi, price); }
      });
      zones.forEach((z) => { z.cx = z.n ? z.sx / z.n : null; z.cy = z.n ? z.sy / z.n : null; });
      rows.forEach((r) => { r.list = [...r.vals].sort((p, q) => p - q); });
      const calc = SeatRules.frontCalc(pts);
      const fm = SeatRules.frontModel(pts, calc);
      this.tables = { version: this.version, blocks, zones, rows, front: SeatRules.frontOrder(pts, calc), model: fm.model, modelBasis: fm.basis, dirs: fm.dirs };
      return this.tables;
    },

    gradeList() {
      if (this.gradeCache && this.gradeCache.version === this.version) return this.gradeCache.list;
      const list = [];
      const seen = new Set();
      const add = (key, name, price) => {
        if (!key || seen.has(key)) return;
        seen.add(key);
        list.push({ key, name, price: typeof price === 'number' ? price : null, at: list.length });
      };
      this.gradeRows.forEach((g) => { if (g) add(String(g.code || g.name || ''), String(g.name || ''), g.price); });
      if (!list.length) this.byId.forEach((i) => add(i.gcode || i.grade, i.grade, this.priceOf(i)));
      this.gradeCache = { version: this.version, list };
      return list;
    },

    gradeCap(rules) {
      if (!(rules.gradeLimit < 99)) return null;
      let pool = this.gradeList().map((g) => Object.assign({ rank: firstMatch(rules.grades, (k) => SeatRules.has(g.name, k)) }, g));
      if (rules.grades.length) pool = pool.filter((g) => g.rank < rules.grades.length);
      const byPrice = rules.gradeOrder !== 'listed' && pool.some((g) => g.price !== null);
      if (!pool.length || (!rules.grades.length && !byPrice)) return null;
      pool.sort((p, q) => {
        if (byPrice && p.price !== q.price) {
          if (p.price === null || q.price === null) return Number(p.price === null) - Number(q.price === null);
          return rules.gradeOrder === 'high' ? q.price - p.price : p.price - q.price;
        }
        return (p.rank - q.rank) || (p.at - q.at);
      });
      const top = pool.slice(0, rules.gradeLimit);
      return { keys: new Set(top.map((g) => g.key)), names: top.map((g) => g.name) };
    },

    describe(info, shown) {
      const blocks = info.blocks.length ? ' · 블록 ' + info.blocks.slice(0, 3).join(', ') : '';
      if (!info.ok) return `좌석 ${shown}개 · 이름을 읽지 못했어요 (${info.reason || '알 수 없음'})`;
      const tail = ` · 읽음 ${info.read}/${shown}` + (info.zones.length ? ' · 구역 ' + info.zones.slice(0, 4).join(', ') : '') + ` · ${info.ms}ms`;
      if (!info.named) return `좌석 ${shown}개 · 이름 없음${blocks}${tail}`;
      return `좌석 ${shown}개 · 이름 읽음 (예: ${info.sample})${blocks}${tail}`;
    },
  };

  const SeatPanel = {
    box() {
      return [...document.querySelectorAll(SEL.osSelectedPanel)].find(isShown) || null;
    },

    count() {
      const box = this.box();
      if (!box) return null;
      const items = box.querySelectorAll(SEL.osSelectedItems).length;
      if (items) return items;
      const n = box.querySelector(SEL.osSelectedCount);
      const v = n ? parseInt(textOf(n), 10) : NaN;
      return isFinite(v) ? v : 0;
    },
    button() {
      const box = this.box();
      if (!box) return null;
      const list = [...box.querySelectorAll(SEL.osCompleteBtn)].filter((b) => isShown(b) && textOf(b) === COMPLETE_LABEL);
      return list.length === 1 ? list[0] : null;
    },

    busyToasts() {
      return [...document.querySelectorAll(SEL.osToast)].filter((t) => isShown(t) && textOf(t).includes(BUSY_TEXT));
    },
  };

  const SeatPick = {

    find(id) {
      const el = document.getElementById(id);
      if (el && String(el.tagName).toLowerCase() === 'circle') return el;
      try { return document.querySelector('circle.js-seat#' + CSS.escape(id)); } catch (e) { return null; }
    },

    read() {
      const out = [];
      const nodes = document.querySelectorAll(SEL.osSeat);
      for (let k = 0; k < nodes.length; k++) {
        const c = nodes[k];
        const cls = c.getAttribute('class') || '';
        if (!c.id || cls.indexOf(SEL.osSeatClass) < 0) continue;
        const cx = parseFloat(c.getAttribute('cx'));
        const cy = parseFloat(c.getAttribute('cy'));
        if (!isFinite(cx) || !isFinite(cy)) continue;

        const gid = c.parentNode && c.parentNode.id ? String(c.parentNode.id) : '';
        out.push({
          el: c, id: c.id, cx, cy, info: null, block: gid.indexOf('seat_block_') === 0 ? gid.slice(11) : '',
          disabled: cls.indexOf(SEL.osSeatDisabled) >= 0, selected: cls.indexOf(SEL.osSeatSelected) >= 0,
        });
      }
      return out;
    },

    count(seats) {
      const blocks = new Map();
      for (const x of seats) {
        let b = blocks.get(x.block);
        if (!b) { b = { n: 0, free: 0 }; blocks.set(x.block, b); }
        b.n++;
        if (!x.disabled || x.selected) b.free++;
      }
      return { n: seats.length, blocks };
    },

    geom(seats) {
      for (const x of seats) {
        if (x.angle !== undefined) continue;
        x.angle = 0;
        x.along = 0;
        const hit = x.el.previousElementSibling;
        if (hit && String(hit.tagName).toLowerCase() === 'rect') {
          const t = String(hit.getAttribute('transform') || '').match(/rotate\(\s*(-?[\d.]+)/);
          if (t) x.angle = parseFloat(t[1]) || 0;
          x.along = parseFloat(hit.getAttribute('width')) || 0;
        }
        x.grade = String(x.el.getAttribute('fill') || '').toLowerCase();
      }
    },

    pitch(seats) {
      const widths = seats.map((x) => x.along).filter((v) => v > 0).sort((p, q) => p - q);
      if (widths.length >= 3) return widths[Math.floor(widths.length / 2)];
      const near = [];
      for (let i = 0; i < seats.length && i < 400; i++) {
        let best = Infinity;
        for (let j = 0; j < seats.length; j++) {
          if (i === j) continue;
          const d = Math.hypot(seats[i].cx - seats[j].cx, seats[i].cy - seats[j].cy);
          if (d > 1e-6 && d < best) best = d;
        }
        if (isFinite(best)) near.push(best);
      }
      near.sort((p, q) => p - q);
      return near.length >= 3 ? near[Math.floor(near.length / 2)] : 0;
    },

    adjacent(a, b, pitch) {
      if (a.grade !== b.grade) return false;
      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6 || dist > pitch * 1.45) return false;
      let turn = Math.abs(a.angle - b.angle) % 180;
      if (turn > 90) turn = 180 - turn;
      if (turn > 25) return false;
      const rad = a.angle * Math.PI / 180;
      const along = Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad));
      const across = Math.abs(-dx * Math.sin(rad) + dy * Math.cos(rad));
      return across <= pitch * 0.35 && along >= pitch * 0.5;
    },

    groups(free, n, pitch) {
      const k = free.length;
      const nb = free.map(() => []);

      const cell = pitch * 1.5;
      const grid = new Map();
      free.forEach((x, i) => {
        const key = Math.floor(x.cx / cell) + ':' + Math.floor(x.cy / cell);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(i);
      });
      free.forEach((x, i) => {
        const gx = Math.floor(x.cx / cell);
        const gy = Math.floor(x.cy / cell);
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            for (const j of (grid.get((gx + ox) + ':' + (gy + oy)) || [])) {
              if (j > i && this.adjacent(x, free[j], pitch)) { nb[i].push(j); nb[j].push(i); }
            }
          }
        }
      });
      const seen = new Array(k).fill(false);
      const out = [];
      for (let i = 0; i < k; i++) {
        if (seen[i]) continue;
        const comp = [];
        const stack = [i];
        seen[i] = true;
        while (stack.length) {
          const cur = stack.pop();
          comp.push(cur);
          for (const j of nb[cur]) if (!seen[j]) { seen[j] = true; stack.push(j); }
        }
        if (comp.length < n) continue;

        const rad = free[comp[0]].angle * Math.PI / 180;
        const pos = (ix) => free[ix].cx * Math.cos(rad) + free[ix].cy * Math.sin(rad);
        const order = comp.slice().sort((p, q) => pos(p) - pos(q));
        const chains = [];
        let chain = [order[0]];
        for (let c = 1; c < order.length; c++) {
          if (this.adjacent(free[order[c - 1]], free[order[c]], pitch)) chain.push(order[c]);
          else { chains.push(chain); chain = [order[c]]; }
        }
        chains.push(chain);
        for (const ch of chains) {
          for (let st = 0; st + n <= ch.length; st++) {
            const left = st;
            const right = ch.length - (st + n);
            const win = ch.slice(st, st + n).map((ix) => free[ix]);

            if (right === 0 && left !== 0) win.reverse();
            out.push({ seats: win, lonely: left === 1 || right === 1 });
          }
        }
      }
      return out;
    },

    gridGroups(free, allowed, n) {
      const rows = new Map();
      free.forEach((x) => {
        const i = x.info;
        if (!i || i.ri === null || i.ci === null) return;
        const key = i.block + '|' + i.ri;
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push(x);
      });
      const out = [];
      rows.forEach((list) => {
        list.sort((p, q) => p.info.ci - q.info.ci);
        let run = [];
        const flush = () => {
          for (let st = 0; st + n <= run.length; st++) {
            const win = run.slice(st, st + n);
            if (!win.every((x) => allowed.has(x))) continue;
            const left = st;
            const right = run.length - (st + n);
            if (right === 0 && left !== 0) win.reverse();
            out.push({ seats: win, lonely: left === 1 || right === 1 });
          }
          run = [];
        };
        list.forEach((x) => {
          const prev = run[run.length - 1];
          if (prev && (x.info.ci !== prev.info.ci + 1 || x.info.gcode !== prev.info.gcode)) flush();
          run.push(x);
        });
        flush();
      });
      return out;
    },

    press(seat) {
      const el = this.find(seat.id) || seat.el;
      if (!el || !el.isConnected) return false;
      const r = el.getBoundingClientRect();
      const base = {
        bubbles: true, cancelable: true, composed: true,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
        pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0,
      };
      SeatNav.self = true;
      try {
        el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, base)));
        el.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, base)));
      } finally {
        SeatNav.self = false;
      }
      return true;
    },
    isSelected(seat) {
      const el = this.find(seat.id);
      return !!el && String(el.getAttribute('class') || '').includes(SEL.osSeatSelected);
    },

    async release(seat) {
      for (let i = 0; i < 3; i++) {
        if (!Life.canAct()) return false;
        if (!this.isSelected(seat)) return true;
        const t0 = performance.now();
        this.press(seat);
        if (await until(() => !this.isSelected(seat), 1500, 30)) {
          await until(() => Net.doneSince(t0), 400, 15);
          return true;
        }
      }
      return !this.isSelected(seat);
    },

    async plan(rules, ctx) {
      let seats = this.read();
      if (seats.length === 0) {
        const n0 = SeatPanel.count();
        if (n0) return { status: 'user', mixed: ctx.mine.size > 0, inView: [] };
        return { status: 'empty', inView: [], view: this.count(seats), seats };
      }
      let info = await SeatInfo.get(seats);
      if (!Life.canAct()) return { status: 'stopped' };

      for (let again = 0; again < 2 && (!seats[0].el.isConnected || !seats[seats.length - 1].el.isConnected); again++) {
        seats = this.read();
        if (seats.length === 0) return { status: 'empty', inView: [], view: this.count(seats), seats };
        info = await SeatInfo.get(seats);
        if (!Life.canAct()) return { status: 'stopped' };
      }
      const diag = SeatInfo.describe(info, seats.length);

      const base = { diag, inView: [...info.blockSet], read: info.read, total: seats.length, view: this.count(seats), seats, zones: info.zones, zoneCount: info.zoneCount };
      const count = rules.count;

      const sel = seats.filter((x) => x.selected);
      const selIds = new Set(sel.map((x) => x.id));
      for (const id of [...ctx.mine]) if (!selIds.has(id)) ctx.mine.delete(id);
      const inPanel = SeatPanel.count();
      if (sel.length || inPanel) {
        const ours = sel.filter((x) => ctx.mine.has(x.id));

        if (ours.length !== sel.length || (inPanel !== null && inPanel > sel.length)) return Object.assign({ status: 'user', mixed: ours.length > 0 }, base);
        ours.forEach((x) => { x.info = info.byId.get(x.id) || null; });
        if (ours.length >= count) return Object.assign({ status: 'held', seats: ours }, base);
        if (ours.length) return Object.assign({ status: 'partial', seats: ours }, base);
      }

      const most = Math.max(1, Math.ceil(Math.min(seats.length, SeatInfo.LIMIT) * 0.9));
      const nameOk = info.ok && info.named >= most;
      const gridOk = info.ok && info.grid >= most;
      if (rules.named && !nameOk) {

        const transient = info.reason === 'no-response' || info.reason === 'retry-later' || (info.ok && performance.now() - SeatNav.mutAt < 500);
        return Object.assign({ status: 'noinfo', transient }, base);
      }
      for (const x of seats) x.info = info.ok ? (info.byId.get(x.id) || null) : null;

      const zoneMemo = new Map();
      const zoneOf = (i) => {
        const key = i.floor + '\u0001' + i.row + '\u0001' + i.block;
        let v = zoneMemo.get(key);
        if (!v) {
          v = { rank: firstMatch(rules.zones, (k) => SeatRules.inZone(i, k)), out: rules.exclude.some((k) => SeatRules.inZone(i, k)) };
          zoneMemo.set(key, v);
        }
        return v;
      };
      const gradeMemo = new Map();
      const gradeRankOf = (i) => {
        let v = gradeMemo.get(i.grade);
        if (v === undefined) { v = firstMatch(rules.grades, (k) => SeatRules.has(i.grade, k)); gradeMemo.set(i.grade, v); }
        return v;
      };

      const free = seats.filter((x) => !x.disabled);
      let cands = free;
      if (info.ok) {

        cands = cands.filter((x) => !(x.info && x.info.gid));
      }
      if (rules.named) {
        cands = cands.filter((x) => !!x.info);
        if (rules.exclude.length) cands = cands.filter((x) => !zoneOf(x.info).out);

        if (rules.zones.length && !ctx.relax) {

          const onScreen = seats.some((x) => x.info && zoneOf(x.info).rank < rules.zones.length);
          if (!onScreen) return Object.assign({ status: 'zone' }, base);
          cands = cands.filter((x) => zoneOf(x.info).rank < rules.zones.length);
        }
        if (rules.grades.length) cands = cands.filter((x) => gradeRankOf(x.info) < rules.grades.length);
      }

      const cap = info.ok ? SeatInfo.gradeCap(rules) : null;
      if (cap) cands = cands.filter((x) => !!x.info && cap.keys.has(x.info.gcode || x.info.grade));
      base.cap = cap ? cap.names.join(', ') : '';

      const side = info.ok ? SeatNav.side(rules) : null;
      base.side = side ? (side.on ? 'on' : side.why) : '';
      if (side && side.on) {
        const had = cands.length;
        cands = cands.filter((x) => !x.info || !side.out(x.info.zone || x.info.block));
        base.sideCut = had - cands.length;
      }

      if (rules.frontRows > 0 && info.ok) {
        const tb = SeatInfo.table();
        const memo = new Map();
        const need = new Set();
        cands = cands.filter((x) => {
          const b = SeatInfo.rowBucket(x.info);
          if (!b) return false;
          let v = memo.get(b.key);
          if (!v) {
            const r = tb.rows.get(b.key);
            v = { first: new Set((r ? r.list : []).slice(0, rules.frontRows)), need: SeatNav.rowsNeed(b.key, tb) };
            memo.set(b.key, v);
          }
          if (!v.first.has(b.row)) return false;
          if (v.need) { v.need.forEach((k) => need.add(k)); return false; }
          return true;
        });
        if (need.size) base.need = need;
      }

      const now = Date.now();
      const failed = (id) => {
        const t = ctx.failed.get(id);
        return t !== undefined && (!rules.keepTrying || now - t < SEAT_RETRY_AFTER_MS);
      };
      if (ctx.failed.size) cands = cands.filter((x) => !failed(x.id));
      if (cands.length < count) return Object.assign({ status: 'none' }, base);

      let groups = [];
      if (gridOk) {
        groups = this.gridGroups(free, new Set(cands), count);
      } else {
        this.geom(seats);
        const pitch = this.pitch(seats);
        groups = pitch > 0 ? this.groups(cands, count, pitch) : [];
      }
      if (groups.length === 0 && (count === 1 || !rules.adjacentOnly)) {

        groups = cands.map((x) => ({ seats: [x], lonely: false, single: true }));
      }
      if (groups.length === 0) return Object.assign({ status: 'none' }, base);

      const box = document.querySelector(SEL.osSeatMap);
      const br = box ? box.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      const mid = { x: br.left + br.width / 2, y: br.top + br.height / 2 };
      const ctms = new Map();
      const onScreenAt = (x) => {
        const parent = x.el.parentNode;
        let m = ctms.get(parent);
        if (m === undefined) {
          try { m = typeof x.el.getScreenCTM === 'function' ? x.el.getScreenCTM() : null; } catch (e) { m = null; }
          ctms.set(parent, m || null);
        }
        if (!m) { const r = x.el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
        return [m.a * x.cx + m.c * x.cy + m.e, m.b * x.cx + m.d * x.cy + m.f];
      };
      const far = (list) => {
        let x = 0;
        let y = 0;
        list.forEach((g) => { const p = onScreenAt(g); x += p[0]; y += p[1]; });
        return Math.hypot(x / list.length - mid.x, y / list.length - mid.y);
      };

      const span = new Map();
      if (gridOk) {
        seats.forEach((x) => {
          if (!x.info || x.info.ri === null || x.info.ci === null) return;
          const key = x.info.block + '|' + x.info.ri;
          const cur = span.get(key);
          if (!cur) span.set(key, { lo: x.info.ci, hi: x.info.ci, n: 1 });
          else { cur.lo = Math.min(cur.lo, x.info.ci); cur.hi = Math.max(cur.hi, x.info.ci); cur.n++; }
        });
      }

      const trim = gridOk ? rules.edgeTrim / 100 : 0;
      const isEdge = (i) => {
        if (!(trim > 0) || !i || i.ri === null || i.ci === null) return false;
        const v = span.get(i.block + '|' + i.ri);
        if (!v || v.n <= 4) return false;
        const cut = Math.max(Math.ceil((v.hi - v.lo) * trim), 1);
        return i.ci < v.lo + cut || i.ci > v.hi - cut;
      };
      const flat = (text) => String(text || '').replace(/\s+/g, '');
      const pos = rules.position;
      const front = rules.zoneOrder === 'front' && info.ok ? SeatInfo.table().front : null;
      const byPrice = rules.gradeOrder !== 'listed';
      let priceKnown = false;
      groups.forEach((g) => {
        const infos = g.seats.map((x) => x.info).filter(Boolean);
        g.far = far(g.seats);
        g.target = rules.targets.length ? firstMatch(rules.targets, (k) => infos.some((i) => SeatRules.has(flat(SeatRules.nameOf(i)), k))) : 0;
        g.gradeRank = infos.length ? Math.max(...infos.map(gradeRankOf)) : rules.grades.length;
        g.zoneRank = infos.length ? Math.max(...infos.map((i) => zoneOf(i).rank)) : rules.zones.length;
        g.zoneFront = 0;
        if (front && front.basis !== 'none') {
          const r = infos.length ? front.rank.get(infos[0].zone || infos[0].block) : undefined;
          g.zoneFront = r === undefined ? front.rank.size : r;
        }
        g.price = null;
        if (byPrice && infos.length) {
          const prices = infos.map((i) => SeatInfo.priceOf(i));
          if (prices.every((p) => p !== null)) { g.price = rules.gradeOrder === 'high' ? Math.min(...prices) : Math.max(...prices); priceKnown = true; }
        }
        const rowNums = infos.map((i) => SeatRules.rowOf(i));
        g.inRows = !rules.rows || (rowNums.length > 0 && rowNums.every((r) => r !== null && r >= rules.rows.lo && r <= rules.rows.hi));
        g.row = rowNums.length && rowNums[0] !== null ? rowNums[0] : null;
        g.off = 0;
        g.midN = 0;
        if (gridOk && infos.length && infos.every((i) => i.ci !== null)) {
          const v = span.get(infos[0].block + '|' + infos[0].ri);
          const avg = infos.reduce((sum, i) => sum + i.ci, 0) / infos.length;
          if (v) {
            const half = (v.hi - v.lo) / 2;
            g.off = Math.abs(avg - (v.lo + v.hi) / 2);
            g.midN = half > 0 ? Math.min(1, g.off / half) : 0;
          }
        }
        g.edge = infos.some(isEdge);
      });

      if (trim > 0 && groups.some((g) => !g.edge)) groups = groups.filter((g) => !g.edge || g.target < rules.targets.length);

      if (pos === 'balanced') {
        let minRow = Infinity;
        let maxRow = -Infinity;
        groups.forEach((g) => { if (g.row !== null) { minRow = Math.min(minRow, g.row); maxRow = Math.max(maxRow, g.row); } });
        const rowsWide = maxRow - minRow;
        groups.forEach((g) => {
          const backN = g.row === null ? 1 : (rowsWide > 0 ? (g.row - minRow) / rowsWide : 0);
          g.score = 0.5 * (1 - backN) + 0.5 * (1 - g.midN);
        });
      }

      const gradeCmp = (p, q) => {
        if (!byPrice || !priceKnown) return p.gradeRank - q.gradeRank;
        if (p.price === null || q.price === null) return Number(p.price === null) - Number(q.price === null);
        return rules.gradeOrder === 'high' ? q.price - p.price : p.price - q.price;
      };

      const rowKey = (g) => (g.row === null ? Infinity : (pos === 'back' ? -g.row : g.row));
      const first = (p, q) => {
        if (pos === 'balanced') return (q.score - p.score) || 0;
        if (pos === 'front' || pos === 'back') return (rowKey(p) - rowKey(q)) || 0;
        if (pos === 'center') return p.off - q.off;
        return 0;
      };
      const second = (p, q) => {
        if (pos === 'front' || pos === 'back') return p.off - q.off;
        if (pos === 'center' || pos === 'balanced') return ((p.row === null ? Infinity : p.row) - (q.row === null ? Infinity : q.row)) || 0;
        return 0;
      };
      groups.sort((p, q) =>
        (p.target - q.target)
        || gradeCmp(p, q)
        || (p.zoneFront - q.zoneFront)
        || (p.zoneRank - q.zoneRank)
        || (Number(!p.inRows) - Number(!q.inRows))
        || (ctx.blank ? Number(p.lonely) - Number(q.lonely) : 0)
        || first(p, q)
        || (Number(p.lonely) - Number(q.lonely))
        || second(p, q)
        || (p.far - q.far));

      let group = groups[0];
      if (group.single && count >= 2) {

        if (groups.length < count) return Object.assign({ status: 'none' }, base);
        group = { seats: groups.slice(0, count).map((g) => g.seats[0]), lonely: false, scattered: true };
      }
      const notes = {};
      if (byPrice) notes.grade = priceKnown ? rules.gradeOrder : 'noprice';

      if (rules.zoneOrder === 'front' && (base.zoneCount || 0) >= 2) notes.zone = front ? front.basis : 'none';
      return Object.assign({
        status: 'ready', group, notes,
        lonely: !!group.lonely, scattered: !!group.scattered,
        names: group.seats.map((x) => SeatRules.nameOf(x.info)).filter(Boolean),
      }, base);
    },

    async verdict(seat, t0, cap) {
      const end = performance.now() + cap;
      let netAt = 0;
      for (;;) {
        if (!Life.canAct()) return 'stopped';
        if (!this.isSelected(seat)) {
          await until(alertEl, 400, 15);
          return 'rejected';
        }
        if (alertEl()) return 'dialog';
        const now = performance.now();
        if (!netAt && Net.doneSince(t0)) netAt = now;
        if (netAt && now - netAt >= NET_GRACE_MS) return 'ok';
        if (now >= end) return 'ok';
        await sleep(15);
      }
    },

    async take(group, ctx, quickLast) {
      const pressed = [];
      let result = 'held';
      for (let k = 0; k < group.seats.length; k++) {
        const seat = group.seats[k];
        if (!Life.canAct()) return { status: 'stopped' };
        const t0 = performance.now();
        if (!this.press(seat)) { ctx.failed.set(seat.id, Date.now()); result = 'nomark'; break; }

        await until(() => this.isSelected(seat) || alertEl(), SEAT_MARK_MS, 15);
        if (!Life.canAct()) return { status: 'stopped' };
        if (!this.isSelected(seat)) { ctx.failed.set(seat.id, Date.now()); result = alertEl() ? 'dialog' : 'nomark'; break; }
        ctx.mine.add(seat.id);
        pressed.push(seat);

        const last = k === group.seats.length - 1;
        const v = await this.verdict(seat, t0, last && quickLast ? SEAT_QUICK_MS : SEAT_SETTLE_MS);
        if (v === 'stopped') return { status: 'stopped' };
        if (v !== 'ok') { ctx.failed.set(seat.id, Date.now()); result = v; break; }
      }
      if (result === 'held') return { status: 'held' };

      let released = true;
      for (const seat of pressed) {
        if (this.isSelected(seat) && !(await this.release(seat))) released = false;
        else ctx.mine.delete(seat.id);
      }
      if (!Life.canAct()) return { status: 'stopped' };
      return { status: released ? result : 'stuck' };
    },
  };

  const NavMath = {
    MARGIN: 0.375,
    GUESS_PPU: 4,

    axis(W, V, m, ov) {
      if (!(W > 0) || !(V > 0)) return [0];
      if (V >= W - 1e-6) return [(W - V) / 2];
      const step = Math.max(V * 0.5, V * (1 + 2 * m) - ov);
      const n = 1 + Math.max(1, Math.ceil((W - V) / step - 1e-9));
      const out = [];
      for (let i = 0; i < n; i++) out.push((W - V) * i / (n - 1));
      return out;
    },

    grid(W, H, Vw, Vh, m) {
      const ov = (V) => Math.max(8, V * 0.06);
      const xs = this.axis(W, Vw, m, ov(Vw));
      const ys = this.axis(H, Vh, m, ov(Vh));
      const cut = (ls, V, total) => {
        const b = [0];
        for (let i = 1; i < ls.length; i++) b.push((ls[i - 1] + ls[i] + V) / 2);
        b.push(total);
        return b;
      };
      const bx = cut(xs, Vw, W);
      const by = cut(ys, Vh, H);
      const cells = [];
      for (let j = 0; j < ys.length; j++) {
        for (let i = 0; i < xs.length; i++) cells.push({ k: cells.length, i, j, L: xs[i], T: ys[j], x0: bx[i], x1: bx[i + 1], y0: by[j], y1: by[j + 1] });
      }
      return { nx: xs.length, ny: ys.length, bx, by, cells };
    },

    cellAt(g, x, y) {
      let i = 0;
      while (i < g.nx - 1 && x >= g.bx[i + 1]) i++;
      let j = 0;
      while (j < g.ny - 1 && y >= g.by[j + 1]) j++;
      return j * g.nx + i;
    },

    anchor(off, a0, P, L) {
      if (!(P - a0 > 1e-6)) return L;
      return (off + L * P) / (P - a0);
    },

    seen(view, m, W, H) {
      const w = view.x1 - view.x0;
      const h = view.y1 - view.y0;
      return { x0: Math.max(0, view.x0 - m * w), y0: Math.max(0, view.y0 - m * h), x1: Math.min(W, view.x1 + m * w), y1: Math.min(H, view.y1 + m * h) };
    },

    covers(rect, c, tol) {
      const e = tol || 0;
      return rect.x0 <= c.x0 + e && rect.y0 <= c.y0 + e && rect.x1 >= c.x1 - e && rect.y1 >= c.y1 - e;
    },

    margin(view, seats) {
      const w = view.x1 - view.x0;
      const h = view.y1 - view.y0;
      if (!(w > 0) || !(h > 0)) return 0;
      let over = 0;
      for (const s of seats) {
        const fx = Math.max(view.x0 - s.cx, s.cx - view.x1) / w;
        const fy = Math.max(view.y0 - s.cy, s.cy - view.y1) / h;
        if (fx > over) over = fx;
        if (fy > over) over = fy;
      }
      return Math.max(0, Math.min(this.MARGIN, over));
    },

    occNew(W, H) {
      const bs = Math.max(4, Math.max(W, H) / 64);
      const gx = Math.max(1, Math.ceil(W / bs));
      const gy = Math.max(1, Math.ceil(H / bs));
      return { w: W, h: H, bs, gx, gy, a: new Uint8Array(gx * gy), r: new Uint32Array(gx * gy) };
    },

    occSpan(o, rect) {
      let i0 = Math.max(0, Math.ceil(rect.x0 / o.bs - 0.5));
      let i1 = Math.min(o.gx - 1, Math.floor(rect.x1 / o.bs - 0.5));
      let j0 = Math.max(0, Math.ceil(rect.y0 / o.bs - 0.5));
      let j1 = Math.min(o.gy - 1, Math.floor(rect.y1 / o.bs - 0.5));
      if (i1 < i0) i0 = i1 = Math.max(0, Math.min(o.gx - 1, Math.floor((rect.x0 + rect.x1) / 2 / o.bs)));
      if (j1 < j0) j0 = j1 = Math.max(0, Math.min(o.gy - 1, Math.floor((rect.y0 + rect.y1) / 2 / o.bs)));
      return [i0, i1, j0, j1];
    },
    occBox(o, x, y) {
      const i = Math.max(0, Math.min(o.gx - 1, Math.floor(x / o.bs)));
      const j = Math.max(0, Math.min(o.gy - 1, Math.floor(y / o.bs)));
      return j * o.gx + i;
    },

    occMark(o, rect, seats, weak, pass) {
      const s = this.occSpan(o, rect);
      const some = rect.x1 - rect.x0 >= o.bs && rect.y1 - rect.y0 >= o.bs;
      if (some) {
        for (let j = s[2]; j <= s[3]; j++) {
          for (let i = s[0]; i <= s[1]; i++) {
            const at = j * o.gx + i;
            const v = o.a[at];
            if (v === 0) o.a[at] = weak ? 3 : 1;
            else if (v === 3) o.a[at] = 1;
            o.r[at] = pass;
          }
        }
      }
      for (const x of (seats || [])) o.a[this.occBox(o, x.cx, x.cy)] = 2;
    },

    occDone(o, rect, pass, seen) {
      const s = this.occSpan(o, rect);
      for (let j = s[2]; j <= s[3]; j++) {
        for (let i = s[0]; i <= s[1]; i++) {
          const at = j * o.gx + i;
          if (seen && o.a[at] === 0) o.a[at] = 1;
          o.r[at] = pass;
        }
      }
    },

    occScan(o, rect, pass) {
      const s = this.occSpan(o, rect);
      let unseen = 0;
      let seats = 0;
      let weak = 0;
      let done = true;
      let read = true;
      for (let j = s[2]; j <= s[3]; j++) {
        for (let i = s[0]; i <= s[1]; i++) {
          const at = j * o.gx + i;
          const v = o.a[at];
          if (v === 0) unseen++;
          else if (v === 2) seats++;
          else if (v === 3) weak++;
          if (o.r[at] !== pass) done = false;
          if (o.r[at] === 0) read = false;
        }
      }
      return { state: unseen ? 'unseen' : (seats ? 'seats' : (weak ? 'weak' : 'empty')), seats: seats > 0, done, read };
    },

    occPack(o) {
      let out = '';
      for (let i = 0; i < o.a.length; i++) out += o.a[i] === 3 ? '0' : String(o.a[i]);
      return out;
    },
    occLoad(o, text) {
      const t = String(text || '');
      if (t.length !== o.a.length || /[^012]/.test(t)) return false;
      for (let i = 0; i < t.length; i++) o.a[i] = t.charCodeAt(i) - 48;
      return true;
    },

    frontScore(model, x, y) {
      if (!model) return 0;
      if (model.kind === 'side') return -(x * model.ux + y * model.uy);
      return Math.hypot(x - model.px, y - model.py);
    },

    lateral(model, pts) {
      if (!model || !pts || pts.length < 2) return null;
      let vx;
      let vy;
      let t0;
      let half;
      if (model.kind === 'side') {
        vx = -model.uy;
        vy = model.ux;
        let lo = Infinity;
        let hi = -Infinity;
        for (const p of pts) { const t = p[0] * vx + p[1] * vy; if (t < lo) lo = t; if (t > hi) hi = t; }
        t0 = (lo + hi) / 2;
        half = (hi - lo) / 2;
      } else if (model.kind === 'point') {
        let cx = 0;
        let cy = 0;
        for (const p of pts) { cx += p[0]; cy += p[1]; }
        cx /= pts.length;
        cy /= pts.length;
        let far = 0;
        for (const p of pts) far = Math.max(far, Math.hypot(p[0] - model.px, p[1] - model.py));
        const ax = cx - model.px;
        const ay = cy - model.py;
        const len = Math.hypot(ax, ay);
        if (!(len > far * 0.25)) return null;
        vx = -ay / len;
        vy = ax / len;
        t0 = model.px * vx + model.py * vy;
        half = 0;
        for (const p of pts) half = Math.max(half, Math.abs(p[0] * vx + p[1] * vy - t0));
      } else {
        return null;
      }
      return half > 1e-6 ? { vx, vy, t0, half } : null;
    },
    lateralOf(rule, x, y) {
      return Math.min(1, Math.abs(x * rule.vx + y * rule.vy - rule.t0) / rule.half);
    },
  };

  const Geo = {

    wrap() {
      const map = document.querySelector(SEL.osSeatMap);
      if (!map) return null;
      const el = map.closest(SEL.osZoomWrap) || map.closest(SEL.osSeatPlan);
      return el ? { el, exact: true } : { el: map, exact: false };
    },

    read() {
      const svg = document.querySelector(SEL.osSeatSvg);
      const vb = svg && svg.viewBox && svg.viewBox.baseVal;
      if (!vb || !(vb.width > 0) || !(vb.height > 0)) return null;
      let m = null;
      try { m = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null; } catch (e) { m = null; }
      if (!m || !(m.a > 0) || !(m.d > 0)) return null;
      const wrap = this.wrap();
      if (!wrap) return null;
      const r = wrap.el.getBoundingClientRect();

      const l = wrap.exact ? r.left : Math.max(r.left, 0);
      const t = wrap.exact ? r.top : Math.max(r.top, 0);
      const rr = wrap.exact ? r.right : Math.min(r.right, window.innerWidth || r.right);
      const b = wrap.exact ? r.bottom : Math.min(r.bottom, window.innerHeight || r.bottom);
      if (!(rr - l > 4) || !(b - t > 4)) return null;
      return {
        W: vb.width, H: vb.height, a: m.a, d: m.d, e: m.e, f: m.f, box: { l, t, r: rr, b },
        view: { x0: (l - m.e) / m.a, y0: (t - m.f) / m.d, x1: (rr - m.e) / m.a, y1: (b - m.f) / m.d },
      };
    },
  };

  const VenueStore = {
    KEY: 'nolVenueMaps',
    MAX: 8,
    KEEP_MS: 45 * 24 * 3600 * 1000,

    here() {
      try {
        const ctx = JSON.parse(sessionStorage.getItem('interpark/context') || '{}') || {};
        const g = ctx.goods || {};
        return { place: String(g.placeCode || ctx.placeCode || '').trim(), goods: String(g.goodsCode || ctx.goodsCode || '').trim() };
      } catch (e) {
        return { place: '', goods: '' };
      }
    },
    async all() {
      try {
        const r = await chrome.storage.local.get(this.KEY);
        const all = r && r[this.KEY];
        return all && typeof all === 'object' ? all : {};
      } catch (e) {
        return {};
      }
    },
    async load(place) {
      const m = (await this.all())[place];
      return m && m.v === 1 && Date.now() - (m.at || 0) < this.KEEP_MS ? m : null;
    },
    async save(place, map) {
      try {
        const all = Object.assign({}, await this.all());
        all[place] = map;
        const now = Date.now();
        let keys = Object.keys(all).filter((k) => all[k] && now - (all[k].at || 0) < this.KEEP_MS);
        keys.sort((p, q) => (all[q].at || 0) - (all[p].at || 0));
        keys = keys.slice(0, this.MAX);
        const out = {};
        keys.forEach((k) => { out[k] = all[k]; });
        await chrome.storage.local.set({ [this.KEY]: out });
      } catch (e) {   }
    },
  };

  const SeatNav = {
    blocks: null,
    unreadable: false,
    loadedAt: 0,
    reason: '',
    hintsOff: false,
    hasCover: false,
    fitDead: false,
    kind: '',
    W: 0,
    H: 0,
    V: null,
    m: 0,
    grid: null,
    gridKey: '',
    occ: null,
    idxKey: '',
    zoneCells: new Map(),
    cellZones: new Map(),
    mem: null,
    memAsked: false,
    memNote: '',
    place: '',
    goods: '',
    mapDirty: false,
    round: 0,
    pass: 1,
    relax: false,
    restUntil: 0,
    userAt: 0,
    self: false,
    bound: false,
    mutAt: 0,
    arrive: null,
    cur: null,
    still: null,
    known: new Set(),
    blind: false,
    failMoves: 0,
    broken: false,
    dragOk: true,
    dragFails: 0,
    miss: new Map(),
    moves: 0,
    seq: 0,
    sideMemo: null,
    visited: 0,

    watchUser() {
      if (this.bound) return;
      this.bound = true;
      const onUser = (e) => {
        if (this.self) return;
        const map = document.querySelector(SEL.osSeatMap);
        if (map && e.target && map.contains(e.target)) this.userAt = Date.now();
      };
      const types = ['wheel', 'pointerdown', 'touchstart'];
      types.forEach((t) => document.addEventListener(t, onUser, { capture: true, passive: true }));
      Life.observers.add({ disconnect: () => { types.forEach((t) => document.removeEventListener(t, onUser, { capture: true })); this.bound = false; } });
    },

    async load() {
      if (this.blocks || this.hintsOff || (this.unreadable && Date.now() - this.loadedAt < 5000)) return;
      this.loadedAt = Date.now();
      let res = null;
      try {
        const r = await chrome.runtime.sendMessage({ action: 'exec-main-world', funcName: 'nolSeatBlocks', args: [] });
        res = r && r.success ? r.result : null;
      } catch (e) {
        res = null;
      }
      if (res && res.ok && Array.isArray(res.blocks) && res.blocks.length) {
        this.blocks = res.blocks;
        this.unreadable = false;
        this.sideMemo = null;
      } else {
        this.unreadable = true;
        this.reason = (res && res.reason) || 'no-response';
      }
    },

    mode() {
      const cover = [...document.querySelectorAll(SEL.osBlockImg)].find(isShown) || null;
      const fit = [...document.querySelectorAll(SEL.osZoomFit)].find(isShown) || null;
      if (cover) this.hasCover = true;
      return { cover, fit, kind: cover ? 'cover' : (fit && !fit.disabled ? 'zoomed' : 'flat') };
    },

    base(geo) {
      if (this.occ && Math.abs(this.W - geo.W) < 0.5 && Math.abs(this.H - geo.H) < 0.5) return;
      this.W = geo.W;
      this.H = geo.H;
      this.occ = NavMath.occNew(geo.W, geo.H);
      this.grid = null;
      this.gridKey = '';
      this.idxKey = '';
      this.V = null;
      this.mem = null;
      this.memAsked = false;
      this.miss = new Map();
      this.sideMemo = null;
    },

    async prepare(geo) {
      await this.load();
      if (this.memAsked) return;
      this.memAsked = true;
      const here = VenueStore.here();
      this.place = here.place;
      this.goods = here.goods;
      if (!here.place) return;
      const m = await VenueStore.load(here.place);
      if (!m) return;
      if (Math.abs(m.w - geo.W) > 1 || Math.abs(m.h - geo.H) > 1) { this.memNote = 'size'; return; }
      const same = !!this.goods && m.goods === this.goods;
      const mem = { same, front: m.front && m.front.kind ? m.front : null, zones: new Map(), occ: null };
      (Array.isArray(m.zones) ? m.zones : []).forEach((z) => {
        if (!Array.isArray(z) || !z[0] || ![1, 2, 3, 4, 5, 6].every((i) => typeof z[i] === 'number' && isFinite(z[i]))) return;
        const grades = new Map();
        String(z[8] || '').split('|').filter(Boolean).forEach((g) => { const at = g.indexOf('='); grades.set(at >= 0 ? g.slice(0, at) : g, at >= 0 ? g.slice(at + 1) : g); });
        mem.zones.set(String(z[0]), { key: String(z[0]), mem: true, rep: { floor: '', row: String(z[0]), block: '' }, cx: z[1], cy: z[2], x0: z[3], y0: z[4], x1: z[5], y1: z[6], n: z[7] || 0, grades });
      });

      if (same && typeof m.occ === 'string' && NavMath.occLoad(this.occ, m.occ)) mem.occ = Uint8Array.from(this.occ.a);
      if (typeof m.m === 'number' && m.m > this.m) this.m = Math.min(NavMath.MARGIN, m.m);
      this.mem = mem;
      this.memNote = 'loaded';
      this.idxKey = '';
      this.sideMemo = null;
    },

    forget() {
      const o = this.occ;
      this.mem = null;
      this.memNote = 'mismatch';
      for (let i = 0; i < o.a.length; i++) o.a[i] = o.r[i] ? 1 : 0;
      SeatInfo.byId.forEach((info) => { if (typeof info.x === 'number' && typeof info.y === 'number') o.a[NavMath.occBox(o, info.x, info.y)] = 2; });
      this.idxKey = '';
      this.sideMemo = null;
    },

    layout(geo, measured) {
      let V = this.V;
      if (measured) {
        const w = geo.view.x1 - geo.view.x0;
        const h = geo.view.y1 - geo.view.y0;

        const same = !!V && V.measured && Math.abs(geo.a - V.ppu) <= V.ppu * 0.03;
        if (!V || !V.measured || geo.a < V.ppu * 0.97 || (same && (Math.abs(V.w - w) > V.w * 0.04 || Math.abs(V.h - h) > V.h * 0.04))) V = this.V = { w, h, ppu: geo.a, ppuY: geo.d, measured: true };
      } else if (!V) {
        const P = Math.max(NavMath.GUESS_PPU, geo.a * 1.05);
        V = this.V = { w: (geo.box.r - geo.box.l) / P, h: (geo.box.b - geo.box.t) / P, ppu: P, ppuY: P * (geo.d / geo.a), measured: false };
      }
      const key = [this.W.toFixed(0), this.H.toFixed(0), V.w.toFixed(1), V.h.toFixed(1), this.m.toFixed(2)].join('|');
      if (key === this.gridKey) return;
      this.grid = NavMath.grid(this.W, this.H, V.w, V.h, this.m);
      this.gridKey = key;
      this.idxKey = '';
      this.miss = new Map();
    },

    index(table) {
      const key = SeatInfo.version + '|' + this.gridKey + '|' + (this.mem ? this.mem.zones.size : 0) + '|' + this.pass;
      if (key === this.idxKey) return;
      this.idxKey = key;
      const g = this.grid;
      const zc = this.zoneCells = new Map();
      const cz = this.cellZones = new Map();
      const add = (zone, k) => {
        if (!zc.has(zone)) zc.set(zone, new Set());
        zc.get(zone).add(k);
        if (!cz.has(k)) cz.set(k, new Set());
        cz.get(k).add(zone);
      };
      SeatInfo.byId.forEach((i) => {
        if (typeof i.x !== 'number' || typeof i.y !== 'number') return;
        const zone = i.zone || i.block;
        if (zone) add(zone, NavMath.cellAt(g, i.x, i.y));
      });
      if (this.mem) {
        this.mem.zones.forEach((z, zone) => {
          for (const c of g.cells) {
            if (c.x1 <= z.x0 || c.x0 >= z.x1 || c.y1 <= z.y0 || c.y0 >= z.y1) continue;
            if (!NavMath.occScan(this.occ, c, this.pass).read) add(zone, c.k);
          }
        });
      }
    },

    zoneOf(key, table) {
      return table.zones.get(key) || (this.mem ? this.mem.zones.get(key) : null) || null;
    },

    model(table) {
      return table.model || (this.mem ? this.mem.front : null) || null;
    },

    complete() {
      const o = this.occ;
      if (!o || !this.grid) return true;
      for (let i = 0; i < o.a.length; i++) if (o.a[i] === 0 || o.a[i] === 3) return false;
      return true;
    },

    side(rules) {
      if (!(rules.side > 0) || rules.zones.length) return null;
      const table = SeatInfo.table();
      const full = this.kind === 'flat' || !this.grid ? true : this.complete();
      const key = [SeatInfo.version, this.blocks ? this.blocks.length : 0, rules.side, full, this.mem ? this.mem.zones.size : 0, this.W, this.H].join('|');
      if (this.sideMemo && this.sideMemo.key === key) return this.sideMemo.v;
      const model = this.model(table);
      let v;
      if (!model) {
        v = { on: false, why: 'nofront', basis: '', out: () => false };
      } else {
        let pts = [];
        let basis = 'image';
        if (this.blocks && this.blocks.length >= 2) {
          this.blocks.forEach((b) => { pts.push([b.l, b.t], [b.r, b.t], [b.l, b.b], [b.r, b.b]); });
          basis = 'blocks';
        } else if (full) {
          const corners = (z) => { if (z.n > 0 || z.mem) pts.push([z.x0, z.y0], [z.x1, z.y0], [z.x0, z.y1], [z.x1, z.y1]); };
          table.zones.forEach(corners);
          if (this.mem) this.mem.zones.forEach((z, k) => { if (!table.zones.has(k)) corners(z); });
          basis = 'seats';
        }
        if (pts.length < 2 && this.W > 0) { pts = [[0, 0], [this.W, 0], [0, this.H], [this.W, this.H]]; basis = 'image'; }
        const rule = NavMath.lateral(model, pts);
        if (!rule) {
          v = { on: false, why: pts.length < 2 ? 'nofront' : 'around', basis, out: () => false };
        } else {
          const memo = new Map();
          const out = (zone) => {
            let r = memo.get(zone);
            if (r === undefined) {
              const z = this.zoneOf(zone, table);
              r = !!z && typeof z.cx === 'number' && typeof z.cy === 'number' && NavMath.lateralOf(rule, z.cx, z.cy) > rules.side;
              memo.set(zone, r);
            }
            return r;
          };
          v = { on: true, why: '', basis, out };
        }
      }
      this.sideMemo = { key, v };
      return v;
    },

    rowsNeed(bucket, table) {
      if (!this.grid || !this.occ || this.mode().kind === 'flat') return null;
      const r = table.rows.get(bucket);
      if (!r || !r.front.length) return null;
      const zone = String(bucket).split('\u0001')[0];
      const o = this.occ;
      const model = this.model(table);
      const own = table.dirs.get(zone) || null;
      const dirAt = (x, y) => {
        if (own) return [own];
        if (model && model.kind === 'side') return [{ x: model.ux, y: model.uy }];
        if (model && model.kind === 'point') { const len = Math.hypot(model.px - x, model.py - y); return len > 1e-6 ? [{ x: (model.px - x) / len, y: (model.py - y) / len }] : []; }
        return [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
      };
      const need = new Set();
      for (const p of r.front) {
        for (const d of dirAt(p[0], p[1])) {
          for (const far of NAV_PROBE) {
            const x = p[0] + d.x * far;
            const y = p[1] + d.y * far;
            if (x < 0 || y < 0 || x > this.W || y > this.H) continue;
            if (!o.r[NavMath.occBox(o, x, y)]) need.add(NavMath.cellAt(this.grid, x, y));
          }
        }
      }
      return need.size ? need : null;
    },

    hintAt(rect) {
      if (!this.blocks) return null;
      for (const b of this.blocks) if (b.r >= rect.x0 && b.l <= rect.x1 && b.b >= rect.y0 && b.t <= rect.y1) return true;
      return false;
    },

    checkHints(seats) {
      if (!this.blocks || !seats.length) return;
      const by = new Map();
      this.blocks.forEach((b) => by.set(b.key, b));
      const stride = Math.max(1, Math.floor(seats.length / 60));
      let checked = 0;
      let off = 0;
      for (let i = 0; i < seats.length; i += stride) {
        const s = seats[i];
        const b = by.get(s.block);
        checked++;
        if (!b || s.cx < b.l - 8 || s.cx > b.r + 8 || s.cy < b.t - 8 || s.cy > b.b + 8) off++;
      }
      if (off > checked * 0.3) {
        this.blocks = null;
        this.hintsOff = true;
        this.sideMemo = null;
        log('블록 목록이 좌석 위치와 맞지 않아 쓰지 않아요 (' + off + '/' + checked + ')');
      }
    },

    checkMem(rect, seats, table) {
      const mem = this.mem;
      const padX = (rect.x1 - rect.x0) * 0.12;
      const padY = (rect.y1 - rect.y0) * 0.12;
      let ok = true;

      mem.zones.forEach((z, key) => {
        if (!ok || z.cx < rect.x0 + padX || z.cx > rect.x1 - padX || z.cy < rect.y0 + padY || z.cy > rect.y1 - padY) return;
        const now = table.zones.get(key);
        if (!now || !now.n || now.x1 < z.x0 || now.x0 > z.x1 || now.y1 < z.y0 || now.y0 > z.y1) ok = false;
      });

      if (ok && mem.occ) {
        for (const s of seats) if (mem.occ[NavMath.occBox(this.occ, s.cx, s.cy)] === 1) { ok = false; break; }
      }
      return ok;
    },

    zoneFit(key, rules, table, side, cap) {
      const z = this.zoneOf(key, table);
      if (!z) return { ok: false, why: 'unknown' };
      if (rules.exclude.some((k) => SeatRules.inZone(z.rep, k))) return { ok: false, why: 'zone' };
      const rank = rules.zones.length ? firstMatch(rules.zones, (k) => SeatRules.inZone(z.rep, k)) : 0;
      const wanted = rules.zones.length > 0 && rank < rules.zones.length;
      if (rules.zones.length && !wanted && !this.relax) return { ok: false, why: 'zone' };
      if (side && side.on && side.out(key)) return { ok: false, why: 'side' };
      const names = [...z.grades.values()];
      if (rules.grades.length && names.length && !names.some((n) => rules.grades.some((k) => SeatRules.has(n, k)))) return { ok: false, why: 'grade' };
      if (cap && z.grades.size && ![...z.grades.keys()].some((k) => cap.keys.has(k))) return { ok: false, why: 'grade' };
      let price = null;
      if (rules.gradeOrder !== 'listed') {
        z.grades.forEach((name, code) => {
          let p = SeatInfo.gradePrice.get(code);
          if (typeof p !== 'number') p = SeatInfo.gradeNamePrice.get(name);
          if (typeof p !== 'number' || (cap && !cap.keys.has(code))) return;
          price = price === null ? p : (rules.gradeOrder === 'high' ? Math.max(price, p) : Math.min(price, p));
        });
      }
      return { ok: true, wanted, rank, price };
    },

    unfound(rules, table) {
      if (!rules.zones.length) return false;
      const reps = [];
      table.zones.forEach((z) => reps.push(z.rep));
      if (this.mem) this.mem.zones.forEach((z) => reps.push(z.rep));
      return rules.zones.some((k) => !reps.some((rep) => SeatRules.inZone(rep, k)));
    },

    choose(rules, need, geo) {
      const g = this.grid;
      const table = SeatInfo.table();
      this.index(table);
      const model = rules.zoneOrder === 'front' ? this.model(table) : null;
      const side = this.side(rules);
      const cap = SeatInfo.gradeCap(rules);
      const explore = !rules.zones.length || this.relax || this.unfound(rules, table);
      const here = geo ? { x: (geo.view.x0 + geo.view.x1) / 2, y: (geo.view.y0 + geo.view.y1) / 2 } : null;
      const mid = (g.nx - 1) / 2;
      const step = Math.max(4, Math.min(this.V.w, this.V.h) * 0.25);
      const fits = new Map();
      const fitOf = (key) => { let f = fits.get(key); if (!f) { f = this.zoneFit(key, rules, table, side, cap); fits.set(key, f); } return f; };
      const less = (p, q) => { for (let i = 0; i < p.length; i++) { if (p[i] !== q[i]) return p[i] < q[i]; } return false; };
      let best = null;
      const scores = [];
      for (const c of g.cells) {
        const s = NavMath.occScan(this.occ, c, this.pass);
        const cx = (c.x0 + c.x1) / 2;
        const cy = (c.y0 + c.y1) / 2;
        const front = model ? NavMath.frontScore(model, cx, cy) : null;
        if (front !== null && s.state !== 'empty') scores.push(front);
        if (s.done) continue;
        let tier;
        let rank = 0;
        let price = null;
        let zone = '';
        const zs = this.cellZones.get(c.k);
        if (need && need.has(c.k)) {
          tier = 0;
        } else if (s.state === 'empty') {
          continue;
        } else {
          let fit = null;
          if (zs) zs.forEach((key) => { const f = fitOf(key); if (f.ok && (!fit || f.rank < fit.rank)) { fit = f; zone = key; } });
          if (fit) {
            tier = fit.wanted ? 1 : 2;
            rank = fit.rank;
            price = fit.price;
          } else if (s.state === 'unseen' || s.state === 'weak' || !zs || !zs.size) {

            if (!explore) continue;
            tier = s.state !== 'weak' && this.hintAt(c) === true ? 2 : 3;
            zone = '';
          } else {
            continue;
          }
        }
        const priceKey = rules.gradeOrder === 'listed' || tier === 0 ? 0 : (price === null ? Infinity : (rules.gradeOrder === 'high' ? -price : price));

        const order = front !== null ? Math.round(front / step) : (tier <= 2 ? c.j * 1000 + Math.abs(c.i - mid) : Math.hypot(cx - this.W / 2, cy - this.H / 2));
        const dist = here ? Math.hypot(cx - here.x, cy - here.y) : 0;
        const key = [tier, rank, priceKey, order, dist];
        if (!best || less(key, best.key)) best = { c, key, tier, zone, front, state: s.state };
      }
      if (!best) return null;
      let why;
      if (best.tier === 0) why = '그 구역의 앞줄을 마저 읽으려고';
      else if (best.tier === 1) why = `‘${best.zone}’이 있는 곳`;
      else if (best.front !== null) why = `앞에서 ${1 + scores.filter((v) => v < best.front - 1e-9).length}번째 칸`;
      else why = rules.zoneOrder === 'front' ? '앞쪽을 알 수 없어 정해진 순서로' : '정해진 순서로';
      if (this.mem && best.state !== 'unseen' && !NavMath.occScan(this.occ, best.c, this.pass).read) why += ' · 저장해 둔 좌석도';
      return { c: best.c, tier: best.tier, why, label: best.tier === 1 ? best.zone : '' };
    },

    judge(geo, res, a, t) {
      const view = res.view || { n: 0, blocks: new Map() };
      if (!this.cur || this.cur.n !== view.n) this.cur = { n: view.n, since: t };
      const since = t - a.t;
      const keyed = Net.statusKeys;
      const wave = keyed ? Net.keysSince(a.t) : new Set();

      let undrawn = 0;
      wave.forEach((key) => { const b = view.blocks.get(key); if (!(b && b.n) && !Net.metaAt.has(key)) undrawn++; });
      const applied = t - Math.max(Net.lastStatusEnd, Net.lastMetaEnd);
      const quiet = t - this.mutAt;
      const steady = t - this.cur.since >= (keyed ? NAV_STABLE_MS : NAV_BLIND_STABLE_MS) && quiet >= 80 && applied >= NET_APPLY_MS;

      if (view.n === 0) {

        if (wave.size && !undrawn && steady) return { done: true, waited: since };
        const hint = this.hintAt(NavMath.seen(geo.view, this.m, geo.W, geo.H));
        const cap = hint === true ? NAV_SETTLE_MS : (hint === false ? NAV_EMPTY_MS : NAV_UNSURE_MS);
        if (since < cap) return { done: false, wait: 'settle' };
        return { done: true, weak: hint !== false, waited: since };
      }
      if (!steady) return { done: false, wait: 'settle' };
      if (undrawn && since < NAV_SETTLE_MS) return { done: false, wait: 'settle' };

      let unknown = 0;
      let stale = 0;
      view.blocks.forEach((b, key) => {
        if (!b.n) return;
        if (b.free > 0) {
          this.known.add(key);
          if (!Net.statusSeen) this.blind = true;
        }
        const st = Net.statusOf(key);
        const got = !!st && (keyed || st.s >= a.t - 1);
        if (!(b.free > 0 || this.known.has(key) || got)) unknown++;
        if (a.fresh && !(st && st.s >= a.t - 1)) stale++;
      });
      if (unknown) {

        const blind = this.blind && !Net.statusSeen;
        const cap = blind ? (this.cur.since - a.t) + NAV_BLIND_MS : NAV_STATUS_MS;
        if (since < cap) return { done: false, wait: 'status' };
        if (!Net.statusSeen) this.blind = true;
        return { done: true, waited: since, late: blind ? 'blind' : 'status' };
      }
      if (stale) {
        if (since < (Net.statusSeen ? NAV_FRESH_MS : NAV_DWELL_MS)) return { done: false, wait: 'fresh' };
        return { done: true, waited: since, late: Net.statusSeen ? 'fresh' : '' };
      }

      view.blocks.forEach((b, key) => { if (b.n) this.known.add(key); });
      return { done: true, waited: since };
    },

    conclude(geo, res, j, a) {
      const seats = res.seats || [];
      const view = res.view || { n: 0, blocks: new Map() };

      if (seats.length) {
        const m = NavMath.margin(geo.view, seats);
        if (m > this.m + 0.02) { this.m = m; this.layout(geo, true); }
      }
      const rect = NavMath.seen(geo.view, this.m, geo.W, geo.H);
      this.checkHints(seats);
      let forgot = false;
      if (this.mem && !this.checkMem(rect, seats, SeatInfo.table())) { this.forget(); forgot = true; }
      NavMath.occMark(this.occ, rect, seats, !!j.weak, this.pass);
      for (const c of this.grid.cells) if (NavMath.covers(rect, c, 1.5)) NavMath.occDone(this.occ, c, this.pass, !j.weak);
      this.mapDirty = true;
      this.sideMemo = null;

      let missed = false;
      if (typeof a.cell === 'number' && a.gridKey === this.gridKey) {
        const c = this.grid.cells[a.cell];
        if (c && !NavMath.covers(rect, c, 1.5)) {
          missed = true;
          const n = (this.miss.get(c.k) || 0) + 1;
          this.miss.set(c.k, n);
          if (n >= 2) NavMath.occDone(this.occ, c, this.pass, false);
        }
      }
      a.done = true;
      a.view = geo.view;
      this.seq++;
      this.visited++;

      const pct = (v, total) => Math.round(Math.max(0, Math.min(1, v / total)) * 100);
      const how = { click: '구역 그림을 눌러 확대', drag: '끌어서 옮김', stay: '그대로', here: '보고 있던 화면', user: '사용자가 옮긴 화면' }[a.how] || a.how;
      let free = 0;
      view.blocks.forEach((b) => { free += b.free; });
      const zones = res.zones && res.zones.length ? ` (${res.zones.slice(0, 3).join(', ')}${(res.zoneCount || 0) > 3 ? ' …' : ''})` : '';
      const late = j.late === 'status' ? ' (판매 상태가 다 오지 않음)' : (j.late === 'blind' ? ' (판매 상태를 확인할 길이 없어 조금만 기다림)' : (j.late === 'fresh' ? ' (새 판매 상태가 오지 않음)' : ''));
      return `좌석도 ${this.seq}: 그림의 가로 ${pct((geo.view.x0 + geo.view.x1) / 2, geo.W)}% · 세로 ${pct((geo.view.y0 + geo.view.y1) / 2, geo.H)}%`
        + ` · ${how}${a.why ? ' — ' + a.why : ''}${missed ? ' (그 칸에 다 닿지 못함)' : ''}`
        + ` · 좌석 ${view.n}개 · 고를 수 있는 좌석 ${free}개 · 구역 ${res.zoneCount || 0}개${zones}`
        + ` · 기다림 ${Math.round(j.waited)}ms${late}${j.weak ? ' (좌석이 그려지지 않음)' : ''}${forgot ? ' · 저장해 둔 좌석도와 달라서 다시 훑어요' : ''}`;
    },

    arrived() {
      this.failMoves = 0;
    },

    note(res) {
      const n = res && res.view ? res.view.n : 0;
      if (!this.cur || this.cur.n !== n) this.cur = { n, since: performance.now() };
    },

    drawn(res) {
      const t = performance.now();
      if (!this.cur || t - this.cur.since < (Net.statusKeys ? NAV_STABLE_MS : NAV_BLIND_STABLE_MS)) return false;
      if (t - this.mutAt < 80 || t - Net.lastMetaEnd < NET_APPLY_MS) return false;
      if (Net.statusKeys) {
        const blocks = res && res.view ? res.view.blocks : new Map();
        for (const key of Net.keysSince(0)) {
          const b = blocks.get(key);
          if (!(b && b.n) && !Net.metaAt.has(key)) return false;
        }
      }
      return true;
    },

    click(el, x, y) {
      this.self = true;
      try {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 }));
      } finally {
        this.self = false;
      }
    },

    drag(el, x, y, dx, dy) {
      const ev = (type, px, py, buttons) => new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: px, clientY: py, button: 0, buttons });
      this.self = true;
      try {
        el.dispatchEvent(ev('mousedown', x, y, 1));
        el.dispatchEvent(ev('mousemove', x + dx, y + dy, 1));

        el.dispatchEvent(ev('mousemove', x + dx, y + dy, 1));
        el.dispatchEvent(ev('mouseup', x + dx, y + dy, 0));
      } finally {
        this.self = false;
      }
    },

    endRound(rules, line) {
      const table = SeatInfo.table();
      const out = { wait: 'rest', newRound: true, line, round: this.round + 1, seen: this.visited };
      const side = this.side(rules);
      const cap = SeatInfo.gradeCap(rules);
      const whys = new Map();
      let any = false;
      table.zones.forEach((z, key) => { const f = this.zoneFit(key, rules, table, side, cap); if (f.ok) any = true; else whys.set(f.why, (whys.get(f.why) || 0) + 1); });
      out.sideCut = whys.get('side') || 0;

      if (this.grid && this.complete() && !any && table.zones.size) {
        out.noFit = whys.has('zone') && rules.zones.length ? 'zone' : (whys.has('grade') ? 'grade' : (whys.has('side') ? 'side' : ''));
        out.names = out.noFit === 'grade' ? [...new Set([].concat(...[...table.zones.values()].map((z) => [...z.grades.values()])))].slice(0, 8) : [...table.zones.keys()].slice(0, 8);
      }
      this.round++;
      this.pass++;
      this.relax = false;
      this.visited = 0;
      this.restUntil = Date.now() + NAV_ROUND_REST_MS;

      if (this.arrive) this.arrive = { how: 'stay', t: performance.now(), wall: Date.now(), fresh: true, done: false };
      this.saveMap();
      return out;
    },

    saveMap() {
      if (!this.place || !this.occ || !this.mapDirty) return;
      this.mapDirty = false;
      const table = SeatInfo.table();
      const zones = [];
      const round = (v) => Math.round(v * 10) / 10;
      const put = (z) => {
        if (zones.length >= 400 || typeof z.cx !== 'number' || !isFinite(z.x0)) return;
        const grades = [...z.grades.entries()].slice(0, 4).map((g) => g[0] + '=' + g[1]).join('|');
        zones.push([z.key, round(z.cx), round(z.cy), round(z.x0), round(z.y0), round(z.x1), round(z.y1), z.n, grades]);
      };
      table.zones.forEach(put);
      if (this.mem) this.mem.zones.forEach((z, key) => { if (!table.zones.has(key)) put(z); });
      const model = this.model(table);
      const front = model ? (model.kind === 'side' ? { kind: 'side', ux: model.ux, uy: model.uy } : { kind: 'point', px: round(model.px), py: round(model.py) }) : null;
      VenueStore.save(this.place, { v: 1, at: Date.now(), goods: this.goods, w: this.W, h: this.H, m: Math.round(this.m * 1000) / 1000, occ: NavMath.occPack(this.occ), front, zones });
    },

    async step(rules, res) {
      const now = Date.now();
      const t = performance.now();
      this.watchUser();
      if (this.broken) return { wait: 'broken' };
      if (now - this.userAt < NAV_USER_IDLE_MS) return { wait: 'user' };
      const md = this.mode();
      this.kind = md.kind;
      if (md.kind === 'flat') { this.arrive = null; return { wait: 'watch' }; }
      const geo = Geo.read();
      if (!geo) return { wait: 'watch' };
      this.base(geo);
      await this.prepare(geo);
      if (!Life.canAct()) return { wait: 'stopped' };

      const stamp = geo.a.toFixed(3) + '|' + geo.e.toFixed(1) + '|' + geo.f.toFixed(1);
      if (!this.still || this.still.key !== stamp) this.still = { key: stamp, since: t, from: this.still ? this.still.from : t };
      let calm = t - this.still.since >= NAV_STILL_MS;
      if (calm) this.still.from = t;
      else if (t - this.still.from > NAV_SETTLE_MS) calm = true;

      if (md.kind === 'cover') {
        const a = this.arrive;
        if (a && a.how === 'click') {

          if (t - a.t < NAV_SETTLE_MS) return { wait: 'settle' };
          this.arrive = null;
          if (++this.failMoves >= 3) { this.broken = true; return { wait: 'broken' }; }
        } else if (a) {
          this.arrive = null;
        }
        this.cur = null;
        if (!calm) return { wait: 'settle' };
        this.layout(geo, false);
        if (now < this.restUntil) return { wait: 'rest' };
        return this.go(rules, res, md, geo, '');
      }

      let a = this.arrive;
      if (a && a.how === 'fit') {
        if (t - a.t < NAV_SETTLE_MS) return { wait: 'settle' };
        this.arrive = a = null;
        this.fitDead = true;
      }
      if (a && a.how === 'click') this.failMoves = 0;
      this.layout(geo, true);
      if (a && a.how === 'drag' && !a.checked) {

        if (Math.abs(geo.view.x0 - a.from.x0) > 0.5 || Math.abs(geo.view.y0 - a.from.y0) > 0.5) {
          a.checked = true;
          this.dragFails = 0;
        } else if (t - a.t < NAV_DRAG_MS) {
          return { wait: 'settle' };
        } else {

          a.checked = true;
          a.how = 'stay';
          a.cell = undefined;
          a.done = true;
          a.view = geo.view;
          if (++this.dragFails >= 2) this.dragOk = false;
        }
      }

      const moved = !!a && a.done && !!a.view && (Math.abs(a.view.x0 - geo.view.x0) > 1 || Math.abs(a.view.y0 - geo.view.y0) > 1 || Math.abs(a.view.x1 - geo.view.x1) > 1);
      if (!a || moved) {
        this.arrive = a = { how: moved ? 'user' : 'here', t, wall: now, fresh: this.round > 0 && !this.relax, done: false };
        this.cur = null;
        this.note(res);
      }
      if (!calm) return { wait: 'settle' };
      if (now < this.restUntil) return { wait: 'rest' };
      let line = '';
      if (!a.done) {
        const j = this.judge(geo, res, a, t);
        if (!j.done) return { wait: j.wait };
        line = this.conclude(geo, res, j, a);

        if (res.need) return { replan: true, line };
      }
      if (!this.hasCover && !this.fitDead && md.fit) {

        md.fit.click();
        this.arrive = { how: 'fit', t, wall: now };
        return { moved: 'out', line };
      }
      return this.go(rules, res, md, geo, line);
    },

    go(rules, res, md, geo, line) {
      const t = performance.now();
      const now = Date.now();
      let tgt = this.choose(rules, res.need || null, geo);
      if (!tgt && rules.zones.length && !rules.zonesOnly && !this.relax) {

        this.relax = true;
        this.pass++;
        if (this.arrive) { this.arrive.done = false; this.arrive.fresh = false; }
        return { replan: true, line, relaxed: true };
      }
      if (!tgt) return this.endRound(rules, line);
      const c = tgt.c;
      const fresh = this.round > 0 && !this.relax;
      const base = { t, wall: now, cell: c.k, gridKey: this.gridKey, why: tgt.why, label: tgt.label, from: geo.view, fresh, done: false };
      if (md.kind === 'zoomed') {
        if (NavMath.covers(NavMath.seen(geo.view, this.m, geo.W, geo.H), c, 1.5)) {

          this.arrive = Object.assign(base, { how: 'stay' });
          return { wait: 'fresh', line };
        }

        if (!this.dragOk || (this.hasCover && geo.a > this.V.ppu * 1.1)) {
          if (!md.fit) { this.broken = true; return { wait: 'broken', line }; }
          md.fit.click();
          this.arrive = { how: 'fit', t, wall: now };
          return { moved: 'out', line };
        }
        const map = document.querySelector(SEL.osSeatMap);
        if (!map) { this.broken = true; return { wait: 'broken', line }; }

        this.drag(map, (geo.box.l + geo.box.r) / 2, (geo.box.t + geo.box.b) / 2, (geo.view.x0 - c.L) * geo.a, (geo.view.y0 - c.T) * geo.d);
        this.arrive = Object.assign(base, { how: 'drag' });
        this.cur = null;
        this.moves++;
        return { moved: 'in', how: 'drag', label: tgt.label, line };
      }
      const img = md.cover.querySelector('img') || md.cover;
      const r = img.getBoundingClientRect();
      if (!(r.width > 2) || !(r.height > 2)) { this.broken = true; return { wait: 'broken', line }; }

      const V = this.V;
      const ix = Math.max(0, Math.min(geo.W, NavMath.anchor(geo.e - geo.box.l, geo.a, V.ppu, Math.max(0, c.L))));
      const iy = Math.max(0, Math.min(geo.H, NavMath.anchor(geo.f - geo.box.t, geo.d, V.ppuY, Math.max(0, c.T))));
      const x = Math.max(r.left + 1, Math.min(r.right - 1, geo.e + geo.a * ix));
      const y = Math.max(r.top + 1, Math.min(r.bottom - 1, geo.f + geo.d * iy));
      this.click(img, x, y);
      this.arrive = Object.assign(base, { how: 'click' });
      this.cur = null;
      this.moves++;
      return { moved: 'in', how: 'click', label: tgt.label, line };
    },
  };

  const PricePick = {

    isBase(r) {
      return !!r && r.known === true
        && r.pgCode === 'PG002'
        && !(r.discountValue > 0) && !(r.discountSeq > 0) && !r.discountName
        && (!r.kindOfDiscount || r.kindOfDiscount === '0')
        && (!r.certify || r.certify === '0') && !r.membership && !r.hpoint
        && !r.kindOfSettle && !r.issueCode && !r.cardKind && !r.dbl
        && !r.setType
        && !/장애|유공|보훈|재관람/.test(r.priceGradeName || '')
        && r.price > 0;
    },

    wanted(s) {
      return s.settings.priceAuto === true && !!s.run.held && s.run.held.count > 0 && !s.run.priceDone && !s.priceStopped;
    },

    rows() {
      const out = [];
      document.querySelectorAll(SEL.prGroup).forEach((g, gi) => {
        g.querySelectorAll(SEL.prItem).forEach((li, ri) => {
          const input = li.querySelector(SEL.prInput);
          let plus = li.querySelector(SEL.prPlus);

          if (!plus && input) {
            const a = input.previousElementSibling;
            const b = input.nextElementSibling;
            if (a && b && a.tagName === 'BUTTON' && b.tagName === 'BUTTON') plus = b;
          }
          out.push({ gi, ri, li, input, plus });
        });
      });
      return out;
    },
    valueOf(row) {
      if (!row || !row.input) return null;
      const v = parseInt(row.input.getAttribute('aria-valuenow') || row.input.value, 10);
      return isFinite(v) ? v : null;
    },
    numberIn(el) {
      const d = textOf(el).replace(/[^0-9]/g, '');
      return d ? parseInt(d, 10) : null;
    },
    groups() {
      return [...document.querySelectorAll(SEL.prGroup)].map((g) => ({
        el: g, name: textOf(g.querySelector(SEL.prTitle)), cur: this.numberIn(g.querySelector(SEL.prCur)), max: this.numberIn(g.querySelector(SEL.prMax)),
      }));
    },
    orderButton() {
      const list = [...document.querySelectorAll(SEL.prOrder)].filter(isShown);
      return list.length === 1 ? list[0] : null;
    },

    blockedBy() {
      const a = alertEl();
      if (a) return textOf(a.querySelector(SEL.osAlertText) || a).slice(0, 80) || '안내창';
      const m = [...document.querySelectorAll(SEL.osModal + ', ' + SEL.prModal)].find(isShown);
      if (m) return textOf(m.querySelector(SEL.osModalTitle) || m.querySelector('h2, h3') || m).slice(0, 80) || '안내창';
      return '';
    },

    async stop(s, label) {
      if (!Life.canAct()) return;
      s.priceStopped = true;
      warn('가격 단계에서 멈춤: ' + label);
      if (s.settings.payFill === true) {

        s.told = '';
        BookingPage.tell('price-stop', 'nol_price_stop', label, 'act', true);
      } else {
        await BookingPage.finish(label, 'act', 'nol_price_stop', true);
      }
      if (s.sound) cue('tick', 3);
    },

    async run(s) {
      const held = s.run.held;
      const ready = await until(() => document.querySelector(SEL.prGroup) && this.orderButton(), PRICE_WAIT_MS, 50);
      if (!Life.canAct() || bookingStep() !== 'price') return;
      if (!ready) return this.stop(s, '가격 화면을 읽지 못했어요. 가격과 매수를 직접 골라 주세요');
      let block = this.blockedBy();
      if (block) return this.stop(s, `가격 단계에 안내가 떠 있어요 (${block}). 확인하고 직접 진행해 주세요`);

      let info = null;
      try {
        const r = await chrome.runtime.sendMessage({ action: 'exec-main-world', funcName: 'nolPriceInfo', args: [] });
        info = r && r.success ? r.result : null;
      } catch (e) {
        info = null;
      }
      if (!Life.canAct() || bookingStep() !== 'price') return;
      const groups = this.groups();
      let rows = this.rows();
      const aligned = info && info.ok && Array.isArray(info.groups) && info.groups.length === groups.length
        && info.groups.every((g, gi) => Array.isArray(g.rows) && g.rows.length === rows.filter((x) => x.gi === gi).length);
      if (!aligned) return this.stop(s, '가격 정보를 읽지 못했어요. 가격과 매수를 직접 골라 주세요');
      const dataOf = (row) => info.groups[row.gi].rows[row.ri];

      if (groups.some((g) => g.max === null || g.cur === null)) return this.stop(s, '가격 화면의 좌석 수를 읽지 못했어요. 직접 골라 주세요');
      const total = groups.reduce((sum, g) => sum + g.max, 0);
      if (total !== held.count) return this.stop(s, `가격 화면의 좌석 수(${total})가 잡은 좌석 수(${held.count})와 달라요. 직접 확인해 주세요`);
      const picks = [];
      for (let gi = 0; gi < groups.length; gi++) {
        const mine = rows.filter((x) => x.gi === gi);
        const base = mine.filter((x) => this.isBase(dataOf(x)));
        const label = groups[gi].name || `${gi + 1}번째 등급`;
        if (base.length === 0) return this.stop(s, `‘${label}’에서 기본 가격을 찾지 못했어요 (할인·인증 가격은 고르지 않아요). 가격을 직접 골라 주세요`);
        if (base.length > 1) return this.stop(s, `‘${label}’에 기본 가격으로 보이는 것이 여러 개예요. 가격을 직접 골라 주세요`);

        if (mine.some((x) => x !== base[0] && (this.valueOf(x) || 0) > 0)) return this.stop(s, '이미 고른 가격이 있어 그대로 뒀어요. 확인하고 직접 진행해 주세요');
        const now = this.valueOf(base[0]);
        if (now === null || !base[0].plus) return this.stop(s, '매수를 고르는 칸을 찾지 못했어요. 직접 골라 주세요');
        if (now > groups[gi].max) return this.stop(s, '고른 매수가 좌석 수보다 많아요. 직접 확인해 주세요');
        picks.push({ gi, ri: base[0].ri, need: groups[gi].max, data: dataOf(base[0]) });
      }

      for (const p of picks) {
        for (let guard = 0; guard < 8; guard++) {
          if (!Life.canAct() || bookingStep() !== 'price') return;
          const row = this.rows().find((x) => x.gi === p.gi && x.ri === p.ri);
          const now = this.valueOf(row);
          if (now === null || !row.plus) return this.stop(s, '매수를 고르는 칸이 사라졌어요. 직접 골라 주세요');
          if (now === p.need) break;
          if (now > p.need || row.plus.disabled) return this.stop(s, '매수를 더 올릴 수 없어요. 직접 확인해 주세요');
          row.plus.click();
          const after = await until(() => {
            const again = this.rows().find((x) => x.gi === p.gi && x.ri === p.ri);
            const v = this.valueOf(again);
            return (v !== null && v !== now) || this.blockedBy() ? { v } : null;
          }, 1500, 15);
          if (!Life.canAct() || bookingStep() !== 'price') return;
          block = this.blockedBy();
          if (block) return this.stop(s, `매수를 고르는 중에 안내가 떴어요 (${block}). 확인하고 직접 진행해 주세요`);
          if (!after || after.v !== now + 1) return this.stop(s, '매수가 한 장씩 오르지 않았어요. 직접 확인해 주세요');
        }
      }

      await until(() => this.groups().every((g) => g.cur === g.max), 1000, 20);
      if (!Life.canAct() || bookingStep() !== 'price') return;
      if (!this.groups().every((g) => g.cur === g.max)) return this.stop(s, '고른 매수가 좌석 수와 맞지 않아요. 직접 확인해 주세요');
      const amount = picks.reduce((sum, p) => sum + p.data.price * p.need, 0);
      const shown = this.numberIn(document.querySelector(SEL.prFooter + ' ' + SEL.prAmount));
      if (shown !== amount) return this.stop(s, `티켓 금액(${shown === null ? '?' : shown.toLocaleString()}원)이 기본 가격 합계(${amount.toLocaleString()}원)와 달라요. 직접 확인해 주세요`);
      const btn = this.orderButton();
      if (!btn || btn.disabled || textOf(btn) !== `${held.count}매 예매하기`) return this.stop(s, '‘예매하기’ 버튼이 준비되지 않았어요. 직접 확인해 주세요');
      block = this.blockedBy();
      if (block) return this.stop(s, `가격 단계에 안내가 떠 있어요 (${block}). 확인하고 직접 진행해 주세요`);

      s.run.priceDone = true;
      s.run.price = { count: held.count, amount, lines: picks.map((p) => ({ grade: groups[p.gi].name, name: p.data.priceGradeName, unit: p.data.price, n: p.need })) };
      await writeRun(s.run);
      if (!Life.canAct() || bookingStep() !== 'price') return;
      btn.click();
      const said = `기본 가격으로 ${held.count}매(${amount.toLocaleString()}원)를 맞추고 ‘예매하기’를 눌렀어요`;
      log(said);
      updateState('nol_price', said, false);
      showBanner(said, 'ok');
      const next = await until(() => (bookingStep() === 'payment' ? 'pay' : (this.blockedBy() ? 'blocked' : null)), ORDER_WAIT_MS, 30);
      if (!Life.canAct()) return;
      if (next === 'pay') { BookingPage.soon(s, 0); return; }
      if (next === 'blocked') return this.stop(s, `‘예매하기’를 눌렀더니 안내가 떴어요 (${this.blockedBy()}). 확인하고 직접 진행해 주세요`);
      return this.stop(s, '‘예매하기’를 눌렀지만 결제 화면으로 넘어가지 않았어요. 직접 확인해 주세요');
    },
  };

  const PayFill = {

    BANKS: {
      NH: ['NH농협', '농협은행', '농협', 'NH'], KB: ['KB국민', '국민'], SHINHAN: ['신한'], WOORI: ['우리'], HANA: ['하나'], IBK: ['IBK기업', '기업'],
      SC: ['SC제일', '제일'], CITY: ['씨티'], KDB: ['KDB산업', '산업'], SUHYUP: ['수협'], BUSAN: ['부산'], DAEGU: ['대구', 'iM뱅크'], KWANGJU: ['광주'],
      JEONBUK: ['전북'], JEJU: ['제주'], POST: ['우체국'], SHINHYUP: ['신협'], SAEMAEUL: ['새마을'], KBANK: ['케이뱅크', 'K뱅크'], KAKAO: ['카카오'], TOSS: ['토스'],
    },
    TAB_NAME: '무통장',

    onPage() {
      return /^\/onestop\/payment\/?$/.test(location.pathname);
    },
    wanted(s) {
      return s.settings.payFill === true && this.onPage() && !s.payStopped;
    },
    tab() {
      const list = [...document.querySelectorAll(SEL.payTab)].filter((b) => textOf(b) === this.TAB_NAME);
      return list.length === 1 ? list[0] : null;
    },
    isActive(tab) {
      return !!tab && String(tab.className || '').includes(SEL.payTabActive);
    },
    blockedBy() {
      const a = alertEl();
      if (a) return textOf(a.querySelector(SEL.osAlertText) || a).slice(0, 80) || '안내창';
      const m = [...document.querySelectorAll(SEL.osModal)].find(isShown);
      if (m) return textOf(m.querySelector(SEL.osModalTitle) || m).slice(0, 80) || '안내창';
      return '';
    },

    bankOption(options, code) {
      for (const piece of (this.BANKS[code] || [])) {
        const hit = options.filter((b) => textOf(b).includes(piece));
        if (hit.length === 1) return hit[0];
      }
      return null;
    },

    compare(s) {
      const held = s.run.held;
      if (!held || !held.count) return '';
      const lines = [...document.querySelectorAll(SEL.payTicketLine)].map((x) => textOf(x));
      const counts = [...document.querySelectorAll(SEL.payTicketCount)].map((x) => parseInt(textOf(x).replace(/[^0-9]/g, ''), 10)).filter(isFinite);
      if (!lines.length || !counts.length) return 'unknown';
      const names = (held.names || []).filter(Boolean);
      const seatsOk = names.length === held.count && names.every((n) => lines.includes(n));
      const countOk = counts.reduce((a, b) => a + b, 0) === held.count;
      let amountOk = true;
      if (s.run.price && s.run.price.amount > 0) {
        const row = document.querySelector(SEL.paySumRow);
        const shown = row ? parseInt(textOf(row).replace(/[^0-9]/g, ''), 10) : NaN;
        amountOk = shown === s.run.price.amount;
      }
      return seatsOk && countOk && amountOk ? 'same' : 'differ';
    },

    async stop(s, label) {
      if (!Life.canAct()) return;
      s.payStopped = true;
      warn('결제 화면에서 멈춤: ' + label);
      await BookingPage.finish(label, 'act', 'nol_pay_stop', true);
      if (s.sound) cue('tick', 3);
    },

    async run(s) {
      const ready = await until(() => document.querySelector(SEL.payTab) || document.querySelector(SEL.payBank), PAY_WAIT_MS, 50);
      if (!Life.canAct() || !this.onPage()) return;
      if (!ready) return this.stop(s, '결제 화면에서 결제수단을 찾지 못했어요. 직접 진행해 주세요');
      let block = this.blockedBy();
      if (block) return this.stop(s, `결제 화면에 안내가 떠 있어요 (${block}). 확인하고 직접 진행해 주세요`);

      let tab = this.tab();
      if (!tab) return this.stop(s, '이 공연은 무통장입금을 고를 수 없어요. 결제수단을 직접 골라 주세요');
      if (tab.disabled) return this.stop(s, '지금은 무통장입금으로 결제할 수 없어요. 결제수단을 직접 골라 주세요');

      const group = tab.closest(SEL.payGroup);
      if (group && !String(group.className || '').includes(SEL.payGroupOpen)) {
        const head = group.querySelector(SEL.paySummary);
        if (!head) return this.stop(s, '결제수단 묶음을 펼치지 못했어요. 직접 골라 주세요');
        head.click();

        const opened = () => { const t = this.tab(); const g = t && t.closest(SEL.payGroup); return !!g && String(g.className || '').includes(SEL.payGroupOpen); };
        await until(opened, 1500, 20);
        if (!Life.canAct() || !this.onPage()) return;
        if (!opened()) return this.stop(s, '결제수단 묶음을 펼치지 못했어요. 직접 골라 주세요');
        tab = this.tab();
        if (!tab || tab.disabled) return this.stop(s, '지금은 무통장입금으로 결제할 수 없어요. 결제수단을 직접 골라 주세요');
      }
      if (!this.isActive(tab)) {
        tab.click();
        await until(() => this.isActive(this.tab()), 1500, 20);
        if (!Life.canAct() || !this.onPage()) return;
        if (!this.isActive(this.tab())) return this.stop(s, '무통장입금이 골라지지 않았어요. 결제수단을 직접 골라 주세요');
      }

      const bankBtn = await until(() => document.querySelector(SEL.payBank), 1500, 20);
      if (!Life.canAct() || !this.onPage()) return;
      if (!bankBtn) return this.stop(s, '무통장입금은 골랐지만 은행을 고르는 칸이 없어요 (입금 가능일이 지났을 수 있어요). 직접 확인해 주세요');
      const code = String(s.settings.payBank || '');
      if (!this.BANKS[code]) return this.stop(s, '무통장입금을 골라 뒀어요. 입금 은행 · 현금영수증 · 약관 동의 · 결제하기는 직접 해 주세요');
      const box = bankBtn.parentElement;
      const options = box ? [...box.querySelectorAll('[role="list"] button')].filter((b) => b !== bankBtn && !b.disabled && textOf(b) !== '은행 선택') : [];
      const want = this.bankOption(options, code);
      if (!want) return this.stop(s, '무통장입금은 골랐지만 고르려던 은행이 목록에 없어요. 은행을 직접 골라 주세요');
      const bankName = textOf(want);
      if (textOf(bankBtn) !== bankName) {
        bankBtn.click();
        const fresh = await until(() => {
          const btn = document.querySelector(SEL.payBank);
          const list = btn && btn.parentElement ? [...btn.parentElement.querySelectorAll('[role="list"] button')].filter((b) => !b.disabled && textOf(b) === bankName) : [];
          return list.length === 1 && isShown(list[0]) ? list[0] : null;
        }, 1500, 20);
        if (!Life.canAct() || !this.onPage()) return;
        if (!fresh) return this.stop(s, '은행 목록이 열리지 않았어요. 은행을 직접 골라 주세요');
        fresh.click();
        await until(() => textOf(document.querySelector(SEL.payBank)) === bankName, 1500, 20);
        if (!Life.canAct() || !this.onPage()) return;
        if (textOf(document.querySelector(SEL.payBank)) !== bankName) return this.stop(s, '은행이 골라지지 않았어요. 은행을 직접 골라 주세요');
      }
      block = this.blockedBy();
      if (block) return this.stop(s, `결제 화면에 안내가 떴어요 (${block}). 확인하고 직접 진행해 주세요`);

      const same = this.compare(s);
      const note = same === 'same' ? ' 좌석·매수·티켓 금액은 잡은 그대로예요.' : (same === 'differ' ? ' ⚠ 좌석·매수·금액이 잡은 것과 달라 보여요. 꼭 확인해 주세요.' : '');
      s.payStopped = true;
      log('결제 화면: 무통장입금 · ' + bankName + ' 고름 (비교: ' + (same || '없음') + ')');
      await BookingPage.finish(`무통장입금 · ${bankName}을 골라 뒀어요.${note} 현금영수증 · 약관 동의 · 결제하기는 직접 해 주세요`, same === 'differ' ? 'act' : 'ok', 'nol_pay_ready', same === 'differ');
      if (s.sound) cue('go', 2);
    },
  };

  const BookingPage = {
    s: null,

    async init(armed, settings) {
      const run = await readRun(armed);
      if (!Life.canAct()) return;
      const sound = settings.playSound !== false;

      if (!run.bookingTold) {
        run.bookingTold = true;
        await writeRun(run);
        log('예매창 진입');
        updateState('nol_booking', '예매창에 들어왔어요');
        if (sound) cue('go', 2);
      }

      const wantsRound = !!settings.useRound && !!(run.pick && run.pick.playDate);
      const wantsSeat = settings.seatAssist === 'pick';
      const autoNotice = settings.autoNotice !== false;
      if (!wantsRound && !wantsSeat && !autoNotice) {
        await this.finish('예매창에 들어왔어요. 날짜·좌석·결제를 직접 진행해 주세요', 'ok');
        return;
      }

      const seatSettings = Object.assign({}, settings);
      const chosen = ['front', 'center', 'back', 'balanced'].includes(settings.seatPosition) || (settings.seatPosition === 'view' && settings.seatPosV === 2);
      if (!chosen) seatSettings.seatPosition = 'front';

      if (settings.seatZoneV !== 2) seatSettings.seatZoneOrder = 'front';
      this.s = {
        armed, run, settings, sound, wantsRound, wantsSeat, autoNotice,
        busy: false, lastTick: 0, finished: false, again: null, trail: null, missed: false,
        captchaTold: false, alertTold: '', noticeSeen: new WeakSet(), told: '',
        seatStopped: false, priceStopped: false, payStopped: false, rules: SeatRules.from(seatSettings),
        alertClicked: new WeakMap(),
        seat: {
          mine: new Set(), failed: new Map(), blank: false,
          attempts: 0, startAt: 0, lastPlanAt: 0, idle: false, dirty: true, relax: false, rowsWaitAt: 0, sideCut: 0,
          diagTold: false, partTold: false, infoFailAt: 0, notesTold: {}, taken: 0, picked: null, completeRounds: 0, pressedComplete: false, navTold: -1,
        },
      };
      if (wantsSeat) {
        Net.start();
        if (this.s.rules.autoZoom) SeatNav.watchUser();
      }
      showBanner('예매창에 들어왔어요', 'ok');
      keepArmed();
      const tick = () => { keepArmed(); this.tick(); };
      Life.setInterval(tick, 300);
      Life.observe(document.documentElement, {
        subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'disabled'],
      }, (list) => { this.touched(list); tick(); });
    },

    touched(list) {
      const s = this.s;
      if (!s) return;
      const map = document.querySelector(SEL.osSeatMap);
      let hit = !map || !list || list.length > 40;
      if (!hit) for (const m of list) if (m.target === map || map.contains(m.target)) { hit = true; break; }
      if (!hit) return;
      SeatNav.mutAt = performance.now();
      s.seat.dirty = true;
    },

    tell(key, state, label, tone, attention, quiet) {
      const s = this.s;
      if (!s || s.told === key) return false;
      s.told = key;
      updateState(state, label, !!attention, !!quiet);
      showBanner(label, tone);
      return true;
    },

    async finish(label, tone, state, attention) {
      if (this.s) this.s.finished = true;
      updateState(state || 'nol_booking_done', label, !!attention);
      showBanner(label, tone || 'ok');
      try { await chrome.storage.local.remove(['nolArmed', 'nolRun']); } catch (e) {   }
      const keep = this.s;
      setTimeout(() => {
        if (keep && keep !== this.s) return;
        Life.clearAll();
      }, 8000);
    },

    soon(s, ms) {
      s.again = Math.max(0, ms || 0);
    },

    async tick() {
      const s = this.s;
      if (!s || s.finished || pageType() !== 'booking') return;
      if (s.busy) { s.missed = true; return; }
      const since = Date.now() - s.lastTick;
      if (since < 120) {

        if (!s.trail) s.trail = setTimeout(() => { s.trail = null; if (Life.canAct()) this.tick(); }, 120 - since);
        return;
      }
      s.lastTick = Date.now();
      s.busy = true;
      s.missed = false;
      try {
        await this.step(s);
      } catch (e) {
        warn('예매창 처리 오류:', e && e.message);
      } finally {
        s.busy = false;
        const wait = s.again !== null ? s.again : (s.missed ? 30 : null);
        s.again = null;
        s.missed = false;
        if (wait !== null && !s.finished && this.s === s) {
          setTimeout(() => { if (Life.canAct() && this.s === s) { s.lastTick = 0; this.tick(); } }, wait);
        }
      }
    },

    okButton(box) {
      const root = box.closest('[class*="dialog__positioner"]') || box;
      const btns = [...root.querySelectorAll('button')].filter(isShown);
      return btns.length === 1 && textOf(btns[0]) === '확인' ? btns[0] : null;
    },

    async step(s) {
      const step = bookingStep();

      if (step === 'price') {
        if (PricePick.wanted(s)) { await PricePick.run(s); return; }
        if (s.settings.payFill === true && !s.payStopped) {

          if (!s.priceStopped && !s.run.priceDone) this.tell('price-manual', 'nol_price', '가격과 매수를 골라 주세요. 결제 화면에서 무통장입금을 골라 둘게요', 'wait', false);
          return;
        }
        await this.finish(s.seat.pressedComplete
          ? '자리를 잡고 ‘선택 완료’까지 눌렀어요. 가격과 매수부터는 직접 진행해 주세요'
          : '가격과 매수를 골라 주세요. 여기서부터는 직접 진행해 주세요', 'ok');
        if (s.sound) cue('go', s.seat.pressedComplete ? 2 : 1);
        return;
      }

      if (step === 'payment') {
        if (PayFill.wanted(s)) { await PayFill.run(s); return; }
        await this.finish(s.run.priceDone ? '기본 가격으로 ‘예매하기’까지 눌렀어요. 결제는 직접 진행해 주세요' : '결제 단계예요. 직접 진행해 주세요', 'ok');
        return;
      }
      if (step === 'auto') {
        this.tell('auto', 'nol_seat', '자동 배정 화면이에요. 좌석 수를 고르고 직접 진행해 주세요', 'wait', false);
        return;
      }

      const captcha = [...document.querySelectorAll(SEL.osCaptcha)].find(isShown);
      if (captcha) {
        if (!s.captchaTold) {
          s.captchaTold = true;
          const input = captcha.querySelector(SEL.osCaptchaInput) || document.querySelector(SEL.osCaptchaInput);
          try { if (input) input.focus(); } catch (e) {   }
          this.tell('captcha', 'nol_captcha', '보안문자를 직접 입력해 주세요', 'act', true);
          if (s.sound) cue('go', 2);
        }
        return;
      }
      if (s.captchaTold && s.told === 'captcha') s.told = '';

      const alertBox = alertEl();
      if (alertBox) {
        const text = textOf(alertBox.querySelector(SEL.osAlertText) || alertBox).slice(0, 100);
        const seatWork = step === 'seat' && s.wantsSeat && !s.run.seatDone && !s.seatStopped;

        if (seatWork && s.rules.keepTrying && TAKEN_RE.test(text)) {
          const clickedAt = s.alertClicked.get(alertBox);
          if (clickedAt === undefined) {
            const ok = this.okButton(alertBox);
            if (ok) {
              s.alertClicked.set(alertBox, Date.now());
              s.seat.taken++;
              log('사이트 안내창을 닫음: ' + text);
              updateState('nol_seat_taken', `‘${text}’ 안내를 닫고 다음 자리를 찾아요`, false, s.seat.taken > 3);
              showBanner('다른 사람이 먼저 잡은 자리예요. 다음 자리를 찾는 중이에요', 'wait');
              s.told = '';
              ok.click();
              await until(() => !alertBox.isConnected || !isShown(alertBox), 800, 15);
              s.seat.dirty = true;
              this.soon(s, 0);
              return;
            }
          } else if (Date.now() - clickedAt < 1500) {
            this.soon(s, 60);
            return;
          }
        }
        if (text && s.alertTold !== text) {
          s.alertTold = text;
          s.told = '';
          this.tell('alert:' + text, 'nol_booking_alert', `사이트 안내: ${text}`, 'act', true);
          if (s.sound) cue('tick', 3);
        }

        if (seatWork && s.rules.keepTrying && !TAKEN_RE.test(text)) s.seatStopped = true;
        return;
      }
      s.alertTold = '';

      const modal = [...document.querySelectorAll(SEL.osModal)].find(isShown);
      if (modal) {
        const title = textOf(modal.querySelector(SEL.osModalTitle));
        const btn = [...modal.querySelectorAll(SEL.osModalFooterBtn)].find((b) => isShown(b) && !b.disabled);
        if (s.autoNotice && title === NOTICE_TITLE && btn && textOf(btn) === NOTICE_BUTTON) {
          if (!s.noticeSeen.has(modal)) {
            s.noticeSeen.add(modal);
            log('"예매 안내" 창 확인');
            updateState('nol_notice', '‘예매 안내’ 창을 확인했어요');
            btn.click();
          }
          return;
        }
        this.tell('modal:' + title, 'nol_booking_modal', `${title || '안내'} 창을 확인해 주세요`, 'act', true);
        return;
      }
      if (/^modal:/.test(s.told)) s.told = '';

      if (step === 'schedule') {
        if (!s.wantsRound) {
          this.tell('schedule-manual', 'nol_schedule', '날짜와 회차를 골라 주세요', 'wait', false);
          return;
        }
        if (s.run.scheduleDone || s.run.scheduleFailed) return;
        updateState('nol_schedule', `일정을 고르는 중이에요 (${s.run.pick.label})`);
        const result = await SchedulePick.run(s.run.pick);
        if (result === 'wait' || result === 'stopped') return;
        if (result.next) {

          s.run.scheduleDone = true;
          await writeRun(s.run);
          if (!Life.canAct()) return;
          result.next.click();
          log('일정 선택 완료: ' + s.run.pick.label);
          this.tell('schedule-done', 'nol_schedule_done', `${s.run.pick.label} 회차를 골랐어요`, 'ok', false);
          return;
        }
        s.run.scheduleFailed = true;
        await writeRun(s.run);
        warn('일정 선택 실패: ' + result.error);
        this.tell('schedule-failed', 'nol_schedule_failed', `${result.error}. 날짜와 회차를 직접 골라 주세요`, 'act', true);
        if (s.sound) cue('tick', 3);
        return;
      }

      if (step === 'seat') await this.seatStep(s);
    },

    seatStop(s, key, label) {
      s.seatStopped = true;
      this.tell(key, 'nol_seat_failed', label, 'act', true);
      if (s.sound) cue('tick', 3);
    },

    async seatStep(s) {
      if (!s.wantsSeat) {
        this.tell('seat-manual', 'nol_seat', '좌석을 골라 주세요', 'wait', false);
        return;
      }
      if (s.run.seatDone || s.seatStopped) return;
      const rules = s.rules;
      const st = s.seat;
      const count = rules.count;
      const what = count >= 2 && rules.adjacentOnly ? `붙은 자리 ${count}석` : `${count}석`;
      const now = Date.now();
      if (!st.startAt) st.startAt = now;

      if (now - st.startAt > SEAT_LIMIT_MS) {
        this.seatStop(s, 'seat-timeout', '10분 동안 자리를 잡지 못했어요. 직접 골라 주세요');
        return;
      }

      if (now - st.lastPlanAt < (st.idle && !st.dirty ? 1000 : 40)) return;
      st.lastPlanAt = now;
      st.dirty = false;
      st.idle = false;

      try { st.blank = !!(JSON.parse(sessionStorage.getItem('interpark/context') || '{}') || {}).isBlankSeat; } catch (e) { st.blank = false; }

      st.relax = SeatNav.relax;
      const res = await SeatPick.plan(rules, st);
      if (res.status === 'stopped') return;
      SeatNav.note(res);

      if (res.status === 'noinfo' && res.transient) {
        if (!st.infoFailAt) st.infoFailAt = Date.now();
        if (Date.now() - st.infoFailAt < 10000) { st.dirty = true; this.soon(s, 120); return; }
      }
      if (res.status !== 'noinfo') st.infoFailAt = 0;

      if (res.diag && (!st.diagTold || (res.read < res.total && !st.partTold))) {
        st.diagTold = true;
        if (res.read < res.total) st.partTold = true;
        log('좌석 정보: ' + res.diag);
        updateState('nol_seat_info', res.diag, false);
      }

      if (res.cap && st.notesTold.cap !== res.cap) {
        st.notesTold.cap = res.cap;
        updateState('nol_seat_order', `등급: ${res.cap}까지만 봐요 (그 아래 등급으로는 내려가지 않아요)`, false);
      }
      if (res.side === 'on' && st.notesTold.side !== 'on') {
        st.notesTold.side = 'on';
        updateState('nol_seat_order', '양옆 구역: 무대 쪽을 추정해서, 가로로 바깥쪽에 있는 구역은 빼고 찾아요', false);
      }
      if (res.status === 'noinfo') {

        this.seatStop(s, 'seat-noinfo', '좌석 이름을 읽지 못해 조건대로 고를 수 없어요. 직접 골라 주세요');
        return;
      }
      if (res.status === 'user') {
        s.run.seatDone = true;
        await writeRun(s.run);
        if (res.mixed) this.tell('seat-user-mixed', 'nol_seat', '직접 고른 좌석이 섞여 있어 ‘선택 완료’는 누르지 않았어요. 확인하고 직접 눌러 주세요', 'act', true);
        else this.tell('seat-user', 'nol_seat', '이미 고른 좌석이 있어 그대로 둘게요', 'ok', false);
        return;
      }
      if (res.status === 'held') {
        SeatNav.arrived();
        await this.afterHeld(s, res.seats);
        return;
      }
      if (res.status === 'partial') {

        for (const seat of res.seats) {
          if (!(await SeatPick.release(seat))) { this.seatStop(s, 'seat-failed', '좌석 선택이 꼬였어요. ‘선택 좌석’을 확인하고 직접 골라 주세요'); return; }
          st.mine.delete(seat.id);
        }
        this.soon(s, 0);
        return;
      }

      const watch = () => {
        if (st.sideCut > 0) this.tell('seat-watch-side', 'nol_seat_watch', `가운데 쪽 구역에 ${what}이 아직 없어요 (양옆 구역은 설정대로 보지 않아요). 나오면 바로 잡을게요`, 'wait', false);
        else this.tell('seat-watch', 'nol_seat_watch', `${rules.named ? '조건에 맞는 ' : ''}${what}이 나오길 기다리는 중이에요. 나오면 바로 잡을게요`, 'wait', false);
      };
      if (res.status === 'empty' || res.status === 'zone' || res.status === 'none') {

        let nav = null;
        const mayMove = rules.autoZoom && (rules.keepTrying || SeatNav.round < 1);
        if (mayMove) {
          nav = await SeatNav.step(rules, res);
          if (nav.wait === 'stopped') return;

          if (nav.line) { log(nav.line); updateState('nol_seat_nav', nav.line, false, SeatNav.round > 0 && !nav.newRound); }
          if (nav.replan) { st.dirty = true; this.soon(s, 0); return; }
          if (nav.moved) {
            if (nav.moved === 'in') {
              const where = nav.label ? `‘${nav.label}’ 쪽을` : '좌석도를';

              const quiet = st.navTold === SeatNav.round;
              st.navTold = SeatNav.round;
              s.told = '';
              this.tell('seat-zoom:' + SeatNav.moves, 'nol_seat_zoom', `${where} 확대해서 자리를 찾는 중이에요`, 'info', false, quiet);
            }
            this.soon(s, 60);
            return;
          }
          if (nav.wait === 'settle' || nav.wait === 'status') { this.soon(s, 60); return; }
          if (nav.wait === 'fresh') { this.soon(s, 250); return; }
        }
        st.idle = true;
        if (nav && nav.wait === 'user') {
          this.tell('seat-nav-user', 'nol_seat', '좌석도를 움직이는 동안에는 기다릴게요', 'wait', false, true);
          return;
        }
        if (nav && nav.wait === 'broken') {
          this.tell('seat-nav-broken', 'nol_seat', '자동으로 확대하지 못했어요. 원하는 구역을 눌러 주세요', 'act', true);
          return;
        }
        if (nav && nav.newRound) {

          updateState('nol_seat_nav', `좌석도를 ${nav.round}바퀴 다 봤어요 (화면 ${nav.seen}곳) · 맞는 자리가 아직 없어요`, false, nav.round > 5);
          st.sideCut = nav.sideCut || 0;
          if (st.notesTold.side !== 'on' && (res.side === 'nofront' || res.side === 'around') && st.notesTold.side !== res.side) {
            st.notesTold.side = res.side;
            updateState('nol_seat_order', res.side === 'around' ? '양옆 구역: 객석이 무대를 둘러 있어 빼지 않았어요' : '양옆 구역: 앞 방향을 알 수 없어 빼지 않았어요', false);
          }
          if (nav.noFit && st.notesTold.noFit !== nav.noFit) {
            st.notesTold.noFit = nav.noFit;
            const seen = (nav.names || []).join(', ');
            const label = nav.noFit === 'zone' ? `‘${rules.zones.join(', ')}’ 구역을 좌석도에서 찾지 못했어요${seen ? ` (읽은 구역: ${seen})` : ''}. 구역 이름을 확인해 주세요`
              : nav.noFit === 'grade' ? `설정한 등급의 좌석을 좌석도에서 찾지 못했어요${seen ? ` (읽은 등급: ${seen})` : ''}. 등급 설정을 확인해 주세요`
                : '양옆 구역을 빼고 나니 볼 구역이 없어요. 양옆도 보려면 ‘양옆 구역’을 ‘안 뺌’으로 바꿔 주세요';
            s.told = '';
            this.tell('seat-nofit:' + nav.noFit, 'nol_seat_watch', label, 'act', true);
            if (s.sound) cue('tick', 2);
            return;
          }
        }
        if (nav && nav.wait === 'rest' && rules.keepTrying) {
          if (/^seat-nofit:/.test(s.told)) return;
          watch();
          return;
        }
        if (res.status === 'empty') {
          this.tell('seat-empty', 'nol_seat', '구역을 눌러 좌석이 보이게 해 주세요. 보이는 곳에서 자리를 골라 둘게요', 'wait', false);
          return;
        }
        if (res.status === 'zone') {
          this.tell('seat-zone', 'nol_seat', `‘${rules.zones.join(', ')}’ 좌석이 화면에 없어요. 그 구역을 눌러 주세요`, 'wait', false);
          return;
        }
        if (rules.keepTrying) {
          watch();
          return;
        }
        this.tell('seat-none', 'nol_seat_none', `이 화면에는 ${rules.named ? '조건에 맞는 ' : ''}${what}이 없어요. 다른 구역을 눌러 보세요`, 'wait', false);
        return;
      }

      if (rules.frontRows > 0 && !SeatNav.drawn(res)) {
        if (!st.rowsWaitAt) st.rowsWaitAt = Date.now();
        if (Date.now() - st.rowsWaitAt < NAV_SETTLE_MS) { st.dirty = true; this.soon(s, 60); return; }
      }
      st.rowsWaitAt = 0;
      SeatNav.arrived();

      const notes = res.notes || {};
      if (notes.grade && st.notesTold.grade !== notes.grade) {
        st.notesTold.grade = notes.grade;
        updateState('nol_seat_order', notes.grade === 'noprice' ? '등급 순서: 가격을 읽지 못해 적은 순서대로 골라요'
          : `등급 순서: 읽은 가격으로 ${notes.grade === 'high' ? '비싼' : '싼'} 등급 먼저`, false);
      }
      if (notes.zone && st.notesTold.zone !== notes.zone) {
        st.notesTold.zone = notes.zone;
        const z = notes.zone;
        const label = z === 'none' ? '구역 순서: 앞뒤를 가릴 근거를 읽지 못해 사이트 순서대로 골라요'
          : z === 'floor' ? '구역 순서: 낮은 층 먼저 (층 이름 기준)'
            : `구역 순서: ${/^floor/.test(z) ? '낮은 층 먼저, 그다음 ' : ''}줄 번호가 작아지는 쪽을 무대 쪽으로 보고 가까운 구역 먼저 (추정)`;
        updateState('nol_seat_order', label, false);
      }

      st.attempts++;
      st.picked = { lonely: res.lonely, scattered: res.scattered, names: res.names || [] };
      const out = await SeatPick.take(res.group, st, rules.autoComplete);
      if (out.status === 'stopped') return;
      st.dirty = true;
      if (out.status === 'held') {
        await this.afterHeld(s, res.group.seats);
        return;
      }
      if (out.status === 'stuck') {
        this.seatStop(s, 'seat-failed', '좌석 선택이 꼬였어요. ‘선택 좌석’을 확인하고 직접 골라 주세요');
        return;
      }

      if (!rules.keepTrying && st.attempts >= SEAT_MAX_ATTEMPTS) {
        this.seatStop(s, 'seat-failed', '자리를 잡지 못했어요. 직접 골라 주세요');
        return;
      }
      s.told = '';
      this.tell('seat-retry:' + st.attempts, 'nol_seat', '그 자리는 잡히지 않았어요. 다른 자리를 찾는 중이에요', 'wait', false, st.attempts > 3);
      this.soon(s, 0);
    },

    async afterHeld(s, seats) {
      const rules = s.rules;
      const st = s.seat;
      SeatNav.saveMap();
      const count = rules.count;
      const what = count >= 2 && rules.adjacentOnly ? `붙은 자리 ${count}석` : `${count}석`;
      const picked = st.picked || { lonely: false, scattered: false, names: seats.map((x) => SeatRules.nameOf(x.info)).filter(Boolean) };
      const kind = picked.scattered ? `떨어진 자리 ${count}석` : what;
      const names = picked.names || [];
      const where = names.length ? ` (${names[0]}${names.length > 1 ? ` 외 ${names.length - 1}석` : ''})` : '';
      const note = picked.lonely ? ' (옆에 한 자리가 홀로 남아요. 사이트가 막으면 다른 자리를 골라 주세요)' : '';
      const handOver = async (why) => {
        s.run.seatDone = true;
        await writeRun(s.run);
        this.tell('seat-picked', 'nol_seat_picked', `${kind}을 골라 뒀어요${where}. ${why}${note}`, 'act', true);
        if (s.sound) cue('go', 2);
      };
      if (!rules.autoComplete) { await handOver('확인하고 ‘선택 완료’를 눌러 주세요'); return; }
      if (++st.completeRounds > 3) { await handOver('‘선택 완료’를 직접 눌러 주세요'); return; }

      s.run.held = { count, names: seats.map((x) => SeatRules.nameOf(x.info)).filter(Boolean) };
      await writeRun(s.run);
      if (!Life.canAct()) return;
      const r = await this.complete(s, seats, where);
      if (r === 'stopped' || r === 'done' || r === 'blocked') { if (r === 'done') this.soon(s, 0); return; }
      if (r === 'alert' || r === 'lost') { st.dirty = true; this.soon(s, 0); return; }
      if (r === 'mixed') {
        s.run.seatDone = true;
        await writeRun(s.run);
        this.tell('seat-user-mixed', 'nol_seat', '직접 고른 좌석이 섞여 있어 ‘선택 완료’는 누르지 않았어요. 확인하고 직접 눌러 주세요', 'act', true);
        return;
      }

      await handOver('‘선택 완료’를 직접 눌러 주세요');
    },

    async complete(s, seats, where) {
      const st = s.seat;
      const want = s.rules.count;
      const held = () => seats.every((x) => SeatPick.isSelected(x));
      const startAt = Date.now();
      let presses = 0;
      let silent = 0;
      for (;;) {
        if (!Life.canAct()) return 'stopped';
        if (bookingStep() === 'price') return 'done';
        if (alertEl()) return 'alert';
        if (!held()) return 'lost';
        if ([...document.querySelectorAll(SEL.osModal)].some(isShown) || [...document.querySelectorAll(SEL.osCaptcha)].some(isShown)) return 'blocked';
        const n = SeatPanel.count();
        if (n === null) return 'nopanel';
        if (n > want) return 'mixed';
        if (n < want) {
          if (Date.now() - startAt > 1500) return 'nopanel';
          await sleep(40);
          continue;
        }
        const btn = SeatPanel.button();
        if (!btn) return 'nobutton';
        if (btn.disabled) {
          if (Date.now() - startAt > (presses ? 10000 : 4000)) return 'disabled';
          await sleep(40);
          continue;
        }
        if (presses >= COMPLETE_MAX_PRESSES) return 'giveup';
        const before = new Set(SeatPanel.busyToasts());
        const t0 = performance.now();
        btn.click();
        presses++;
        if (!st.pressedComplete) {
          st.pressedComplete = true;
          log('"선택 완료" 누름' + where);
          updateState('nol_seat_complete', `자리를 잡았어요${where}. ‘선택 완료’를 눌렀어요`, false);
          showBanner(`자리를 잡았어요${where}. ‘선택 완료’를 눌렀어요`, 'ok');
        }
        const r = await until(() => {
          if (bookingStep() === 'price') return 'done';
          if (alertEl()) return 'alert';
          if (!held()) return 'lost';
          if (SeatPanel.busyToasts().some((t) => !before.has(t))) return 'busy';
          return null;
        }, COMPLETE_WAIT_MS, 15);
        if (r === 'busy') {

          await until(() => Net.doneSince(t0) || alertEl() || !held(), 150, 15);
          if (Net.doneSince(t0)) await sleep(40);
          continue;
        }
        if (r) continue;
        if (++silent >= 2) return 'silent';
      }
    },
  };

  const ErrorPage = {
    init(armed, settings) {
      const text = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      warn('오류 화면: ' + text);
      updateState('nol_error', '사이트가 오류 화면을 보여 줬어요. 상품 페이지에서 다시 시도해 주세요' + (text ? ` (${text})` : ''), true);
      showBanner('사이트가 오류 화면을 보여 줬어요. 상품 페이지로 돌아가 예매하기를 다시 눌러 주세요', 'act');
      if (settings.playSound !== false) cue('tick', 3);
    },
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'nol-collect-page-data') {
      const checks = {
        productPanel: SEL.aside,
        gateButton: SEL.gateBookingBtn,
        scheduleDays: SEL.osDayBtn,
        scheduleRounds: SEL.osRoundBtn,
        seatMap: SEL.osSeatMap,
        seats: SEL.osSeat,
        priceGroups: SEL.prGroup,
        priceOrderButton: SEL.prOrder,
        captchaDialog: SEL.osCaptcha,
        queueRank: SEL.waitMyRank,
      };
      const selectorHealth = {};
      for (const [name, selector] of Object.entries(checks)) {
        try { selectorHealth[name] = document.querySelectorAll(selector).length; }
        catch (e) { selectorHealth[name] = -1; }
      }
      sendResponse({ success: true, data: {
        platform: 'NOL 티켓', url: location.href, title: document.title,
        pageType: pageType(), selectorHealth,
      } });
      return;
    }

    if (msg.action === 'nol-preflight') {
      (async () => {
        if (pageType() !== 'product') { sendResponse({ success: true, data: { pageType: pageType() } }); return; }
        const settings = await loadSettings();
        sendResponse({ success: true, data: await ProductPage.preflight(settings || {}) });
      })();
      return true;
    }

    if (msg.action === 'nol-go') {
      (async () => {
        if (pageType() !== 'product') { sendResponse({ success: false, error: 'not a product page' }); return; }
        Life.stopped = false;
        sendResponse(await ProductPage.go({ call: !!msg.call }));
      })();
      return true;
    }

    if (msg.action === 'nol-call') {
      (async () => {
        const type = pageType();
        if (type === 'product') {
          Life.stopped = false;
          sendResponse(await ProductPage.go({ call: true }));
        } else if (type === 'gate') {
          sendResponse(await GatePage.recall('timer'));
        } else if (type === 'waiting' || type === 'booking') {
          sendResponse({ success: true, skipped: 'already-in' });
        } else {
          sendResponse({ success: false, skipped: 'wrong-page', pageType: type });
        }
      })();
      return true;
    }

    if (msg.action === 'nol-stop-flow') {
      Life.stopFlow();
      sendResponse({ success: true });
      return;
    }
  });

  let running = false;
  let lastPath = location.pathname;

  async function init() {
    if (running) return;
    running = true;
    lastPath = location.pathname;
    try {
      const type = pageType();
      if (type === 'other' || type === 'product') return;
      if (Life.stopped) return;

      const settings = await loadSettings();
      if (!settings) return;
      if (!memberOk) {
        log('로그인이 필요해요 → 아무것도 하지 않음');
        return;
      }
      const armed = await readArmed();
      if (!armed) {
        log('시작되지 않은 상태 → 아무것도 하지 않음');
        return;
      }
      if (!Life.canAct()) return;

      if (type === 'gate') await GatePage.init(armed, settings);
      else if (type === 'waiting') WaitingPage.init(armed, settings);
      else if (type === 'booking') await BookingPage.init(armed, settings);
      else if (type === 'error') ErrorPage.init(armed, settings);
    } catch (e) {
      warn('오류:', e && e.message);
    } finally {
      running = false;
    }
  }

  const pathWatcher = setInterval(() => {
    if (!Life.alive()) { clearInterval(pathWatcher); return; }
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    if (Life.stopped) return;

    if (pageType() === 'booking' && BookingPage.s) return;
    Life.clearAll();
    GatePage.s = null;
    BookingPage.s = null;
    init();
  }, 300);

  init();
})();
