

(function () {
  'use strict';

  const PREFIX = '[티켓링크]';
  const log = (...a) => console.log(PREFIX, ...a);
  const warn = (...a) => console.warn(PREFIX, ...a);

  const SEL = {

    reserveSection: 'section.section_product_reserve',
    reserveBox: '.product_detail_reserve',
    reserveNotice: '.product_reserve_notice',
    reserveBtnArea: '.product_reserve_btnarea',
    reserveBtn: '.product_reserve_btnarea a.common_btn.btn_primary',
    reserveBtnDisabled: '.plan_sale, [aria-disabled="true"]',
    globalBookingBtn: '.product_reserve_btnarea a.btn_ghost',

    productDateBox: '.product_reserve_date',
    productDay: '.product_reserve_date .react-datepicker__day',
    productTimeBox: '.product_reserve_time',
    productTimeList: '.product_time_list',
    productTimeBtn: '.product_time_list .product_time_btn',

    schedCalendar: '#calendar',
    schedDateCell: 'td.calendar-date',
    schedRoundList: '#roundSelect',
    schedRoundItem: '#roundSelect > li',
    schedRoundLink: '#roundSelect > li > a',
    schedNextBtn: 'a.btn.btn_full[href*="reserveNext"]',

    schedWaitBtn: '.reserve_wait',

    schedNoticeModal: '#noticeModalDiv',
    schedNoticeText: '#noticeModalContent',
    schedNoticeClose: '#noticeModalClose',

    captchaArea: '.area_captcha',
    captchaCanvas: '#captcha_canvas',
    captchaInput: '#ipt_captcha',
    captchaRefresh: '.area_captcha .btn_refresh',
    captchaSubmit: '.area_captcha button[type="submit"], .area_captcha .bx_btn .btn_full',
    captchaError: '.area_captcha .txt_error',
    captchaErrorBox: '.area_captcha .bx_input_txt',

    gradeList: '#select_seat_grade',
    gradeItem: '#select_seat_grade > li[id^="seat_grade_"]',
    gradeLink: ':scope > a',
    gradeName: '.seat_grade',
    gradePrice: '.seat_price',
    gradeSoldOutClass: 'zero',
    gradeSelectedClass: 'select',

    gradeAutoBtn: '.btn_area a[ng-click*="AUTO_SELECT"]',
    gradeSelfBtn: '.btn_area a[ng-click*="SELF_SELECT"]',

    seatAutoRadio: '#seat_select_auto',
    seatManualRadio: '#seat_select_passive',

    autoPopup: '.layer.select_count_auto',
    autoCount: '.select_count_input a.selt',
    autoPlus: '.select_count_input .btn_plus',
    autoNext: '.select_count_btn a.btn_full',

    zoneItem: 'li[id^="seat_zone_"]',
    zoneItemPrefix: 'seat_zone_',
    planNext: '.reserve_btn a[ng-click="right.next()"]',
    planNextOnClass: 'btn_full',

    seatRefresh: 'a[ng-click="select.clearGradeAndBlock()"]',
    planRefresh: '#btn_refresh',
    autoClose: '.box_top a.close',
    countdown: '#nfCountdown',

    queue: '#NetFunnel_Skin_Top, #NetFunnel_Loading_Popup, .ly_error_wait',
    queueCount: '#NetFunnel_Loading_Popup_Count',
  };

  const CAPTCHA_LEN = 5;

  const TEXT = {

    reserve: ['예매하기', '바로예매', '예매신청'],
    disabled: ['판매예정', '판매 예정', '매진', 'SOLD OUT', '예매마감', '예매 마감', '공연종료'],

    decoy: [
      '예매확인', '예매취소', '예매/취소', '예매내역', '예매권',
      '예매확인/취소', '취소내역', '마이페이지', '고객센터',
      '예매/취소안내', '예매수수료', '예매취소조건',
      'GLOBALBOOKING', 'GLOBAL BOOKING', '글로벌예매',
    ],
  };

  function isDecoy(text) {
    const t = (text || '').replace(/\s+/g, '').toLowerCase();
    return TEXT.decoy.some((d) => t.includes(d.replace(/\s+/g, '').toLowerCase()));
  }

  const Life = {
    dead: false,
    stopped: false,
    intervals: new Set(),
    flowIntervals: new Set(),

    alive() {
      if (this.dead) return false;
      let ok = false;
      try { ok = !!(chrome.runtime && chrome.runtime.id); } catch (e) { ok = false; }
      if (!ok) this.shutdown();
      return ok;
    },

    canAct() {
      return !this.stopped && this.alive();
    },

    setInterval(fn, ms, opts) {
      const flow = !!(opts && opts.flow);
      const id = setInterval(() => {
        if (!this.alive()) return;
        if (flow && this.stopped) return;
        fn();
      }, ms);
      this.intervals.add(id);
      if (flow) this.flowIntervals.add(id);
      return id;
    },

    clearInterval(id) {
      clearInterval(id);
      this.intervals.delete(id);
      this.flowIntervals.delete(id);
    },

    clearOverlays() {
      ['__tl_banner__', '__tl_ocr__'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.remove();
      });
    },

    stopFlow() {
      this.stopped = true;
      for (const id of this.flowIntervals) {
        clearInterval(id);
        this.intervals.delete(id);
      }
      this.flowIntervals.clear();
      this.clearOverlays();
      console.log('[티켓링크] 정지 요청 → 진행 중인 자동화를 멈춤');
    },

    resumeFlow() {
      this.stopped = false;
    },

    shutdown() {
      if (this.dead) return;
      this.dead = true;
      for (const id of this.intervals) clearInterval(id);
      this.intervals.clear();
      this.flowIntervals.clear();
      this.clearOverlays();
      console.log('[티켓링크] 확장 프로그램이 꺼졌거나 새로고침됨 → 이 탭의 자동화를 모두 멈춤');
    },
  };

  Life.setInterval(() => {}, 1000);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function safeReload() {
    if (!Life.canAct()) return false;
    location.reload();
    return true;
  }

  function getPageType() {
    const p = location.pathname;
    if (/\/reserve\/plan\/schedule\//.test(p)) return 'reserve';
    if (/\/reserve\/key\//.test(p)) return 'paying';
    if (/\/reserve\/product\//.test(p)) return 'schedule';
    if (/^\/error\//.test(p)) return 'error';
    if (/\/product\/\d+/.test(p)) return 'product';
    return 'other';
  }

  async function readArmed() {
    if (!Life.alive()) return null;
    try {
      const { tlArmed } = await chrome.storage.local.get('tlArmed');
      if (!tlArmed || !tlArmed.until) return null;
      if (Date.now() > tlArmed.until) return null;

      const here = getProductId();
      if (tlArmed.productId && here && String(tlArmed.productId) !== String(here)) {
        return null;
      }
      return tlArmed;
    } catch (e) {
      return null;
    }
  }

  function getProductId() {
    const m = location.pathname.match(/\/(?:reserve\/)?product\/(\d+)/);
    return m ? m[1] : null;
  }

  function getScheduleId() {

    const path = location.pathname.match(/\/reserve\/plan\/schedule\/(\d+)/);
    if (path) return path[1];
    const q = location.search.match(/[?&]scheduleId=(\d+)/);
    return q ? q[1] : null;
  }

  const isMobile = () => location.hostname.startsWith('m.');

  function isVisible(el) {
    if (!el) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isEnabled(el) {
    if (!el) return false;
    if (el.disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    if (el.classList.contains('plan_sale')) return false;
    if (el.classList.contains('is-disabled') || el.classList.contains('disabled')) return false;
    const t = (el.textContent || '').replace(/\s+/g, '');
    if (TEXT.disabled.some((d) => t.includes(d.replace(/\s+/g, '')))) return false;
    return true;
  }

  function visibleText(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.blind, .sr-only, .screen_out').forEach((n) => n.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function findByText(keywords, opts) {
    opts = opts || {};
    const root = opts.root || document;
    const nodes = root.querySelectorAll(
      'button, a, [role="button"], input[type="button"], input[type="submit"], li[onclick], div[onclick]'
    );
    const want = keywords.map((k) => k.replace(/\s+/g, '').toLowerCase());

    let exact = null;
    let partial = null;

    for (const el of nodes) {
      if (opts.requireVisible !== false && !isVisible(el)) continue;
      if (opts.requireEnabled !== false && !isEnabled(el)) continue;

      const raw = visibleText(el);
      if (!raw) continue;
      if (opts.allowDecoy !== true && isDecoy(raw)) continue;

      const txt = raw.replace(/\s+/g, '').toLowerCase();
      if (want.some((w) => txt === w)) { exact = el; break; }
      if (!partial && want.some((w) => txt.includes(w))) partial = el;
    }

    return exact || partial;
  }

  function realClick(el) {
    if (!el) return false;

    if (!Life.canAct()) return false;
    try {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    } catch (e) {   }
    const opts = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
    } catch (e) {   }
    el.click();
    return true;
  }

  function waitFor(fn, timeout, interval) {
    timeout = timeout || 10000;
    interval = interval || 150;
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        if (!Life.canAct()) return resolve(null);
        let v = null;
        try { v = fn(); } catch (e) { v = null; }
        if (v) return resolve(v);
        if (Date.now() - start > timeout) return resolve(null);
        setTimeout(tick, interval);
      };
      tick();
    });
  }

  let memberOk = false;

  async function loadSettings() {
    if (!Life.alive()) return null;
    try {
      const { tlSettings, auth } = await chrome.storage.local.get(['tlSettings', 'auth']);
      memberOk = TMGate.ok(auth);
      return tlSettings || {};
    } catch (e) {
      warn('설정 로드 실패:', e.message);
      return Life.alive() ? {} : null;
    }
  }

  function updateState(state, label, isError) {
    try {
      chrome.runtime.sendMessage({
        action: 'tl-flow-status-update',
        state,
        stateLabel: label || state,
        isError: !!isError,
      }).catch(() => {});
    } catch (e) {   }
  }

  function sendLog(text, type) {
    try {
      chrome.runtime.sendMessage({
        action: 'log', platform: 'ticketlink', text, type: type || '',
      }).catch(() => {});
    } catch (e) {   }
  }

  function playAlert(times) {
    times = times || 3;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < times; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.28);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.28 + 0.22);
        osc.start(ctx.currentTime + i * 0.28);
        osc.stop(ctx.currentTime + i * 0.28 + 0.24);
      }
    } catch (e) {   }
  }

  function showBanner(text, color) {
    const id = '__tl_banner__';
    document.getElementById(id)?.remove();
    const d = document.createElement('div');
    d.id = id;
    d.setAttribute('role', 'status');
    d.textContent = text;

    const urgent = color === '#dc2626';
    const dot = { '#f59e0b': '#fe9800', '#16a34a': '#03b26c' }[color] || '#3182f6';
    d.style.cssText = [
      'position:fixed', 'top:12px', 'left:50%', 'transform:translateX(-50%)', 'z-index:2147483647',
      'box-sizing:border-box', 'max-width:calc(100vw - 24px)', 'width:max-content',
      `padding:${urgent ? '16px 22px' : '12px 18px 12px 34px'}`,
      'border-radius:16px',
      `background:${urgent ? '#3182f6' : `radial-gradient(circle at 18px 50%, ${dot} 4px, transparent 4.5px), #333d4b`}`, 'color:#fff',
      `font:600 ${urgent ? '17px/25.5px' : '15px/22.5px'} -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",Pretendard,"Noto Sans KR","Malgun Gothic",sans-serif`,
      'text-align:center', 'word-break:keep-all',
      'box-shadow:0 8px 24px rgba(0,0,0,.2)',

      'pointer-events:none',
      'user-select:none',
    ].join(';');
    (document.body || document.documentElement).appendChild(d);
  }

  if (window.RD) {
    RD.onMiss((m) => showBanner('⚠️ 티켓링크 화면이 바뀐 것 같아요. 선택자 점검이 필요해요 (' + m.name + ')', '#f59e0b'));
    RD.installAutoWatch([
      { name: '상품 페이지', match: /ticketlink\.co\.kr\/product\//, after: 4000,
        landmarks: [{ name: '예매 영역', sel: [SEL.reserveSection, SEL.reserveBox] }] },
      { name: '회차 선택 페이지', match: /\/reserve\/product\/[^/]+\/schedule/, after: 4000,
        landmarks: [{ name: '달력', sel: SEL.schedCalendar }] },
    ]);
    window.__tlHealth = function () {
      const url = location.href;
      let group = '상품 페이지';
      let lms = [{ name: '예매 영역', sel: [SEL.reserveSection, SEL.reserveBox] }, { name: '예매 버튼', sel: SEL.reserveBtn, optional: true }];
      if (/\/reserve\/plan\/schedule\//.test(url)) { group = '좌석 페이지'; lms = [{ name: '보안문자/등급목록', sel: [SEL.captchaArea, SEL.gradeList] }]; }
      else if (/\/reserve\/product\/[^/]+\/schedule/.test(url)) { group = '회차 선택'; lms = [{ name: '달력', sel: SEL.schedCalendar }]; }
      const res = RD.watch(group, lms, {});
      console.log('[티켓링크] 화면 점검:', res.ok ? '정상' : '빠진 것 → ' + res.missing.join(', '));
      return res;
    };
  }

  const ProductPage = {
    async init(settings, armed) {
      const productId = getProductId();
      log('상품 페이지:', productId);
      updateState('tl_product_loaded', '상품 페이지를 불러왔어요');

      if (armed && armed.mode === 'direct') {
        log('자동 호출 방식 → 상품 페이지에서는 아무것도 하지 않음');
        return;
      }

      const autoEnter = (armed && armed.force) ? true : settings.autoEnter !== false;
      await this.watchAndEnter({ ...settings, autoEnter, __armedAt: armed && armed.at });
    },

    readButton() {

      let btn = window.RD
        ? RD.pick([SEL.reserveBtn, { css: SEL.reserveBtnArea + ' a.btn_primary, ' + SEL.reserveBtnArea + ' button.btn_primary' }], { visible: false })
        : document.querySelector(SEL.reserveBtn);

      if (!btn) {
        const scope = document.querySelector(SEL.reserveBtnArea)
          || document.querySelector(SEL.reserveSection);
        if (scope) {
          btn = findByText(TEXT.reserve, { root: scope, requireEnabled: false })

            || scope.querySelector('a.btn_primary, button.btn_primary');
        }
      }

      if (!btn) btn = findByText(TEXT.reserve, { requireEnabled: false });

      if (!btn) return { el: null, open: false, label: '', state: 'none' };
      const state = this.classify(btn);
      return { el: btn, open: state === 'open', label: visibleText(btn), state };
    },

    classify(btn) {
      if (!btn) return 'none';
      const label = visibleText(btn).replace(/\s+/g, '');
      if (/판매종료|공연종료|예매마감|예매종료/.test(label)) return 'ended';
      if (!isEnabled(btn)) return 'before';
      if (/예매/.test(label) && !/예정|확인|취소|대기|종료|마감/.test(label)) return 'open';
      return 'special';
    },

    async watchAndEnter(settings) {
      const pollMs = Math.max(120, parseInt(settings.openPollInterval) || 250);
      const maxWaitMs = (parseInt(settings.openWaitMinutes) || 10) * 60 * 1000;
      const start = Date.now();

      const since = settings.__armedAt || start;

      updateState('tl_waiting_open', '오픈을 기다리는 중이에요');
      log(`예매 버튼 감시 시작 (${pollMs}ms 간격, 최대 ${maxWaitMs / 60000}분)`);

      const before = await this.askReserveWindows();

      const popupBlocked = before ? (before.popupSetting === 'block' ? true
        : before.popupSetting === 'allow' ? false : null) : null;
      if (popupBlocked && settings.autoEnter !== false) {
        warn('이 사이트의 팝업이 차단돼 있음 → 자동 클릭 대신 알림만');
        showBanner('팝업이 막혀 있어요. 버튼이 열리면 직접 눌러 주세요 (확장 창의 ‘팝업 허용하기’로 풀 수 있어요)', '#dc2626');

        const mark = String(settings.__armedAt || '');
        let told = false;
        try { told = sessionStorage.getItem('__tl_popup_warned__') === mark; } catch (e) {   }
        if (!told) {
          try { sessionStorage.setItem('__tl_popup_warned__', mark); } catch (e) {   }
          updateState('tl_popup_blocked', '팝업이 막혀 있어요. 예매하기는 직접 눌러 주세요', true);
          sendLog('⚠️ 티켓링크 팝업이 막혀 있어서 예매창을 자동으로 열 수 없어요. '
            + '확장 창의 ‘준비 점검 → 팝업 허용하기’를 누르면 다음부터 자동으로 열려요', 'error');
        }
      }

      const startPath = location.pathname;
      while (Date.now() - since < maxWaitMs) {
        if (!Life.canAct()) return false;
        if (location.pathname !== startPath) {

          log('주소가 바뀌어 예매 버튼 감시를 끝냄');
          return false;
        }
        const st = this.readButton();

        if (st.state === 'ended' || st.state === 'special') {
          const why = st.state === 'ended'
            ? `판매가 끝난 공연이에요 ("${st.label}")`
            : `"${st.label}" 버튼이라 자동으로 예매창을 열 수 없어요. 직접 확인해 주세요`;
          warn(why);
          updateState('tl_open_timeout', why, true);
          sendLog(`⚠️ ${why}`, 'error');
          showBanner(why, '#dc2626');
          return false;
        }

        if (st.open && st.el) {
          log(`예매 버튼 활성화 감지: "${st.label}"`);
          sendLog(`🎯 예매 버튼이 열렸어요 ("${st.label}")`, 'success');

          if (settings.autoEnter === false || popupBlocked) {

            updateState('tl_open_detected', '예매 버튼이 열렸어요. 직접 눌러 주세요', !!popupBlocked);
            showBanner('예매하기가 열렸어요. 지금 직접 눌러 주세요', popupBlocked ? '#dc2626' : '#16a34a');
            sendLog(popupBlocked
              ? '팝업이 막혀 있어서 누르지 않았어요. 예매하기를 직접 눌러 주세요'
              : '‘열리면 바로 누르기’가 꺼져 있어서 누르지 않았어요', popupBlocked ? 'error' : '');
            if (settings.playSound !== false) playAlert(popupBlocked ? 5 : 3);
            this.writeHandoff({ by: 'user' });
            return false;
          }

          updateState('tl_entering', '예매창에 들어가는 중이에요');
          if (settings.playSound !== false) playAlert(2);

          const sch = await this.selectSchedule(settings);
          if (!sch.ok) {
            warn('날짜/회차를 맞추지 못함: ' + sch.reason);
            sendLog(`⚠️ ${sch.reason}`, 'error');
            updateState('tl_schedule_incomplete', '날짜·회차를 고르지 못했어요. 직접 골라 주세요', true);
            showBanner('날짜·회차를 직접 고른 뒤 예매하기를 눌러 주세요', '#f59e0b');
            if (settings.playSound !== false) playAlert(3);
            this.writeHandoff({ by: 'user' });
            return false;
          }

          const now = this.readButton();
          if (!now.el || !now.open) {
            warn('회차 선택 후 예매 버튼이 비활성으로 바뀜');
            updateState('tl_open_timeout', '예매 버튼이 꺼져 있어요. 직접 확인해 주세요', true);
            return false;
          }

          this.writeHandoff({ by: 'auto', verified: !!sch.verified });
          const clickAt = Date.now();
          realClick(now.el);
          sendLog('🖱️ 예매하기를 눌렀어요', 'success');

          this.confirmPopupOpened(settings, clickAt, before, popupBlocked === false);
          return true;
        }

        const waited = Date.now() - start;
        if ((st.el && waited > this.reloadEveryMs(settings)) || (!st.el && waited > 8000)) {
          log(st.el ? '아직 오픈 전 → 페이지 새로고침' : '예매 버튼이 그려지지 않음 → 페이지 새로고침');
          safeReload();
          return false;
        }

        await sleep(pollMs);
      }

      warn('오픈 대기 타임아웃');
      updateState('tl_open_timeout', '기다리는 시간이 다 됐어요. 직접 확인해 주세요', true);
      return false;
    },

    reloadEveryMs(settings) {
      const base = Math.max(1, parseFloat(settings.refreshInterval) || 2) * 1000;
      const since = settings.__armedAt ? Date.now() - settings.__armedAt : 0;
      return since > 30000 ? Math.max(base, 5000) : base;
    },

    async askReserveWindows() {
      if (!Life.alive()) return null;
      try {
        const res = await chrome.runtime.sendMessage({ action: 'tl-has-reserve-window' });
        return (res && res.open !== null && res.open !== undefined) ? res : null;
      } catch (e) {
        return null;
      }
    },

    async confirmPopupOpened(settings, clickAt, before, popupKnownAllowed) {
      const deadline = clickAt + (popupKnownAllowed ? 8000 : 3500);

      while (true) {
        await sleep(700);
        if (!Life.canAct()) return;
        if (getPageType() !== 'product') return;

        const after = await this.askReserveWindows();
        if (!after) return;

        const navigated = !!after.navAt && after.navAt >= clickAt - 300;
        const more = !!before && after.reserveTabs > before.reserveTabs;
        if (navigated || more) {
          log('예매창 열림 확인');
          return;
        }
        if (Date.now() >= deadline) break;
      }

      warn('예매창이 열리지 않음');
      updateState('tl_popup_blocked', '예매창이 열리지 않았어요. 직접 확인해 주세요', true);
      showBanner('예매창이 열리지 않았어요. 화면의 안내 창과 로그인 상태를 확인하고 직접 눌러 주세요', '#dc2626');
      sendLog('⚠️ 예매창이 열리지 않았어요. 화면에 뜬 안내 창, 로그인 상태'
        + (popupKnownAllowed ? '' : ', 주소창 오른쪽의 팝업 차단 아이콘')
        + '을 확인한 뒤 예매하기를 직접 눌러 주세요', 'error');
      if (settings.playSound !== false) playAlert(4);
    },

    dayCells() {
      return [...document.querySelectorAll(SEL.productDay)].filter((d) =>
        d.getAttribute('aria-disabled') !== 'true'
        && !/react-datepicker__day--(disabled|outside-month)/.test(d.className)
        && isVisible(d));
    },

    isDaySelected(d) {
      return d.getAttribute('aria-selected') === 'true'
        || /react-datepicker__day--selected/.test(d.className);
    },

    timeButtons() {
      return [...document.querySelectorAll(SEL.productTimeBtn)].filter((b) => isVisible(b) && !b.disabled);
    },

    hasScheduleUi() {
      return !!(document.querySelector(SEL.productDateBox) || document.querySelector(SEL.productTimeBox));
    },

    noScheduleNeeded() {
      const scope = document.querySelector(SEL.reserveSection) || document.querySelector(SEL.reserveBox);
      return !!scope && /선택\s*없이/.test(scope.textContent || '');
    },

    writeHandoff(info) {
      if (!Life.alive()) return;
      try {
        chrome.storage.local.set({
          tlHandoff: { ...info, productId: getProductId(), at: Date.now() },
        }).catch(() => {});
      } catch (e) {   }
    },

    async selectSchedule(settings) {
      const dateIdx = parseInt(settings.dateIndex) || 0;
      const roundIdx = parseInt(settings.roundIndex) || 0;

      if (!this.hasScheduleUi()) {
        await waitFor(() => (this.hasScheduleUi() || this.noScheduleNeeded()) ? true : null, 1500, 50);
        if (!Life.canAct()) return { ok: false, reason: '멈췄어요' };
      }

      if (!this.hasScheduleUi()) {
        log('날짜/회차 선택 UI 없음 → 그대로 진행');
        return { ok: true, verified: false };
      }

      if (document.querySelector(SEL.productDateBox)) {
        const days = await waitFor(() => { const d = this.dayCells(); return d.length ? d : null; }, 3000, 50);
        if (!days) return { ok: false, reason: '고를 수 있는 날짜가 없어요' };
        if (dateIdx >= days.length) {
          return { ok: false, reason: `날짜 순번 ${dateIdx}이(가) 범위를 벗어났어요 (이 달에 가능한 날짜 ${days.length}개)` };
        }
        const day = days[dateIdx];
        const label = (day.getAttribute('aria-label') || visibleText(day)).replace(/^Choose\s*/, '');
        if (this.isDaySelected(day)) {
          log(`날짜 ${dateIdx} 이미 선택됨 (${label})`);
        } else {
          log(`날짜 선택: ${dateIdx}/${days.length} → ${label}`);
          sendLog(`📅 날짜: ${label}`, '');

          const listBefore = document.querySelector(SEL.productTimeList);
          const htmlBefore = listBefore ? listBefore.innerHTML : '';
          realClick(day);
          const ok = await waitFor(() => {
            const again = this.dayCells()[dateIdx];
            return again && this.isDaySelected(again) ? true : null;
          }, 3000, 50);
          if (!ok) return { ok: false, reason: '날짜를 눌렀지만 선택되지 않았어요' };

          await waitFor(() => {
            const el = document.querySelector(SEL.productTimeList);
            return el && el.innerHTML !== htmlBefore ? true : null;
          }, 600, 50);
        }
      }

      if (document.querySelector(SEL.productTimeBox)) {
        const btns = await waitFor(() => { const b = this.timeButtons(); return b.length ? b : null; }, 4000, 50);
        if (!btns) return { ok: false, reason: '고를 수 있는 회차가 없어요' };
        if (roundIdx >= btns.length) {
          return { ok: false, reason: `회차 순번 ${roundIdx}이(가) 범위를 벗어났어요 (이 날짜의 회차 ${btns.length}개)` };
        }
        const btn = btns[roundIdx];
        const label = visibleText(btn);
        if (btn.getAttribute('aria-selected') === 'true') {
          log(`회차 ${roundIdx} 이미 선택됨 (${label})`);
        } else {
          log(`회차 선택: ${roundIdx}/${btns.length} → ${label}`);
          sendLog(`🕐 회차: ${label}`, '');
          realClick(btn);
          const ok = await waitFor(() => {
            const again = this.timeButtons()[roundIdx];
            return again && again.getAttribute('aria-selected') === 'true' ? true : null;
          }, 2500, 50);
          if (!ok) return { ok: false, reason: '회차를 눌렀지만 선택되지 않았어요' };
          await sleep(100);
        }
      }

      return { ok: true, verified: true };
    },
  };

  const SchedulePage = {
    MAX_AUTO_NEXT: 3,
    ATTEMPT_WINDOW_MS: 3 * 60 * 1000,

    async exec(funcName, args) {
      if (!Life.canAct()) return null;
      try {
        const res = await chrome.runtime.sendMessage({
          action: 'exec-main-world', funcName, args: args || [],
        });
        return (res && res.success) ? res.result : null;
      } catch (e) {
        warn(`MAIN world 호출 실패(${funcName}):`, e.message);
        return null;
      }
    },

    dateCells() {
      return [...document.querySelectorAll(SEL.schedDateCell)].filter((td) => {
        if (!isVisible(td)) return false;
        if (td.classList.contains('soldout') || td.classList.contains('disabled')) return false;
        if (td.classList.contains('calendar-prev-mon') || td.classList.contains('calendar-next-mon')) return false;
        return !!td.querySelector('a');
      });
    },

    readAttempts() {
      try {
        const v = JSON.parse(sessionStorage.getItem('__tl_sched_next__') || 'null');
        if (v && Date.now() - v.t < this.ATTEMPT_WINDOW_MS) return v.n || 0;
      } catch (e) {   }
      return 0;
    },
    bumpAttempts() {
      const n = this.readAttempts() + 1;
      try { sessionStorage.setItem('__tl_sched_next__', JSON.stringify({ n, t: Date.now() })); } catch (e) {   }
      return n;
    },

    handOver(state, label, bannerText, settings) {
      warn(label);
      updateState(state, label, true);
      sendLog(`⚠️ ${label}`, 'error');
      showBanner(bannerText, '#f59e0b');
      if (settings.playSound !== false) playAlert(2);
    },

    async readHandoff(armed) {
      if (!Life.alive()) return null;
      try {
        const { tlHandoff } = await chrome.storage.local.get('tlHandoff');
        if (!tlHandoff || !tlHandoff.at) return null;
        if (String(tlHandoff.productId) !== String(getProductId())) return null;
        if (armed && armed.at && tlHandoff.at < armed.at) return null;
        return tlHandoff;
      } catch (e) {
        return null;
      }
    },

    roundsKey(state) {
      return (state && state.rounds) ? state.rounds.map((r) => r.scheduleId).join(',') : '';
    },

    async waitRounds(timeout, staleKey) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (!Life.canAct()) return null;
        const st = await this.exec('tlReadScheduleState');
        if (st && st.ok && st.selectedDate && st.roundCount > 0) {
          const match = this.roundsMatchDate(st);

          if (match === true || (match === null && (!staleKey || this.roundsKey(st) !== staleKey))) return st;
        }
        await sleep(120);
      }
      return null;
    },

    roundsMatchDate(st) {
      const d = String(st.selectedDate || '').replace(/\D/g, '');
      const r = String(((st.rounds || [])[0] || {}).productDate || '').replace(/\D/g, '');
      if (d.length !== 8 || r.length !== 8) return null;
      return d === r;
    },

    async init(settings, armed) {
      log('날짜·회차 페이지 진입');
      updateState('tl_schedule_select', '날짜·회차를 확인하는 중이에요');

      if (Queue.isActive()) {
        const passed = await Queue.wait((parseInt(settings.queueTimeoutMin) || 5) * 60000);
        if (!passed) return;
      }

      const dates = await waitFor(() => {
        const c = this.dateCells();
        return c.length > 0 ? c : null;
      }, 10000, 100);

      if (!dates) {
        if (!Life.canAct()) return;
        if (!document.querySelector(SEL.schedCalendar)) {

          log('달력이 없는 페이지 → 대기');
          return;
        }
        this.handOver('tl_schedule_nodate', '고를 수 있는 날짜가 없어요',
          '고를 수 있는 날짜가 없어요. 직접 확인해 주세요', settings);
        return;
      }

      const handoff = await this.readHandoff(armed);
      const enforce = !!handoff && handoff.by === 'auto' && handoff.verified !== true;
      const byUser = !!handoff && handoff.by === 'user';
      log('인계 정보: ' + (handoff ? `${handoff.by}${handoff.verified ? ' (확인됨)' : ''}` : '없음')
        + (enforce ? ' → 설정한 순번대로 다시 맞춤' : ''));

      const dIdx = parseInt(settings.dateIndex) || 0;
      const preselected = dates.find((td) => td.classList.contains('selected'));
      let staleKey = '';
      let clickedDate = false;

      if (preselected && (!enforce || dates.indexOf(preselected) === dIdx)) {
        log(`날짜가 이미 선택돼 있음 (${visibleText(preselected)}일) → 그대로 둠`);
      } else if (!preselected && byUser) {

        this.handOver('tl_schedule_incomplete', '날짜가 골라져 있지 않아요',
          '날짜·회차를 직접 골라 주세요', settings);
        return;
      } else {
        if (dIdx >= dates.length) {
          this.handOver('tl_schedule_incomplete',
            `날짜 순번 ${dIdx}이(가) 범위를 벗어났어요 (가능한 날짜 ${dates.length}개)`,
            '날짜·회차를 직접 골라 주세요', settings);
          return;
        }
        if (preselected) {
          log(`미리 선택된 날짜(${visibleText(preselected)}일)가 설정한 순번과 달라 다시 고릅니다`);

          staleKey = this.roundsKey(await this.exec('tlReadScheduleState'));
        }
        log(`날짜 선택: ${dIdx}/${dates.length} → ${visibleText(dates[dIdx])}일`);
        sendLog(`📅 날짜: ${visibleText(dates[dIdx])}일`, '');
        realClick(dates[dIdx].querySelector('a'));
        clickedDate = true;
      }

      let state = await this.waitRounds(9000, staleKey);
      if (!state) {
        if (!Life.canAct()) return;
        this.handOver('tl_schedule_incomplete', '회차 정보를 불러오지 못했어요',
          '날짜·회차를 직접 골라 주세요', settings);
        return;
      }
      log(`회차 ${state.roundCount}개 로딩됨, 현재 선택=${JSON.stringify(state.selectedRound)}`);

      const wantSchedule = String(settings.manualScheduleId || '').replace(/\s+/g, '');
      const urlSchedule = String(getScheduleId() || '');
      const rIdx = parseInt(settings.roundIndex) || 0;
      const inList = (id) => !!id && state.rounds.some((r) => String(r.scheduleId) === String(id));
      const hasRound = !!(state.selectedRound || state.selectedRound === 0);
      const curIdx = hasRound
        ? state.rounds.findIndex((r) => String(r.scheduleId) === String(state.selectedSchedule))
        : -1;

      let target;
      if (wantSchedule) target = { scheduleId: wantSchedule };
      else if (!enforce && inList(urlSchedule)) target = { scheduleId: urlSchedule };
      else if (!enforce && !clickedDate && hasRound) target = { keep: true };
      else if (byUser) target = null;
      else target = { index: rIdx };

      if (!target) {
        this.handOver('tl_schedule_incomplete', '회차가 골라져 있지 않아요',
          '회차를 직접 골라 주세요', settings);
        return;
      }

      const already = hasRound && (
        target.keep
        || (target.scheduleId && String(state.selectedSchedule) === target.scheduleId)
        || (target.index !== undefined && curIdx === target.index));

      if (already) {
        log('회차가 이미 선택돼 있음 → 그대로 둠');
      } else {
        const picked = await this.exec('tlSelectRound', [target.index || 0, target.scheduleId || '']);
        if (picked && picked.ok) {
          log(`회차 선택: ${picked.label} (schedule=${picked.selectedSchedule})`);
          sendLog(`🕐 회차: ${picked.label}`, 'success');
        } else {
          this.handOver('tl_schedule_incomplete',
            '회차를 고르지 못했어요' + (picked && picked.reason ? ` (${picked.reason})` : ''),
            '날짜·회차를 직접 골라 주세요', settings);
          return;
        }
        await sleep(150);
      }

      state = await this.exec('tlReadScheduleState');
      const ready = state && state.ok && state.selectedDate
        && (state.selectedRound || state.selectedRound === 0)

        && state.rounds.some((r) => String(r.scheduleId) === String(state.selectedSchedule))
        && this.roundsMatchDate(state) !== false;
      if (!ready) {
        if (!Life.canAct()) return;
        this.handOver('tl_schedule_incomplete', '날짜·회차를 눌렀지만 선택되지 않았어요',
          '날짜·회차를 직접 골라 주세요', settings);
        return;
      }
      const chosen = state.rounds.find((r) => String(r.scheduleId) === String(state.selectedSchedule));
      updateState('tl_schedule_done',
        `날짜·회차를 골랐어요 (${chosen ? `${chosen.productDate || ''} ${chosen.displayTime || ''}`.trim() : state.selectedDate})`);

      const tries = this.readAttempts();
      if (tries >= this.MAX_AUTO_NEXT) {
        this.handOver('tl_schedule_stuck',
          `다음단계를 ${tries}번 눌렀지만 넘어가지 않았어요. 자동 진행을 멈춰요`,
          '다음단계로 넘어가지 않아요. 직접 눌러 주세요', settings);
        return;
      }
      this.bumpAttempts();

      const next = await this.exec('tlReserveNext');
      if (next && next.ok) {
        log('다음단계 요청 (reserveNext)');
        sendLog('➡️ 다음 단계로 넘어가요', 'success');
      } else {

        const btn = document.querySelector(SEL.schedNextBtn);
        if (!btn || btn.classList.contains('reserve_wait')) {
          this.handOver('tl_schedule_stuck', '다음단계 버튼을 찾지 못했어요',
            '다음단계를 직접 눌러 주세요', settings);
          return;
        }
        realClick(btn);
      }

      await this.confirmNotices();
    },

    async confirmNotices() {
      let confirmed = 0;
      let deadline = Date.now() + 5000;
      while (Date.now() < deadline && confirmed < 6) {
        if (!Life.canAct()) return;
        const btn = document.querySelector(SEL.schedNoticeClose);
        if (btn && isVisible(btn)) {
          const text = visibleText(document.querySelector(SEL.schedNoticeText)).slice(0, 120);
          log(`예매안내 확인 (${confirmed + 1}): ${text}`);
          sendLog(`📋 예매 안내를 확인했어요: ${text}`, '');
          await sleep(120);
          realClick(btn);
          confirmed++;
          deadline = Date.now() + 3000;
          await sleep(200);
          continue;
        }
        await sleep(100);
      }
    },
  };

  const Queue = {
    isActive() {
      return [...document.querySelectorAll(SEL.queue)].some(isVisible);
    },

    position() {
      const el = document.querySelector(SEL.queueCount);
      const n = el ? parseInt((el.textContent || '').replace(/[^\d]/g, ''), 10) : NaN;
      return isNaN(n) ? null : n;
    },

    async wait(timeoutMs) {
      timeoutMs = timeoutMs || 300000;
      if (!this.isActive()) {
        log('대기열 없음');
        return true;
      }

      const first = this.position();
      log('대기열 감지 → 통과 대기' + (first !== null ? ` (현재 ${first}번째)` : ''));
      updateState('tl_queue_waiting', '대기열에서 기다리는 중이에요');
      sendLog('⏳ 대기열이에요. 지나갈 때까지 기다려요' + (first !== null ? ` (지금 ${first}번째)` : ''), '');

      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (!Life.canAct()) return false;
        if (!this.isActive()) {
          log('대기열 통과!');
          updateState('tl_queue_passed', '대기열을 지났어요');
          sendLog('✅ 대기열을 지났어요', 'success');
          return true;
        }
        await sleep(400);
      }

      warn('대기열 타임아웃');
      updateState('tl_queue_timeout', '대기열에서 기다리는 시간이 다 됐어요', true);
      return false;
    },
  };

  const Captcha = {

    MAX_RETRIES: 3,
    MAX_READ_TRIES: 4,
    MAX_SUBMITS: 2,
    SUBMIT_GAP_MS: 1200,
    inProgress: false,

    find() {

      const area = document.querySelector(SEL.captchaArea);
      const exact = {
        img: document.querySelector(SEL.captchaCanvas),
        input: document.querySelector(SEL.captchaInput),
        submitBtn: document.querySelector(SEL.captchaSubmit),
        reloadBtn: document.querySelector(SEL.captchaRefresh),
      };
      if (exact.img && exact.input && isVisible(exact.input)) {
        return exact;
      }

      if (area) {
        return {
          img: exact.img || area.querySelector('canvas, img'),
          input: exact.input || area.querySelector('input[type="text"], input:not([type])'),
          submitBtn: exact.submitBtn || findByText(['입력완료', '확인', '인증'], { root: area }),
          reloadBtn: exact.reloadBtn || area.querySelector('[class*="refresh" i], [class*="reload" i]'),
        };
      }

      let input = document.querySelector(
        'input[name*="captcha" i], input[id*="captcha" i], input[name*="autoText" i]'
      );
      if (input && !isVisible(input)) input = null;

      if (!input) {
        const texts = [...document.querySelectorAll('input[type="text"], input:not([type])')]
          .filter((el) => isVisible(el) && !el.readOnly && !el.disabled);
        input = texts.find((el) => {
          const ml = parseInt(el.maxLength);
          const hint = (el.placeholder || '') + (el.getAttribute('aria-label') || '');
          return (ml > 0 && ml <= 10) || /자동|보안|문자|captcha/i.test(hint);
        }) || texts[0] || null;
      }

      const imgish = [...document.querySelectorAll('img, canvas')].filter(isVisible);
      let img = imgish.find((el) => {
        const sig = [el.getAttribute('src') || '', el.id || '', el.className || '',
          el.getAttribute('alt') || ''].join(' ');
        return /captcha|보안문자|자동입력|자동방지|securityText/i.test(sig);
      });

      if (!img && input) {
        const ir = input.getBoundingClientRect();
        const cands = imgish.filter((el) => {
          const r = el.getBoundingClientRect();
          const ratio = r.width / Math.max(r.height, 1);
          return r.width >= 80 && r.width <= 420 && r.height >= 24 && r.height <= 140
            && ratio >= 1.4 && ratio <= 8;
        });
        cands.sort((a, b) => {
          const da = Math.abs(a.getBoundingClientRect().top - ir.top);
          const db = Math.abs(b.getBoundingClientRect().top - ir.top);
          return da - db;
        });

        const near = cands.filter(
          (el) => Math.abs(el.getBoundingClientRect().top - ir.top) < 300
        );
        img = near[0] || null;
      }

      const submitBtn = findByText(['확인', '입력완료', '제출', '인증', 'OK']);

      const reloadBtn = findByText(['새로고침', '새 문자', '다시듣기', '재생성', '새로 고침'])
        || [...document.querySelectorAll(
          '[class*="refresh" i], [class*="reload" i], button[title*="새로"], button[aria-label*="새로"]'
        )].find(isVisible)
        || null;

      return { img, input, submitBtn, reloadBtn };
    },

    isPresent() {

      const area = document.querySelector(SEL.captchaArea);
      if (area) return isVisible(area);
      const { img, input } = this.find();
      return !!(img && input && isVisible(input));
    },

    hasError() {
      const err = document.querySelector(SEL.captchaError);
      if (err && !err.classList.contains('ng-hide') && isVisible(err)) return true;
      const box = document.querySelector(SEL.captchaErrorBox);
      if (box && box.classList.contains('error')) return true;
      return false;
    },

    extractImage(img) {
      if (!img) return null;
      try {
        if (img.tagName === 'CANVAS') return img.toDataURL('image/png');
        const src = img.getAttribute('src') || img.src;
        if (src && src.startsWith('data:')) return src;

        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        if (!canvas.width || !canvas.height) return null;
        canvas.getContext('2d').drawImage(img, 0, 0);
        return canvas.toDataURL('image/png');
      } catch (e) {

        warn('캡챠 이미지 추출 실패(CORS):', e.message);
        return img.src || null;
      }
    },

    async reload() {
      const { img, reloadBtn } = this.find();
      if (reloadBtn) {
        realClick(reloadBtn);
      } else if (img && img.tagName === 'IMG' && img.src && !img.src.startsWith('data:')) {

        const base = img.src.split('#')[0];
        img.src = base + (base.includes('?') ? '&' : '?') + '_r=' + Date.now();
      } else {
        return false;
      }
      await this.waitImageLoad();
      return true;
    },

    isCanvasDrawn(canvas) {
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const { width: w, height: h } = canvas;
        if (!w || !h) return false;
        const px = ctx.getImageData(0, 0, w, h).data;

        let ink = 0;
        const total = w * h;

        const br = px[0], bg = px[1], bb = px[2];
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 3] < 16) continue;
          if (Math.abs(px[i] - br) + Math.abs(px[i + 1] - bg) + Math.abs(px[i + 2] - bb) > 90) ink++;
        }
        const ratio = ink / total;

        return ratio > 0.005;
      } catch (e) {

        return true;
      }
    },

    async waitImageLoad(timeout) {
      const el = this.find().img;
      if (!el) { await sleep(200); return false; }

      if (el.tagName === 'CANVAS') {
        const ok = await waitFor(
          () => this.isCanvasDrawn(el) ? true : null,
          timeout || 6000, 150
        );
        if (!ok) warn('캡챠 캔버스가 비어 있습니다 (아직 그려지지 않음)');
        await sleep(120);
        return !!ok;
      }

      const ok = await waitFor(
        () => (el.complete && el.naturalWidth > 0) ? true : null,
        timeout || 6000, 100
      );
      await sleep(120);
      return !!ok;
    },

    async setInput(input, text) {
      if (!input) return false;
      const val = (text || '').toUpperCase();

      const wrap = input.closest('.bx_input_txt');
      if (wrap) {
        realClick(wrap);
      } else {
        input.focus();
      }
      await sleep(80);

      if (document.activeElement !== input) {
        try { input.focus(); } catch (e) {   }
        await sleep(50);
      }

      try {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, 'value'
        ).set;
        setter.call(input, val);
      } catch (e) {
        input.value = val;
      }
      if (input.value !== val) input.value = val;

      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));

      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));

      await sleep(60);
      if (input.value !== val) {
        warn(`입력값이 초기화됨 ("${input.value}") → 재설정`);
        input.value = val;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(40);
      }

      log(`캡챠 입력: "${input.value}"`);
      return input.value === val;
    },

    async submitAndCheck(text) {
      const { input, submitBtn } = this.find();
      if (!input) return 'unknown';

      const ok = await this.setInput(input, text);
      if (!ok) {
        warn('입력값이 유지되지 않아 제출을 건너뜁니다');
        return 'unknown';
      }
      await sleep(150);

      if (submitBtn) {
        realClick(submitBtn);
      } else {

        ['keydown', 'keypress', 'keyup'].forEach((t) => {
          input.dispatchEvent(new KeyboardEvent(t, {
            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true,
          }));
        });
      }

      const verdict = await waitFor(() => {
        if (!this.isPresent()) return 'success';
        if (this.hasError()) return 'fail';
        const body = document.body.innerText || '';
        if (/정확하게 입력|정확히 입력|일치하지 않|다시 입력|올바르지 않/.test(body)) return 'fail';
        return null;
      }, 2500, 150);

      return verdict || 'unknown';
    },

    showIndicator(text, conf, status, engine) {
      const id = '__tl_ocr__';
      let box = document.getElementById(id);
      if (!box) {
        box = document.createElement('div');
        box.id = id;
        box.style.cssText = [
          'position:fixed', 'top:12px', 'right:12px', 'z-index:2147483647',
          'padding:10px 14px 10px 30px', 'border-radius:12px', 'color:#fff',
          'font:600 13px/19.5px -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",Pretendard,"Noto Sans KR","Malgun Gothic",sans-serif',
          'box-shadow:0 8px 24px rgba(0,0,0,.2)', 'pointer-events:none',
        ].join(';');
        (document.body || document.documentElement).appendChild(box);
      }
      const dot = status === 'success' ? '#03b26c' : status === 'fail' ? '#f04452' : '#3182f6';
      box.style.background = `radial-gradient(circle at 16px 50%, ${dot} 4px, transparent 4.5px), #333d4b`;
      box.textContent = `보안문자 ${text}${conf ? ` (${Math.round(conf)}%` + (engine ? `,${engine}` : '') + ')' : ''}`;
    },

    hideIndicator() {
      document.getElementById('__tl_ocr__')?.remove();
    },

    async solve(settings) {
      if (this.inProgress) return false;
      this.inProgress = true;

      const autoSubmit = settings.ocrAutoSubmit === true;
      const maxAttempts = autoSubmit ? this.MAX_RETRIES : this.MAX_READ_TRIES;
      let submits = 0;
      let bestSeen = null;

      const tried = new Set();
      try {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          if (!Life.canAct()) return false;

          if (!this.isPresent()) {
            log('캡챠가 사라짐 → 이미 통과');
            return true;
          }

          const { img } = this.find();
          await this.waitImageLoad();
          const imageData = this.extractImage(img);
          if (!imageData) {
            warn(`시도 ${attempt}: 이미지 추출 실패`);
            await this.reload();
            continue;
          }

          this.showIndicator(`읽는 중이에요 (${attempt}/${this.MAX_RETRIES})`, 0, 'progress');

          const inputEl = this.find().input;
          const ml = inputEl ? parseInt(inputEl.maxLength) : 0;

          let res = null;
          try {
            res = await chrome.runtime.sendMessage({
              action: 'request-ocr',
              imageData,
              multiCandidate: true,
              expectedLength: (ml > 0 && ml <= 10) ? ml : CAPTCHA_LEN,
            });
          } catch (e) {
            warn(`시도 ${attempt}: OCR 통신 오류 ${e.message}`);
            await sleep(400);
            continue;
          }

          let cands = [];
          if (res && res.success && res.candidates && res.candidates.length) {
            cands = res.candidates;
          } else if (res && res.success && res.text) {
            cands = [{ text: res.text, confidence: res.confidence || 0, engine: res.engine }];
          }

          const want = (() => {
            const el = this.find().input;
            const ml = el ? parseInt(el.maxLength) : 0;
            return (ml > 0 && ml <= 10) ? ml : CAPTCHA_LEN;
          })();

          const cleaned = cands
            .map((c) => ({ ...c, text: (c.text || '').toUpperCase().replace(/[^A-Z0-9]/g, '') }))
            .filter((c) => c.text.length >= 3 && c.text.length <= 8 && !tried.has(c.text));

          const valid = cleaned
            .map((c) => ({
              ...c,
              score: c.confidence + (c.text.length === want ? 40
                : Math.abs(c.text.length - want) === 1 ? 5 : -25),
            }))
            .sort((a, b) => b.score - a.score);

          if (cleaned.length > 0) {
            const top = [...cleaned].sort((a, b) => b.confidence - a.confidence)[0];
            if (!bestSeen || top.confidence > bestSeen.confidence) bestSeen = top;
          }

          if (valid.length === 0) {
            warn(`시도 ${attempt}/${maxAttempts}: 유효 후보 없음`);

            if (autoSubmit || attempt === maxAttempts - 1) await this.reload();
            else await sleep(250);
            continue;
          }

          log(`시도 ${attempt}: 후보 ${valid.length}개 — ` +
            valid.slice(0, 5).map((c, i) =>
              `${i + 1}."${c.text}"(${Math.round(c.confidence)}%,${c.engine || c.strategy})`).join(' '));

          if (!autoSubmit) {
            const best = valid[0];
            const { input } = this.find();

            const filled = await this.setInput(input, best.text);
            this.showIndicator(
              filled ? `${best.text} · 확인하고 직접 제출해 주세요` : `${best.text} (넣지 못했어요. 직접 입력해 주세요)`,
              best.confidence, filled ? 'progress' : 'fail', best.engine
            );
            sendLog(`🔍 보안문자를 "${best.text}"(으)로 읽었어요. 맞는지 확인하고 입력완료를 눌러 주세요`, '');
            log(`자동제출 OFF → "${best.text}" 입력 ${filled ? '완료' : '실패'}`);

            const passed = await waitFor(() => this.isPresent() ? null : true, 180000, 400);
            if (passed) {
              this.hideIndicator();
              return true;
            }
            return false;
          }

          for (const c of valid.slice(0, 2)) {
            if (submits >= this.MAX_SUBMITS) {
              warn(`제출 상한(${this.MAX_SUBMITS}회) 도달 → 수동 전환`);
              return false;
            }
            tried.add(c.text);
            submits++;
            this.showIndicator(c.text, c.confidence, 'progress', c.engine);
            sendLog(`🔍 보안문자 시도 ${submits}/${this.MAX_SUBMITS}: "${c.text}" (${Math.round(c.confidence)}%)`, '');

            const verdict = await this.submitAndCheck(c.text);
            await sleep(this.SUBMIT_GAP_MS);

            if (verdict === 'success') {
              log(`캡챠 통과! "${c.text}"`);
              this.showIndicator(c.text, c.confidence, 'success', c.engine);
              sendLog(`✅ 보안문자를 통과했어요: "${c.text}"`, 'success');
              setTimeout(() => this.hideIndicator(), 2500);
              return true;
            }
            if (verdict === 'fail') {
              log(`오답: "${c.text}"`);
              this.showIndicator(c.text, c.confidence, 'fail', c.engine);
              await sleep(200);

              if (!this.isPresent()) return true;
            } else {

              if (!this.isPresent()) {
                log('캡챠 영역 사라짐 → 통과로 간주');
                return true;
              }
            }
          }

          await this.reload();
        }

        if (!autoSubmit && bestSeen) {
          const { input } = this.find();
          const filled = await this.setInput(input, bestSeen.text);
          this.showIndicator(`${bestSeen.text} · 확인하고 고쳐서 제출해 주세요`, bestSeen.confidence, 'fail', bestSeen.engine);
          sendLog(`🔍 확실하지 않아요: "${bestSeen.text}". 확인하고 고쳐서 제출해 주세요`, 'warn');
          log(`최후 후보 "${bestSeen.text}" 입력 ${filled ? '완료' : '실패'}`);
          const passed = await waitFor(() => this.isPresent() ? null : true, 180000, 400);
          if (passed) { this.hideIndicator(); return true; }
        }

        warn(`캡챠 인식 실패 (시도 ${maxAttempts}회)`);
        return false;
      } finally {
        this.inProgress = false;
      }
    },
  };

  const ReservePage = {
    settings: {},

    async init(settings) {
      this.settings = settings;
      const scheduleId = getScheduleId();
      log(`좌석 페이지 진입: schedule=${scheduleId}`);
      updateState('tl_reserve_entered', '예매창에 들어왔어요');
      sendLog('🎫 예매창에 들어왔어요', 'success');

      await waitFor(() => document.body && document.body.children.length > 0, 8000, 100);
      await sleep(300);

      const passed = await Queue.wait((parseInt(settings.queueTimeoutMin) || 5) * 60000);
      if (!passed) return;

      const captchaOk = await this.handleCaptcha();
      if (!captchaOk || !Life.canAct()) return;

      if (settings.flowMode !== 'full') {
        updateState('tl_entry_complete', '들어왔어요. 이제 직접 진행해 주세요');
        showBanner('예매창에 들어왔어요. 이제 직접 진행해 주세요', '#16a34a');
        if (settings.playSound !== false) playAlert(3);
        sendLog('✅ 들어왔어요. 여기서부터는 직접 진행해 주세요', 'success');
        return;
      }

      if (settings.seatMode === 'direct') {
        await this.directFlow();
        return;
      }
      await this.autoFlow();
    },

    gradeTries() {
      if (this.settings.gradeFallback !== true) return 1;
      return Math.max(1, Math.min(30, parseInt(this.settings.gradeFallbackLimit) || 3));
    },

    async autoFlow() {
      const want = parseInt(this.settings.seatCount) || 1;
      const tries = this.gradeTries();
      const tried = [];
      let fail = null;

      for (let g = 0; g < tries; g++) {
        if (!Life.canAct()) return;
        const grade = await this.selectGrade(tried);
        if (!grade.ok) {
          if (!fail) fail = { state: 'tl_grade_failed', reason: grade.reason, banner: '등급을 직접 골라 주세요' };
          break;
        }
        tried.push(grade.id);
        if (g > 0) this.noteFallback(grade);

        const mode = await this.chooseAutoAssign(grade.id);
        if (mode !== 'auto') {
          fail = {
            state: 'tl_manual_seat',
            reason: mode === 'direct-only' ? `"${grade.name}"은(는) 직접 골라야 하는 등급이에요` : '자동배정 버튼을 찾지 못했어요',
            banner: '좌석을 직접 골라 주세요',
          };
          continue;
        }

        const count = await this.setAutoCount(want);
        if (!count.ok) {
          fail = { state: 'tl_count_failed', reason: count.reason, banner: '매수를 직접 정해 주세요' };

          if (g < tries - 1) await this.closeAutoPopup();
          continue;
        }
        updateState('tl_count_done', `매수 ${count.value}매를 골랐어요`);

        const nextBtn = count.popup.querySelector(SEL.autoNext);
        if (!nextBtn) {
          this.handOver('tl_next_failed', '매수 창의 다음단계 버튼을 찾지 못했어요', '다음단계를 직접 눌러 주세요');
          return;
        }
        updateState('tl_next_step', '좌석 배정을 요청했어요');
        sendLog(`➡️ ${grade.name} ${count.value}매 자동배정을 요청했어요`, 'success');
        realClick(nextBtn);

        return;
      }

      if (!Life.canAct()) return;
      this.handOver(fail.state, fail.reason, fail.banner);
    },

    noteFallback(grade) {
      log(`다음 등급으로 내려감 → "${grade.name}"`);
      updateState('tl_grade_fallback', `다음 등급 "${grade.name}"(으)로 넘어가요`);
      sendLog(`↘️ 다음 등급: ${grade.name}`, '');
    },

    async closeAutoPopup() {
      const popup = this.openAutoPopup();
      const close = popup && popup.querySelector(SEL.autoClose);
      if (!close) return false;
      realClick(close);
      return !!(await waitFor(() => (this.openAutoPopup() ? null : true), 1500, 80));
    },

    handOver(state, label, bannerText) {
      warn(label);
      updateState(state, label, true);
      sendLog(`⚠️ ${label}`, 'error');
      showBanner(bannerText, '#f59e0b');
      if (this.settings.playSound !== false) playAlert(3);
    },

    async handleCaptcha() {

      const present = await waitFor(() => Captcha.isPresent() ? true : null, 3000, 200);
      if (!present) {
        log('보안문자 없음');
        return true;
      }

      log('보안문자 감지');
      updateState('tl_captcha', '보안문자 단계예요');

      if (this.settings.ocrEnabled !== false) {
        sendLog('🔍 보안문자를 읽는 중이에요', '');
        const solved = await Captcha.solve(this.settings);
        if (solved) {
          updateState('tl_captcha_done', '보안문자를 통과했어요');
          return true;
        }
        if (!Life.canAct()) return false;
        warn('자동 인식 실패 → 직접 입력으로 전환');
        sendLog('⚠️ 읽지 못했어요. 직접 입력해 주세요', 'warn');
      } else {
        log('자동 인식 꺼짐 → 직접 입력 대기');
      }

      updateState('tl_captcha', '보안문자를 직접 입력해 주세요', true);
      showBanner('보안문자를 직접 입력해 주세요', '#f59e0b');
      if (this.settings.playSound !== false) playAlert(3);

      const { input } = Captcha.find();
      if (input) {
        const wrap = input.closest('.bx_input_txt');
        if (wrap) realClick(wrap);
        else input.focus();
      }

      const done = await waitFor(() => Captcha.isPresent() ? null : true, 180000, 500);

      Captcha.hideIndicator();
      document.getElementById('__tl_banner__')?.remove();

      if (done) {
        log('보안문자 통과 (직접 입력)');
        updateState('tl_captcha_done', '보안문자를 통과했어요');
        return true;
      }
      if (Life.canAct()) {
        warn('보안문자 시간 초과');
        updateState('tl_captcha_timeout', '보안문자 입력 시간이 다 됐어요', true);
      }
      return false;
    },

    gradeRow(id) {
      const el = id ? document.getElementById(id) : null;
      if (!el) return null;
      return { el, link: el.querySelector(SEL.gradeLink) || el.querySelector('a') || el };
    },

    readGrades() {
      return [...document.querySelectorAll(SEL.gradeItem)].filter(isVisible).map((el, i) => {
        const link = el.querySelector(SEL.gradeLink) || el.querySelector('a') || el;
        const nameEl = link.querySelector(SEL.gradeName);
        const priceEl = link.querySelector(SEL.gradePrice);
        const priceText = priceEl ? visibleText(priceEl) : '';
        const m = priceText.match(/([\d,]{3,})/);
        return {
          el, link, index: i, id: el.id,
          name: nameEl ? visibleText(nameEl) : visibleText(link),
          price: m ? parseInt(m[1].replace(/,/g, ''), 10) : 0,
          soldOut: link.classList.contains(SEL.gradeSoldOutClass),
          selected: link.classList.contains(SEL.gradeSelectedClass),
        };
      });
    },

    async selectGrade(exclude, quiet) {
      const skip = new Set(exclude || []);
      const again = skip.size > 0;
      const fallback = this.settings.gradeFallback === true;
      if (!quiet) updateState('tl_grade_select', '등급을 고르는 중이에요');

      const all = await waitFor(() => { const g = this.readGrades(); return g.length ? g : null; }, 8000, 200);
      if (!all) return { ok: false, reason: '등급 목록을 찾지 못했어요' };

      const open = all.filter((g) => !g.soldOut && !skip.has(g.id));
      if (!again && !quiet) {
        log(`등급 ${all.length}개 (매진 ${all.filter((g) => g.soldOut).length}): `
          + all.map((g) => `${g.name}${g.price ? ' ' + g.price.toLocaleString() + '원' : ''}${g.soldOut ? ' [매진]' : ''}`).join(' / '));
      }
      if (open.length === 0) {
        return { ok: false, soldOut: true, exhausted: again, reason: again ? '더 시도할 등급이 없어요' : '모든 등급이 매진이에요' };
      }

      const mode = this.settings.gradeMode || 'index';
      let pick = null;

      if (mode === 'keyword') {
        const keys = String(this.settings.gradeKeywords || '').split(',').map((s) => s.trim()).filter(Boolean);
        const has = (g, k) => g.name.toLowerCase().includes(k.toLowerCase());
        for (const k of keys) {
          pick = open.find((g) => has(g, k));
          if (pick) { if (!quiet) log(`등급 키워드 "${k}" → ${pick.name}`); break; }
        }
        if (!pick) {
          return {
            ok: false, exhausted: again,

            soldOut: keys.some((k) => all.some((g) => has(g, k))),
            reason: again ? '적어 둔 이름에 맞는 등급이 더 없어요'
              : `적어 둔 이름(${keys.join(', ') || '없음'})에 맞는 등급이 없거나 매진이에요`,
          };
        }
      } else if (mode === 'price') {
        const sorted = [...open].sort((a, b) =>
          this.settings.gradePriceOrder === 'lowest' ? a.price - b.price : b.price - a.price);
        pick = sorted[0];
      } else {

        const gi = parseInt(this.settings.gradeIndex) || 0;
        if (gi >= all.length) return { ok: false, reason: `등급 순번 ${gi}이(가) 범위를 벗어났어요 (등급 ${all.length}개)` };
        if (!again && !all[gi].soldOut) {
          pick = all[gi];
        } else if (!again && !fallback) {

          return { ok: false, soldOut: true, reason: `등급 순번 ${gi} "${all[gi].name}"은(는) 매진이에요` };
        } else {
          pick = all.slice(gi + 1).find((g) => !g.soldOut && !skip.has(g.id)) || null;
          if (!pick) {
            return {
              ok: false, soldOut: true, exhausted: true,
              reason: again ? '더 시도할 등급이 없어요' : `등급 순번 ${gi} "${all[gi].name}"은(는) 매진이고 그 아래 등급도 없어요`,
            };
          }
        }
      }

      if (!quiet) {
        log(`등급 선택: "${pick.name}"${pick.price ? ' ' + pick.price.toLocaleString() + '원' : ''}`);
        sendLog(`🎟️ 등급: ${pick.name}`, '');
      }
      if (!pick.selected) realClick(pick.link);

      const ok = await waitFor(() => {
        const row = this.gradeRow(pick.id);
        return row && row.link.classList.contains(SEL.gradeSelectedClass) ? true : null;
      }, 3000, 100);
      if (!ok) return { ok: false, reason: `"${pick.name}" 등급을 눌렀지만 선택되지 않았어요` };

      if (!quiet) updateState('tl_grade_done', '등급을 골랐어요');
      return { ok: true, id: pick.id, name: pick.name };
    },

    async chooseAutoAssign(gradeId) {
      updateState('tl_seat_select', '자동배정을 고르는 중이에요');

      const found = await waitFor(() => {
        const row = this.gradeRow(gradeId);
        if (!row) return null;
        const auto = row.el.querySelector(SEL.gradeAutoBtn);
        if (auto && isVisible(auto)) return { auto };
        const self = row.el.querySelector(SEL.gradeSelfBtn);
        if (self && isVisible(self)) return { self };

        const radio = document.querySelector(SEL.seatAutoRadio);
        const wrap = radio && (radio.closest('.radio') || radio);
        if (radio && !radio.disabled && isVisible(wrap)) return { radio: wrap };
        return null;
      }, 3500, 100);

      if (!found) return 'none';
      if (found.self && !found.auto) return 'direct-only';

      realClick(found.auto || found.radio);
      log('자동배정 선택');
      return 'auto';
    },

    openAutoPopup() {
      return [...document.querySelectorAll(SEL.autoPopup)]
        .find((p) => isVisible(p) && p.querySelector(SEL.autoPlus)) || null;
    },

    async setAutoCount(want) {
      updateState('tl_count_select', `매수 ${want}매를 고르는 중이에요`);

      const popup = await waitFor(() => this.openAutoPopup(), 4000, 100);
      if (!popup) return { ok: false, reason: '매수 고르는 창이 열리지 않았어요' };

      const read = () => {
        const a = popup.querySelector(SEL.autoCount);
        const n = a ? parseInt(visibleText(a), 10) : NaN;
        return isNaN(n) ? null : n;
      };

      let cur = read();
      if (cur === null) return { ok: false, reason: '이 등급은 매진이에요' };

      const plus = popup.querySelector(SEL.autoPlus);

      for (let guard = 0; cur < want && guard < want + 2; guard++) {
        if (!Life.canAct()) return { ok: false, reason: '멈췄어요' };
        const prev = cur;
        realClick(plus);
        const next = await waitFor(() => { const v = read(); return v !== null && v > prev ? v : null; }, 1200, 60);
        if (next === null) break;
        cur = next;
      }

      if (cur < want) {

        return { ok: false, reason: `${want}매는 고를 수 없어요 (최대 ${cur}매)` };
      }
      if (cur > want) {

        return { ok: false, reason: `매수가 ${cur}매로 골라졌어요 (원한 ${want}매와 달라요. 매수 단위를 확인해 주세요)` };
      }
      log(`매수 ${cur}매`);
      return { ok: true, value: cur, popup };
    },

    ZONE_MAX: 8,
    SEAT_WAIT_MS: 4000,
    RETAKE_MAX: 10,
    REFRESH_MAX: 40,
    REFRESH_SETTLE_MS: 1000,
    REFRESH_LOAD_MS: 4000,
    NEXT_WAIT_MS: 12000,
    WAIT_MIN_MS: 2000,
    TIMER_STOP_SEC: 30,
    GUARD_TTL_MS: 3000,

    async waitState(test, timeout) {
      const end = Date.now() + (timeout || 3000);
      for (;;) {
        if (!Life.canAct()) return null;
        const s = await SchedulePage.exec('tlSeatState');
        if (s && s.ok && test(s)) return s;
        if (Date.now() >= end) return null;
        await sleep(150);
      }
    },

    async chooseDirect(gradeId) {
      updateState('tl_seat_select', '직접선택으로 바꾸는 중이에요');

      const first = await this.waitState((x) => x.gradeId != null, 3000);
      if (!first) return 'none';

      if (first.directOnly || first.type === 'self') return 'ok';

      const found = await waitFor(() => {
        const row = this.gradeRow(gradeId);
        if (!row) return null;
        const self = row.el.querySelector(SEL.gradeSelfBtn);
        if (self && isVisible(self)) return { self };
        const auto = row.el.querySelector(SEL.gradeAutoBtn);
        if (auto && isVisible(auto)) return { auto };

        const radio = document.querySelector(SEL.seatManualRadio);
        const wrap = radio && (radio.closest('.radio') || radio);
        if (radio && !radio.disabled && isVisible(wrap)) return { radio: wrap };
        return null;
      }, 3500, 100);

      if (!found) return 'none';
      if (found.auto && !found.self) return 'auto-only';

      realClick(found.self || found.radio);
      log('직접선택 선택');

      const ok = await this.waitState((x) => x.type === 'self', 3000);
      return ok ? 'ok' : 'none';
    },

    zoneMatches(name, key) {
      const n = String(name || '').replace(/\s+/g, '').toLowerCase();
      const k = String(key || '').replace(/\s+/g, '').toLowerCase();
      if (!n || !k) return false;
      for (let i = n.indexOf(k); i >= 0; i = n.indexOf(k, i + 1)) {
        const before = n[i - 1] || '';
        const after = n[i + k.length] || '';
        if (/\d/.test(k[0]) && /\d/.test(before)) continue;
        if (/\d/.test(k[k.length - 1]) && /\d/.test(after)) continue;
        return true;
      }
      return false;
    },

    orderZones(blocks) {
      const split = (t) => String(t || '').split(',').map((x) => x.trim()).filter(Boolean);
      const want = split(this.settings.zoneKeywords);
      const avoid = split(this.settings.excludeZones);

      const remainKnown = blocks.some((b) => typeof b.remain === 'number' && b.remain > 0);

      const usable = blocks.filter((b) => {
        if (b.zone) return false;
        if (remainKnown && typeof b.remain === 'number' && b.remain <= 0) return false;
        if (avoid.some((k) => this.zoneMatches(b.name, k))) return false;
        return true;
      });

      const out = [];
      want.forEach((k) => usable.forEach((b) => {
        if (this.zoneMatches(b.name, k) && !out.includes(b)) out.push(b);
      }));
      if (!(want.length && this.settings.zoneStrict)) {
        usable.forEach((b) => { if (!out.includes(b)) out.push(b); });
      }
      return out;
    },

    async enterZone(z) {
      const li = document.getElementById(SEL.zoneItemPrefix + z.blockId);
      if (!li || !isVisible(li)) return null;
      realClick(li.querySelector(':scope > a') || li);
      return await this.waitState((x) => String(x.blockId) === String(z.blockId), 2500);
    },

    ALERT_KNOWN: [
      '이미 선점된 좌석입니다.',
      'Another customer has occupied the selected seat. Please select another seat.',
      '既に選択された座席です。',
      '该座位已锁。',
    ],

    ALERT_TAKEN_LIKE: /이미\s*(선점|판매|예매|선택)\s*된\s*좌석|다른\s*(고객|사용자|회원).{0,12}(선점|선택)/,

    ALERT_HARD: /비정상적인\s*활동|차단될\s*수|보안\s*정책|이용이\s*제한/,

    guardTimer: null,

    async guardCall(args) {
      try {
        const res = await chrome.runtime.sendMessage({ action: 'exec-main-world', funcName: 'tlAlertGuard', args: [args] });
        return (res && res.success && res.result && res.result.ok) ? res.result : null;
      } catch (e) {
        return null;
      }
    },

    async guardStart() {
      const on = () => this.guardCall({ on: true, ttlMs: this.GUARD_TTL_MS, known: this.ALERT_KNOWN, since: 1e9 });
      const first = await on();
      this.run.alertCursor = first ? first.total : 0;

      if (this.guardTimer) Life.clearInterval(this.guardTimer);
      this.guardTimer = Life.setInterval(on, 1000, { flow: true });
      if (!first) log('안내창 지킴이를 걸지 못함 → 선점 실패 안내는 직접 닫아야 해요');
    },

    async guardStop() {
      if (this.guardTimer) { Life.clearInterval(this.guardTimer); this.guardTimer = null; }
      await this.guardCall({ on: false, since: 1e9 });
    },

    async guardSync() {
      const out = { taken: 0, hard: null, other: null };
      const res = await this.guardCall({ on: Life.canAct(), ttlMs: this.GUARD_TTL_MS, known: this.ALERT_KNOWN, since: this.run.alertCursor || 0 });
      if (!res) return out;
      this.run.alertCursor = res.total;
      (res.log || []).forEach((rec) => {
        const text = String(rec.text || '');
        if (!rec.shown) { out.taken++; return; }
        if (this.ALERT_HARD.test(text)) { if (!out.hard) out.hard = text; return; }
        if (this.ALERT_TAKEN_LIKE.test(text)) { out.taken++; return; }
        if (!out.other) out.other = text;
      });
      return out;
    },

    stopOnAlert(a) {
      const short = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 60);
      if (a.hard) {
        this.handOver('tl_site_alert', `사이트가 경고했어요: ${short(a.hard)}`, '자동 진행을 멈췄어요. 안내를 확인해 주세요');
        return true;
      }
      if (a.other) {
        this.handOver('tl_site_alert', `사이트 안내: ${short(a.other)}`, '안내를 확인하고 직접 진행해 주세요');
        return true;
      }
      return false;
    },

    async refreshSeats() {
      if (this.run.refreshes >= this.REFRESH_MAX) {
        log(`좌석 새로고침 한도(${this.REFRESH_MAX}번)에 닿음`);
        this.run.refreshCapped = true;
        return false;
      }
      const btn = [...document.querySelectorAll(SEL.seatRefresh)].find(isVisible)
        || [...document.querySelectorAll(SEL.planRefresh)].find(isVisible);
      if (!btn) {
        log('좌석 새로고침 버튼을 찾지 못함');
        return false;
      }
      this.run.refreshes++;
      realClick(btn);

      await sleep(this.REFRESH_SETTLE_MS);
      await this.waitState((x) => !x.loading, this.REFRESH_LOAD_MS);
      return Life.canAct();
    },

    timerLeftSec() {
      const el = document.querySelector(SEL.countdown);
      if (!el || !isVisible(el)) return null;
      const m = visibleText(el).match(/(\d{1,2})\s*:\s*(\d{2})/);
      return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
    },

    noteFail(state, reason, banner, waitable) {
      this.run.lastFail = { state, reason, banner };
      if (waitable) this.run.waitable = true;
      return 'none';
    },

    async directFlow() {
      const s = this.settings;
      this.run = { refreshes: 0, retakes: 0, avoid: [], alertCursor: 0, lastFail: null, waitable: false, refreshCapped: false };
      const rescans = Math.max(1, Math.min(5, parseInt(s.zoneRetryCount) || 1));
      const waiting = s.seatWait === true;
      const gap = Math.max(this.WAIT_MIN_MS, (parseFloat(s.seatWaitInterval) || 2) * 1000);

      await this.guardStart();
      try {
        for (let round = 0; ; round++) {
          if (!Life.canAct()) return;
          this.run.waitable = false;

          const r = await this.directPass(round === 0 ? rescans : 1, round > 0);
          if (r !== 'none' || !Life.canAct()) return;
          if (!waiting || !this.run.waitable) break;
          const w = await this.waitRound(round + 1, gap);
          if (w === 'stopped' || w === 'handed') return;
          if (w === 'end') break;
        }
        if (!Life.canAct()) return;
        if (this.stopOnAlert(await this.guardSync())) return;
        const f = this.run.lastFail || { state: 'tl_seat_failed', reason: '좌석을 찾지 못했어요', banner: '좌석을 직접 골라 주세요' };
        this.handOver(f.state, f.reason, f.banner);
      } finally {
        await this.guardStop();
      }
    },

    async directPass(rescans, quiet) {

      const tries = quiet ? 1 : this.gradeTries();
      const tried = [];
      for (let g = 0; g < tries; g++) {
        if (!Life.canAct()) return 'stopped';
        if (this.stopOnAlert(await this.guardSync())) return 'handed';
        if (!Life.canAct()) return 'stopped';
        const grade = await this.selectGrade(tried, quiet);
        if (!Life.canAct()) return 'stopped';
        if (!grade.ok) {

          if (g === 0) this.noteFail('tl_grade_failed', grade.reason, '등급을 직접 골라 주세요', grade.soldOut === true);
          return 'none';
        }
        tried.push(grade.id);
        if (g > 0 && !quiet) this.noteFallback(grade);

        const r = await this.directInGrade(grade, rescans);
        if (r !== 'none') return r;
      }
      return 'none';
    },

    async directInGrade(grade, rescans) {
      const mode = await this.chooseDirect(grade.id);
      if (!Life.canAct()) return 'stopped';
      if (mode === 'auto-only') {

        return this.noteFail('tl_manual_seat', `"${grade.name}"은(는) 자동배정만 되는 등급이에요`, '좌석을 직접 골라 주세요', false);
      }
      if (mode !== 'ok') {

        this.handOver('tl_manual_seat', '직접선택으로 넘어가지 못했어요. 안내 창이 떠 있으면 확인해 주세요', '좌석을 직접 골라 주세요');
        return 'handed';
      }

      for (let scan = 0; scan < rescans; scan++) {
        if (!Life.canAct()) return 'stopped';
        if (scan > 0) {
          updateState('tl_zone_rescan', `구역을 다시 훑는 중이에요 (${scan + 1}/${rescans})`);
          log(`구역 다시 훑기 ${scan + 1}/${rescans}`);
          if (!(await this.refreshSeats())) break;
        }
        const before = this.run.waitable;
        this.run.waitable = false;
        const r = await this.scanAndTake(grade);
        const worth = this.run.waitable;
        this.run.waitable = before || worth;
        if (r !== 'none') return r;
        if (!worth) break;
      }
      return 'none';
    },

    async scanAndTake(grade) {
      const s = this.settings;
      const count = Math.max(1, parseInt(s.seatCount) || 1);
      const adjacentOnly = s.preferConsecutive !== false;

      const state = await this.waitState((x) => x.gradeId != null, 3000);
      if (!Life.canAct()) return 'stopped';
      if (!state) {
        this.handOver('tl_seat_failed', '좌석 화면을 읽지 못했어요', '좌석을 직접 골라 주세요');
        return 'handed';
      }
      if (state.selectedCount > 0) {
        this.handOver('tl_manual_seat', '이미 고른 좌석이 있어서 손대지 않았어요', '좌석을 확인하고 다음단계를 눌러 주세요');
        return 'handed';
      }

      const ask = async (blockId) => {
        const end = Date.now() + this.SEAT_WAIT_MS;
        for (;;) {
          if (!Life.canAct()) return null;
          const last = Date.now() >= end;
          const r = await SchedulePage.exec('tlPickSeats', [{
            count, adjacentOnly,
            position: s.seatPosition || 'front',
            rows: s.preferredRows || '',
            targets: s.targetSeats || '',
            edgeTrim: parseFloat(s.edgeTrimPercent) || 0,
            avoid: this.run.avoid,

            waitLoading: !last,
            blockId: blockId === undefined ? null : blockId,
            waitMs: 0,
          }]);
          if (!r) return null;
          if (r.status !== 'not-ready' || last) return r;
          await sleep(200);
        }
      };

      const noZones = !state.blocks.length || !state.hasArea;
      let zones = [];
      if (!noZones) {
        zones = this.orderZones(state.blocks);
        log(`구역 ${state.blocks.length}개 중 볼 구역 ${zones.length}개: ${zones.map((z) => z.name).join(' / ') || '없음'}`);
        if (!zones.length) {
          const onlyStanding = state.blocks.every((b) => b.zone);
          return this.noteFail('tl_seat_failed',
            onlyStanding ? '이 등급은 비지정석이에요' : '볼 수 있는 구역이 없어요 (모두 매진이거나 설정에서 빠졌어요)',
            onlyStanding ? '매수를 직접 정해 주세요' : '좌석을 직접 골라 주세요',
            !onlyStanding);
        }

        await waitFor(() => [...document.querySelectorAll(SEL.zoneItem)].some(isVisible) ? true : null, 2500, 60);
      }

      for (;;) {
        if (!Life.canAct()) return 'stopped';
        if (this.stopOnAlert(await this.guardSync())) return 'handed';

        let result = null;
        let zoneName = '';
        let looked = 0;

        if (noZones) {

          updateState('tl_seat_pick', '좌석을 고르는 중이에요');
          result = await ask();
        } else {
          for (const z of zones.slice(0, this.ZONE_MAX)) {
            if (!Life.canAct()) return 'stopped';
            updateState('tl_zone_select', `${z.name} 구역을 보는 중이에요`);
            const entered = await this.enterZone(z);
            if (!Life.canAct()) return 'stopped';
            if (!entered) { log(`구역 "${z.name}"에 들어가지 못함 → 다음 구역`); continue; }
            looked++;

            const r = await ask(z.blockId);
            if (!Life.canAct()) return 'stopped';
            if (!r) { result = { status: 'error', reason: 'no-response' }; break; }
            if (r.status === 'none' || r.status === 'not-ready') {
              log(`구역 "${z.name}": 고를 자리 없음 (${r.reason || r.status})`);
              continue;
            }
            result = r;
            zoneName = z.name;
            break;
          }
        }
        if (!Life.canAct()) return 'stopped';

        const during = await this.guardSync();
        if (during.hard) { this.stopOnAlert(during); return 'handed'; }

        if (result && result.status === 'user') {
          this.handOver('tl_manual_seat', '이미 고른 좌석이 있어서 손대지 않았어요', '좌석을 확인하고 다음단계를 눌러 주세요');
          return 'handed';
        }
        if (result && result.status === 'limit') {
          this.handOver('tl_count_failed', `${count}매는 고를 수 없어요 (최대 ${result.max}매)`, '매수를 직접 정해 주세요');
          return 'handed';
        }
        if (result && result.status === 'blocked') {
          this.handOver('tl_seat_failed', '사이트가 좌석 선택을 받지 않았어요. 안내 창을 확인해 주세요', '좌석을 직접 골라 주세요');
          return 'handed';
        }
        if (result && result.status === 'error') {
          this.handOver('tl_seat_failed', '좌석을 고르다 문제가 생겼어요', '좌석을 직접 골라 주세요');
          return 'handed';
        }

        if (this.stopOnAlert(during)) return 'handed';

        if (!result || result.status !== 'picked') {
          const what = adjacentOnly && count > 1 ? `붙은 자리 ${count}석` : `빈 자리 ${count}석`;
          return this.noteFail('tl_seat_failed',
            looked || noZones ? `${what}을 찾지 못했어요` : '구역에 들어가지 못했어요',
            '좌석을 직접 골라 주세요', true);
        }

        const names = (result.seats || []).join(', ');
        const notes = [];
        if (result.scattered) notes.push('떨어진 자리');
        if (result.lonely) notes.push('옆에 한 자리가 남아요');
        updateState('tl_seat_done', `${count}석을 골랐어요`);
        sendLog(`💺 ${zoneName ? zoneName + ' ' : ''}${names}${notes.length ? ' (' + notes.join(', ') + ')' : ''}`, 'success');

        const out = await this.pressNext(grade, count, result);
        if (out !== 'taken') return out;

        if (this.run.retakes >= this.RETAKE_MAX) {
          this.handOver('tl_seat_failed', `선점에 ${this.run.retakes}번 실패해서 멈췄어요`, '좌석을 직접 골라 주세요');
          return 'handed';
        }

      }
    },

    async pressNext(grade, count, picked) {
      const visibleNext = () => [...document.querySelectorAll(SEL.planNext)].find(isVisible) || null;
      const ready = await waitFor(() => {
        const b = visibleNext();
        return b && b.classList.contains(SEL.planNextOnClass) ? b : null;
      }, 2000, 80);
      const nextBtn = ready || visibleNext();
      if (!Life.canAct()) return 'stopped';
      if (!nextBtn) {
        this.handOver('tl_next_failed', '다음단계 버튼을 찾지 못했어요', '좌석은 골라 두었어요. 다음단계를 직접 눌러 주세요');
        return 'handed';
      }

      const last = await SchedulePage.exec('tlSeatState');
      if (!Life.canAct()) return 'stopped';
      if (!last || !last.ok || last.selectedCount !== count) {
        this.handOver('tl_manual_seat', '고른 좌석이 바뀌었어요', '좌석을 확인하고 다음단계를 눌러 주세요');
        return 'handed';
      }

      if (this.stopOnAlert(await this.guardSync())) return 'handed';
      if (!Life.canAct()) return 'stopped';

      updateState('tl_next_step', '좌석 선점을 요청했어요');
      sendLog(`➡️ ${grade.name} ${count}석 선점을 요청했어요`, 'success');
      realClick(nextBtn);

      const end = Date.now() + this.NEXT_WAIT_MS;
      for (;;) {
        await sleep(150);

        const a = await this.guardSync();
        if (!Life.canAct()) return 'stopped';
        if (this.stopOnAlert(a)) return 'handed';
        if (a.taken > 0) {
          this.run.retakes++;
          (picked.ids || []).forEach((id) => { if (!this.run.avoid.includes(id)) this.run.avoid.push(id); });
          updateState('tl_seat_taken', `다른 사람이 먼저 잡았어요. 다시 고르는 중이에요 (${this.run.retakes}/${this.RETAKE_MAX})`);
          sendLog('↩️ 이미 선점된 좌석이에요. 다른 자리를 고르는 중이에요', 'warn');

          await this.waitState((x) => x.selectedCount === 0, 3000);
          return 'taken';
        }

        if (Date.now() >= end) return 'next';
      }
    },

    async waitRound(n, gap) {
      if (this.stopOnAlert(await this.guardSync())) return 'handed';
      if (!Life.canAct()) return 'stopped';

      const left = this.timerLeftSec();
      if (left !== null && left <= this.TIMER_STOP_SEC) {
        this.noteFail('tl_seat_wait_end', '좌석 선택 가능 시간이 거의 끝나서 좌석 대기를 멈췄어요', '좌석을 직접 골라 주세요', false);
        return 'end';
      }

      if (n === 1) sendLog(`⏳ 자리가 날 때까지 ${Math.round(gap / 100) / 10}초마다 새로고침하며 기다려요`, '');
      updateState('tl_seat_wait', `자리가 나기를 기다리는 중이에요 (${n}번째)`);

      const until = Date.now() + gap;
      while (Date.now() < until) {
        await sleep(Math.min(200, Math.max(1, until - Date.now())));
        if (!Life.canAct()) return 'stopped';
      }

      if (this.stopOnAlert(await this.guardSync())) return 'handed';
      if (!Life.canAct()) return 'stopped';

      if (!(await this.refreshSeats())) {
        if (!Life.canAct()) return 'stopped';
        this.noteFail('tl_seat_wait_end',
          this.run.refreshCapped ? `좌석을 ${this.REFRESH_MAX}번 다시 불러와서 좌석 대기를 멈췄어요` : '좌석 새로고침 버튼을 찾지 못했어요',
          '좌석을 직접 골라 주세요', false);
        return 'end';
      }

      this.run.avoid = [];
      return 'go';
    },
  };

  const ErrorPage = {
    MAX_RETRY: 5,
    RETRY_MS: 1000,
    RETRY_WINDOW_MS: 60000,

    kind() {
      const href = location.href;
      if (/netfunnel\.invalid\.key/i.test(href)) return 'invalid-key';
      const strong = document.querySelector('.error_box strong');
      const text = strong ? (strong.textContent || '') : '';
      if (/[?&]wait(?:[=&#]|$)/.test(location.search) || /오픈\s*전/.test(text)) return 'not-open';
      return 'other';
    },

    readRetry() {
      try {
        const v = JSON.parse(sessionStorage.getItem('__tl_direct_retry__') || 'null');
        if (v && Date.now() - v.t < this.RETRY_WINDOW_MS) return v.n || 0;
      } catch (e) {   }
      return 0;
    },
    bumpRetry() {
      const n = this.readRetry() + 1;
      try { sessionStorage.setItem('__tl_direct_retry__', JSON.stringify({ n, t: Date.now() })); } catch (e) {   }
      return n;
    },

    async isDirectWindow(armed) {
      if (window.name === '예매하기') return true;
      if (!armed.reserveTabId) return false;
      try {
        const me = await chrome.runtime.sendMessage({ action: 'tl-whoami' });
        return !!(me && me.tabId && me.tabId === armed.reserveTabId);
      } catch (e) {
        return false;
      }
    },

    async init(settings, armed) {
      if (armed.mode !== 'direct' || !armed.productId) return;
      if (!(await this.isDirectWindow(armed))) return;

      const kind = this.kind();
      log(`예매창이 오류 화면으로 돌아옴 (${kind})`);

      if (kind === 'not-open') {
        const tried = this.readRetry();
        if (tried < this.MAX_RETRY) {
          const n = this.bumpRetry();
          updateState('tl_direct_retry', `아직 오픈 전이에요. 다시 여는 중이에요 (${n}/${this.MAX_RETRY})`);
          showBanner(`아직 오픈 전이에요. 다시 여는 중이에요 (${n}/${this.MAX_RETRY})`, '#f59e0b');
          await sleep(this.RETRY_MS);
          if (!Life.canAct()) return;

          const still = await readArmed();
          if (!still || still.mode !== 'direct') return;
          location.replace('/reserve/product/' + armed.productId);
          return;
        }
        log(`"오픈 전"이 ${tried}번 이어짐 → 버튼 감시 방식으로 전환 요청`);
      }

      updateState('tl_direct_failed',
        kind === 'not-open' ? '아직 오픈 전이에요. 예매 버튼을 기다려요' : '예매창을 바로 열 수 없었어요. 예매 버튼을 기다려요',
        false);
      showBanner('이 창은 그대로 두세요. 상품 페이지의 예매 버튼이 열리면 자동으로 다시 들어와요', '#f59e0b');
      try {
        await chrome.runtime.sendMessage({ action: 'tl-direct-failed', reason: kind });
      } catch (e) {   }
    },
  };

  const PayingPage = {
    init(settings) {
      const key = (location.pathname.match(/\/reserve\/key\/([^/]+)/) || [])[1] || '';
      let already = false;
      try { already = sessionStorage.getItem('__tl_paying__') === key; } catch (e) {   }
      if (already) return;
      try { sessionStorage.setItem('__tl_paying__', key); } catch (e) {   }

      log('좌석 확보 → 자동화 종료');

      try { chrome.storage.local.remove('tlArmed'); } catch (e) {   }
      updateState('tl_ready_to_pay', '좌석을 잡았어요. 직접 결제해 주세요');
      showBanner('좌석을 잡았어요. 가격·결제를 직접 진행해 주세요', '#16a34a');
      sendLog('💳 좌석을 잡았어요. 여기서부터는 직접 진행해 주세요', 'success');
      if (settings.playSound !== false) playAlert(4);
    },
  };

  const Preflight = {

    loggedIn() {
      if (document.querySelector('a[href*="/auth/logout"]')) return true;
      if (document.querySelector('a[href*="/auth/login"]')) return false;
      return null;
    },

    run() {
      const btn = ProductPage.readButton();
      return {
        pageType: getPageType(),
        productId: getProductId(),
        loggedIn: this.loggedIn(),
        reserveButton: { found: !!btn.el, open: btn.open, label: btn.label, state: btn.state },
        hasScheduleUi: ProductPage.hasScheduleUi(),
        noScheduleNeeded: ProductPage.noScheduleNeeded(),
        dates: ProductPage.dayCells().length,
        rounds: ProductPage.timeButtons().length,
        queueActive: Queue.isActive(),
      };
    },
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'tl-collect-page-data') {
      const btn = ProductPage.readButton();
      const selectorHealth = Object.fromEntries([
        SEL.reserveBtn, SEL.productDateBox, SEL.productDay, SEL.productTimeList,
        SEL.productTimeBtn, SEL.schedCalendar, SEL.schedDateCell, SEL.schedRoundList,
        SEL.gradeList, SEL.zoneItem, SEL.queue, SEL.captchaArea, SEL.captchaInput,
      ].map((selector) => {
        try { return [selector, document.querySelectorAll(selector).length]; }
        catch (e) { return [selector, -1]; }
      }));
      sendResponse({
        success: true,
        data: {
          url: location.href,
          pageType: getPageType(),
          productId: getProductId(),
          scheduleId: getScheduleId(),
          mobile: isMobile(),
          title: document.title,
          reserveButton: { found: !!btn.el, open: btn.open, label: btn.label },
          queueActive: Queue.isActive(),
          selectorHealth,
        },
      });
      return;
    }

    if (msg.action === 'tl-stop-flow') {
      Life.stopFlow();
      sendResponse({ success: true });
      return;
    }

    if (msg.action === 'tl-preflight') {
      sendResponse({ success: true, data: Preflight.run() });
      return;
    }

    if (msg.action === 'tl-enter-now') {
      (async () => {
        if (running) {
          sendResponse({ success: true, note: 'already running' });
          return;
        }
        if (getPageType() !== 'product') {
          sendResponse({ success: false, error: 'not a product page' });
          return;
        }

        const armed = await readArmed();
        if (!armed || armed.mode === 'direct') {
          sendResponse({ success: false, error: armed ? 'direct mode' : 'not armed' });
          return;
        }
        Life.resumeFlow();
        sendResponse({ success: true });
        init();
      })();
      return true;
    }
  });

  let running = false;

  let lastPath = location.pathname + location.search;

  async function init() {
    if (running) {
      log('이미 자동화가 실행 중 → 중복 실행 건너뜀');
      return;
    }

    running = true;
    lastPath = location.pathname + location.search;

    try {
      const pageType = getPageType();
      if (pageType === 'other') return;

      if (Life.stopped) {

        log('정지 상태라 자동화를 시작하지 않음');
        return;
      }

      const settings = await loadSettings();
      if (!settings) {

        log('확장 프로그램이 꺼져 있어 자동화를 시작하지 않음');
        return;
      }

      if (!memberOk) {
        log('로그인이 필요해요 → 자동화를 시작하지 않음');
        return;
      }

      if (settings.flowMode === 'off' && pageType !== 'product' && pageType !== 'error') {
        log('자동화 꺼짐 (flowMode=off) → 예매창 안에서는 아무것도 하지 않음');
        return;
      }

      const armed = await readArmed();
      if (!armed) {
        log('자동화가 시작되지 않은 상태 → 아무것도 하지 않음 (타이머 시작 또는 "지금 진입" 필요)');
        return;
      }
      if (!Life.canAct()) return;

      log(`페이지 타입=${pageType}, flowMode=${settings.flowMode || 'entry'}, URL=${location.href}`);

      if (pageType === 'reserve') {
        await ReservePage.init(settings);
      } else if (pageType === 'schedule') {
        await SchedulePage.init(settings, armed);
      } else if (pageType === 'product') {
        await ProductPage.init(settings, armed);
      } else if (pageType === 'paying') {
        PayingPage.init(settings);
      } else if (pageType === 'error') {
        await ErrorPage.init(settings, armed);
      }
    } catch (e) {
      warn('자동화 중 오류:', e && e.message);
      updateState('tl_error', `문제가 생겼어요: ${e && e.message}`, true);
    } finally {
      running = false;
    }
  }

  function watchSpaNavigation() {
    const fire = () => {
      if (!Life.alive()) return;
      const now = location.pathname + location.search;
      if (now === lastPath) return;
      log(`SPA 경로 변경 감지: ${lastPath} → ${now}`);
      lastPath = now;
      running = false;
      setTimeout(init, 300);
    };

    window.addEventListener('popstate', fire);
    Life.setInterval(fire, 1000);
  }

  watchSpaNavigation();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
