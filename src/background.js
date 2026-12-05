

importScripts('member.js');

const member = Member.create({
  storage: chrome.storage.local,
  fetch: (url, init) => fetch(url, init),
});

function authReject(r) {
  return { success: false, needLogin: true, error: (r && r.error) || Member.NEED_LOGIN };
}

const ALARM_NAME = 'melonTicketRefresh';
const WATCHDOG_ALARM = 'melonWatchdog';
const OFFSCREEN_PATH = 'src/ocr/offscreen.html';
let refreshTimeout = null;
let keepAliveInterval = null;
let isExecuting = false;
let offscreenCreating = null;

async function ensureOffscreenDocument() {

  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
  });

  if (existingContexts.length > 0) return;

  if (offscreenCreating) {
    await offscreenCreating;
    return;
  }

  offscreenCreating = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['DOM_PARSER'],
    justification: 'CAPTCHA 이미지 전처리 및 Tesseract.js OCR 실행',
  });

  await offscreenCreating;
  offscreenCreating = null;
  console.log('[멜론타이머] Offscreen document 생성 완료');
}

async function preloadOCR() {
  try {
    await ensureOffscreenDocument();
    const response = await chrome.runtime.sendMessage({ action: 'ocr-init' });
    if (response && response.success) {
      console.log('[멜론타이머] OCR 엔진 사전 로딩 완료');
      sendLog('보안문자 인식 엔진이 준비됐어요');
    }
  } catch (err) {
    console.warn('[멜론타이머] OCR 사전 로딩 실패 (나중에 재시도됨):', err.message);
  }
}

function splitDataUrl(imageData) {
  if (!imageData || !imageData.startsWith('data:')) {
    return { data: imageData, mediaType: 'image/png' };
  }
  const comma = imageData.indexOf(',');
  const header = imageData.substring(0, comma);
  const typeMatch = header.match(/data:([^;]+)/);
  return {
    data: imageData.substring(comma + 1),
    mediaType: typeMatch ? typeMatch[1] : 'image/png',
  };
}

async function callClaudeVisionOCR(imageData, apiKey, opts) {
  opts = opts || {};
  const expected = opts.expectedLength || 0;
  const charset = opts.charset || 'uppercase letters A-Z and digits 0-9';

  const main = splitDataUrl(imageData);
  const content = [];

  content.push({ type: 'text', text: 'Image 1 — the original CAPTCHA:' });
  content.push({
    type: 'image',
    source: { type: 'base64', media_type: main.mediaType, data: main.data },
  });

  if (opts.cleanedImage) {
    const cleaned = splitDataUrl(opts.cleanedImage);
    content.push({
      type: 'text',
      text: 'Image 2 — the same CAPTCHA after background removal. '
        + 'Use it to cross-check Image 1. It can drop or distort strokes, '
        + 'so trust Image 1 when the two disagree.',
    });
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: cleaned.mediaType, data: cleaned.data },
    });
  }

  content.push({
    type: 'text',
    text: [
      'Read the characters in this CAPTCHA.',
      '',
      'What makes it hard:',
      '- The characters are white on a colorful gradient photo background.',
      '- Some characters are solid white; others are hollow outlines only.',
      '- Each character is independently rotated and skewed.',
      '- Thin diagonal streaks and one long wavy curve cross the image.',
      '  Those are decoration, never characters.',
      '',
      'Rules:',
      `- The answer uses only ${charset}.`,
      expected ? `- The answer is exactly ${expected} characters long.` : '',
      '- Read strictly left to right.',
      '- Watch out for look-alikes: O/0, I/1/L, S/5, Z/2, B/8, G/6, U/V.',
      '',
      'Reply with JSON only, no other text:',
      '{"best":"XXXXX","alt":"YYYYY","confidence":0-100}',
      '"alt" is your second-best reading (use "" if you have none).',
    ].filter(Boolean).join('\n'),
  });

  console.log('[티켓매크로] Claude Vision 호출 (원본 %d바이트%s)',
    main.data.length, opts.cleanedImage ? ' + 전처리본' : '');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-5',
      max_tokens: 200,
      temperature: 0,
      messages: [{ role: 'user', content }],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Claude API 오류 (${response.status}): ${errText}`);
  }

  const json = await response.json();
  const raw = (json.content && json.content[0] && json.content[0].text) || '';

  const clean = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  let best = '', alt = '', confidence = 90;
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]);
      best = clean(parsed.best);
      alt = clean(parsed.alt);
      if (typeof parsed.confidence === 'number') {
        confidence = Math.max(0, Math.min(100, parsed.confidence));
      }
    }
  } catch (e) {
    console.warn('[티켓매크로] Claude 응답 JSON 파싱 실패, 원문에서 추출합니다');
  }

  if (!best) {

    const rawTokens = raw.split(/[\s"'`,.:;{}\[\]()]+/).filter(Boolean);

    const pick = (list) => {
      if (expected) {
        const exact = list.filter((t) => clean(t).length === expected);

        if (exact.length) return clean(exact[exact.length - 1]);
      }
      const plausible = list.filter((t) => {
        const c = clean(t);
        return c.length >= 3 && c.length <= 8;
      });
      return plausible.length ? clean(plausible[plausible.length - 1]) : '';
    };

    best = pick(rawTokens.filter((t) => /^[A-Z0-9]+$/.test(t)));

    if (!best) best = pick(rawTokens.filter((t) => /\d/.test(t)));

    if (!best) best = pick(rawTokens);

    if (best) console.log(`[티켓매크로] 원문에서 추출: "${best}"`);
  }

  console.log(`[티켓매크로] Claude Vision 결과: best="${best}" alt="${alt}" conf=${confidence}`);

  return {
    success: !!best,
    text: best,
    alt,
    confidence,
    engine: 'claude',
  };
}

function autoCallCodeFunc(dateIdx, timeIdx) {
  var date = dateIdx;
  var time = timeIdx;
  var MAX_WAIT = 30000;
  var startTime = Date.now();

  function reportFlowState(state) {
    try {
      window.postMessage({ type: '__melon_timer_flow__', state: state }, '*');
    } catch(e) {}
  }

  reportFlowState('selecting_date');

  require(["js/app/performance/service/reservationService"], function(reservationService) {
    var ready = false;

    async function timer1() {

      if (Date.now() - startTime > MAX_WAIT) {
        console.warn('[멜론타이머] ⚠️ 날짜 대기 타임아웃 (' + MAX_WAIT + 'ms)');
        clearInterval(tt);
        return;
      }
      console.log('[멜론타이머] 날짜 대기 중... (index: ' + date + ')');
      if (document.querySelectorAll('li.item_date')[date] != null) {
        await setting();
        document.querySelectorAll('li.item_date')[date].click();
        console.log('[멜론타이머] ✅ 날짜 선택 완료');
        reportFlowState('selecting_time');
        ready = true;
        clearInterval(tt);
      }
    }

    function timer2() {

      if (Date.now() - startTime > MAX_WAIT) {
        console.warn('[멜론타이머] ⚠️ 시간 대기 타임아웃 (' + MAX_WAIT + 'ms)');
        clearInterval(ss);
        return;
      }
      console.log('[멜론타이머] 시간 대기 중... (index: ' + time + ')');
      if (document.querySelectorAll('li.item_time')[time] != null && ready) {
        document.querySelectorAll('li.item_time')[time].click();
        console.log('[멜론타이머] ✅ 시간 선택 완료');
        reportFlowState('clicking_reserve');
        var greenBtn = document.querySelector('.button.btColorGreen');
        if (greenBtn) {
          greenBtn.click();
          console.log('[멜론타이머] ✅ 예매하기 버튼 클릭! 진입 완료!');
          reportFlowState('waiting_popup');
        } else {
          console.warn('[멜론타이머] ⚠️ 예매하기 버튼을 찾을 수 없습니다.');
        }
        clearInterval(ss);
      }
    }

    async function setting() {
      return new Promise(function(resolve) {
        $(document).off("click", "#ticketReservation_Btn").on("click", "#ticketReservation_Btn", function(ev) {
          var $this = $(this);
          var paramsObj = {};
          paramsObj.prodId = $this.attr("data-prodid");
          paramsObj.prodTypeCode = $this.attr("data-prodtypecode");
          paramsObj.pocCode = commonCode.POC_CODE_PC;
          paramsObj.btnType = "B";
          paramsObj.autheTypeCode = $this.attr("data-autheTypeCode") != "" ? $this.attr("data-autheTypeCode") : $("#tciketProcessBox_preSaleAutheTypeCode").val();
          paramsObj.authYn = $this.attr("data-authyn");
          paramsObj.processType = commonCode.RESERVATION_CLASS_TYPE_DEFAULT;
          reservationService.service.reservationInit(paramsObj);
        });
        console.log('[멜론타이머] ✅ 버튼 세팅 완료');
        resolve();
      });
    }

    var tt = setInterval(timer1, 5);
    var ss = setInterval(timer2, 100);
  });
}

function mwCollectGlobals() {
  var collected = {};
  try {
    var varNames = ['prodData','seatData','typeData','schData','gradeData',
                    'APIURL','POCURL','CTX','lmt','campingYn','isLottery',
                    'trafficCtrlYn'];
    for (var i = 0; i < varNames.length; i++) {
      var n = varNames[i];
      if (typeof window[n] !== 'undefined') {
        collected[n] = JSON.parse(JSON.stringify(window[n]));
      }
    }
    try {
      var chkcapt = sessionStorage.getItem('chkcapt');
      if (chkcapt) collected.__chkcapt = chkcapt;
    } catch(se) {}
    if (typeof Captcha !== 'undefined') {
      collected.__captchaDataKey = Captcha.dataKey || '';
    }
    try {
      if (typeof NetFunnel !== 'undefined') {
        collected.__netfunnel = {};
        if (NetFunnel.gLastData) {
          collected.__netfunnel.nwait = NetFunnel.gLastData.nwait;
          collected.__netfunnel.time_left = NetFunnel.gLastData.time_left;
          collected.__netfunnel.tps = NetFunnel.gLastData.tps;
        }
        if (typeof NetFunnel.TS_BYPASS !== 'undefined') {
          collected.__netfunnel.TS_BYPASS = NetFunnel.TS_BYPASS;
        }
      }
    } catch(ne) {}
  } catch(e) {
    collected.__error = e.message;
  }
  return collected;
}

function mwClearMProtect() {
  try {
    sessionStorage.removeItem('NFMPT.data');
    sessionStorage.removeItem('NFMPT.stdData');
    sessionStorage.removeItem('NFMPT.lastTime');
    sessionStorage.removeItem('NFMPT.reqCnt');
    console.log('[멜론타이머] MProtect 데이터 클리어 완료');
    return true;
  } catch(e) { return false; }
}

function mwAliveNotice() {
  try {
    var ctrl = document.querySelector('input[name="trafficCtrlYn"]');
    if (ctrl && ctrl.value === 'Y' && typeof NetFunnel_aliveNotice === 'function') {
      NetFunnel_aliveNotice();
      console.log('[멜론타이머] NetFunnel aliveNotice 호출');
      return true;
    }
    return false;
  } catch(e) { return false; }
}

function mwReadQueueState() {
  var state = { isActive: false, nwait: 0, time_left: 0, tps: 0, isPopupVisible: false };
  try {
    var ctrl = document.querySelector('input[name="trafficCtrlYn"]');
    state.trafficCtrlYn = ctrl ? ctrl.value : 'N';
    state.isActive = (state.trafficCtrlYn === 'Y');
    if (typeof NetFunnel !== 'undefined' && NetFunnel.gLastData) {
      var d = NetFunnel.gLastData;
      state.nwait = parseInt(d.nwait) || 0;
      state.time_left = parseInt(d.time_left) || 0;
      state.tps = parseFloat(d.tps) || 0;
    }
    var popup = document.getElementById('NetFunnel_Loading_Popup');
    if (popup) {
      var style = window.getComputedStyle(popup);
      var rect = popup.getBoundingClientRect();
      state.isPopupVisible = (style.display !== 'none' && rect.width > 0 && rect.height > 0);
    }
  } catch(e) {
    state.error = e.message;
  }
  return state;
}

function mwSelectGrade(gradeIndex) {
  var result = { success: false };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe || !iframe.contentDocument) return result;
    var doc = iframe.contentDocument;

    var gradeRows = doc.querySelectorAll('#divGradeSummary tr[id^="gd"]');
    if (gradeRows.length === 0) {

      gradeRows = doc.querySelectorAll('.list_grade li');
    }
    if (gradeRows.length === 0) {
      gradeRows = doc.querySelectorAll('input[name="seatGradeNo"]');
    }

    try {
      var staleZones = doc.querySelectorAll('li[onclick*="selectedBlock"]');
      for (var sz = 0; sz < staleZones.length; sz++) staleZones[sz].setAttribute('data-mtt-stale', '1');
    } catch (se) {}

    if (gradeRows.length > gradeIndex) {
      var target = gradeRows[gradeIndex];
      target.click();
      result.success = true;
      var gradeName = '';
      try {
        var nameCell = target.querySelector('.seat_name, td:nth-child(2)');
        if (nameCell) gradeName = nameCell.textContent.trim();
      } catch(e) {}
      result.selectedName = gradeName;
      console.log('[멜론타이머] 등급 선택 완료: index=' + gradeIndex + ' "' + gradeName + '"');
    } else if (gradeRows.length <= 1 && gradeRows.length > 0) {
      gradeRows[0].click();
      result.success = true;
      console.log('[멜론타이머] 등급 1개 → 자동 선택');
    } else if (gradeRows.length === 0) {

      result.success = true;
      console.log('[멜론타이머] 등급 요소 없음 → 스킵');
    } else {
      console.warn('[멜론타이머] 등급 인덱스 범위 초과: ' + gradeIndex + '/' + gradeRows.length);
    }
  } catch(e) {
    console.error('[멜론타이머] 등급 선택 오류:', e);
  }
  return result;
}

function mwSmartSelectGrade(options) {
  var result = { success: false, grades: [], selectedIndex: -1, selectedName: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe || !iframe.contentDocument) return result;
    var doc = iframe.contentDocument;

    var gradeItems = doc.querySelectorAll('#divGradeSummary tr[id^="gd"]');
    if (gradeItems.length === 0) {
      gradeItems = doc.querySelectorAll('.list_grade li');
    }
    if (gradeItems.length === 0) {
      gradeItems = doc.querySelectorAll('input[name="seatGradeNo"]');
    }

    var grades = [];
    for (var i = 0; i < gradeItems.length; i++) {
      var el = gradeItems[i];
      var name = '';
      var price = 0;

      var nameCell = el.querySelector('.seat_name, td:nth-child(2)');
      var priceCell = el.querySelector('.price, td:nth-child(3)');
      var remainCell = el.querySelector('.seat_remain, td:nth-child(4)');

      if (nameCell) name = nameCell.textContent.trim();
      if (priceCell) {
        var priceMatch = priceCell.textContent.match(/([0-9,]+)\s*원/);
        if (priceMatch) price = parseInt(priceMatch[1].replace(/,/g, ''));
      }
      if (!name) name = (el.textContent || el.innerText || '').trim();
      if (!price) {
        var fallbackPrice = name.match(/([0-9,]+)\s*원/);
        if (fallbackPrice) price = parseInt(fallbackPrice[1].replace(/,/g, ''));
      }

      var remainText = remainCell ? remainCell.textContent.trim() : '';
      var isSoldOut = el.classList.contains('sold_out') ||
                      el.classList.contains('disabled') ||
                      name.includes('매진') ||
                      remainText === '0석';

      grades.push({ index: i, name: name, price: price, soldOut: isSoldOut, element: el });
    }
    result.grades = grades.map(function(g) { return { index: g.index, name: g.name, price: g.price, soldOut: g.soldOut }; });

    console.log('[멜론타이머] 등급 목록 (' + grades.length + '개): ' +
      grades.map(function(g) { return g.name + '(' + g.price + ')'; }).join(', '));

    var available = grades.filter(function(g) { return !g.soldOut; });
    if (available.length === 0) {

      if (grades.length > 0 && grades.every(function(g) { return g.soldOut; })) {
        result.allSoldOut = true;
        return result;
      }
      available = grades;
    }

    var exclude = options.exclude || [];
    if (exclude.length > 0) {
      var filtered = available.filter(function(g) {
        return exclude.indexOf(g.index) === -1;
      });
      console.log('[멜론타이머] 등급 제외 목록 [' + exclude.join(',') + '] → ' +
        filtered.length + '개 남음');
      if (filtered.length === 0) {
        result.exhausted = true;
        return result;
      }
      available = filtered;
    }

    var targetIdx = -1;

    if (options.mode === 'keyword' && options.keywords && options.keywords.length > 0) {
      for (var k = 0; k < options.keywords.length; k++) {
        var kw = options.keywords[k].toUpperCase();
        for (var a = 0; a < available.length; a++) {
          if (available[a].name.toUpperCase().indexOf(kw) !== -1) {
            targetIdx = available[a].index;
            break;
          }
        }
        if (targetIdx >= 0) break;
      }
    } else if (options.mode === 'price') {
      available.sort(function(a, b) {
        return options.priceOrder === 'highest' ? (b.price - a.price) : (a.price - b.price);
      });
      targetIdx = available[0].index;
    }

    if (targetIdx < 0) {
      var fb = options.fallbackIndex;
      var fbUsable = (fb != null && fb < gradeItems.length && exclude.indexOf(fb) === -1);
      if (fbUsable) {
        targetIdx = fb;
      } else {

        var byPrice = available.slice().sort(function(a, b) { return b.price - a.price; });
        targetIdx = byPrice[0].index;
      }
    }

    try {
      var staleZones = doc.querySelectorAll('li[onclick*="selectedBlock"]');
      for (var sz = 0; sz < staleZones.length; sz++) staleZones[sz].setAttribute('data-mtt-stale', '1');
    } catch (se) {}

    var target = gradeItems[targetIdx];
    target.click();

    result.success = true;
    result.selectedIndex = targetIdx;
    result.selectedName = grades[targetIdx].name;
    console.log('[멜론타이머] 스마트 등급 선택 완료: "' + grades[targetIdx].name + '" (index=' + targetIdx + ', mode=' + options.mode + ')');
  } catch(e) {
    console.error('[멜론타이머] 스마트 등급 선택 오류:', e);
  }
  return result;
}

function mwSelectSeat(options) {
  var seatCount = (typeof options === 'object') ? (options.seatCount || 1) : (options || 1);
  var preferConsecutive = (typeof options === 'object') ? !!options.preferConsecutive : false;
  var seatPosition = (typeof options === 'object') ? (options.seatPosition || 'balanced') : 'balanced';
  var preferredRows = (typeof options === 'object') ? (options.preferredRows || '') : '';
  var targetSeats = (typeof options === 'object') ? (options.targetSeats || '') : '';
  var edgeTrimPercent = (typeof options === 'object') ? (options.edgeTrimPercent ?? 12) : 12;

  var wStage, wCenter, wRow;
  if (seatPosition === 'stage') { wStage = 0.6; wCenter = 0.2; wRow = 0.2; }
  else if (seatPosition === 'center') { wStage = 0.2; wCenter = 0.6; wRow = 0.2; }
  else if (seatPosition === 'front') { wStage = 0.85; wCenter = 0.1; wRow = 0.05; }
  else if (seatPosition === 'back') { wStage = 0.0; wCenter = 0.6; wRow = 0.4; }
  else { wStage = 0.4; wCenter = 0.4; wRow = 0.2; }

  var targetSeatList = [];
  if (targetSeats) {
    var parts = targetSeats.split(',');
    for (var ti = 0; ti < parts.length; ti++) {
      var tpart = parts[ti].trim();
      var tmatch = tpart.match(/([A-Za-z0-9]+)\s*[열행렬]\s*(\d+)\s*[번석]?/);
      if (tmatch) {
        targetSeatList.push({ rn: tmatch[1].toUpperCase(), gn: parseInt(tmatch[2]) });
      }
    }
    if (targetSeatList.length > 0) {
      console.log('[멜론타이머] 특정 좌석 지정: ' + targetSeatList.map(function(t) { return t.rn + '열 ' + t.gn + '번'; }).join(', '));
    }
  }

  var preferredRowSet = {};
  if (preferredRows) {
    var rp = preferredRows.trim();
    var rangeParts = rp.split('-');
    if (rangeParts.length === 2) {
      var rs = rangeParts[0].trim(), re = rangeParts[1].trim();
      if (/^[A-Za-z]$/.test(rs) && /^[A-Za-z]$/.test(re)) {
        var cs = rs.toUpperCase().charCodeAt(0), ce = re.toUpperCase().charCodeAt(0);
        for (var c = Math.min(cs, ce); c <= Math.max(cs, ce); c++) {
          preferredRowSet[String.fromCharCode(c)] = true;
        }
      } else if (/^\d+$/.test(rs) && /^\d+$/.test(re)) {
        var ns = parseInt(rs), ne = parseInt(re);
        for (var n = Math.min(ns, ne); n <= Math.max(ns, ne); n++) {
          preferredRowSet[String(n)] = true;
        }
      }
    }
  }
  var hasRowPref = Object.keys(preferredRowSet).length > 0;

  var result = { success: false, manual: false, consecutive: false, conflictCount: 0 };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe || !iframe.contentDocument) return result;
    var doc = iframe.contentDocument;
    var iframeWin;
    try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }

    var seatConflictDetected = false;
    var conflictCount = 0;
    var origAlert = null;
    var origIframeAlert = null;
    try {

      origAlert = window.alert;
      window.alert = function(msg) {
        if (msg && (msg.indexOf('이미 선택') >= 0 || msg.indexOf('already') >= 0 ||
            msg.indexOf('선택된 좌석') >= 0 || msg.indexOf('선택할 수 없') >= 0 ||
            msg.indexOf('다른 고객') >= 0 || msg.indexOf('예매 가능한 좌석') >= 0)) {
          seatConflictDetected = true;
          conflictCount++;
          console.log('[멜론타이머] ⚠️ 좌석 충돌 감지 (' + conflictCount + '회): ' + msg);
          return;
        }

        origAlert.call(window, msg);
      };
    } catch(alertErr) {}
    try {

      if (iframeWin) {
        origIframeAlert = iframeWin.alert;
        iframeWin.alert = function(msg) {
          if (msg && (msg.indexOf('이미 선택') >= 0 || msg.indexOf('already') >= 0 ||
              msg.indexOf('선택된 좌석') >= 0 || msg.indexOf('선택할 수 없') >= 0 ||
              msg.indexOf('다른 고객') >= 0 || msg.indexOf('예매 가능한 좌석') >= 0)) {
            seatConflictDetected = true;
            conflictCount++;
            console.log('[멜론타이머] ⚠️ iframe 좌석 충돌 감지 (' + conflictCount + '회): ' + msg);
            return;
          }
          if (origIframeAlert) origIframeAlert.call(iframeWin, msg);
        };
      }
    } catch(ifrAlertErr) {}

    function resetConflictFlag() { seatConflictDetected = false; }

    function restoreAlerts() {
      try { if (origAlert) window.alert = origAlert; } catch(e) {}
      try { if (origIframeAlert && iframeWin) iframeWin.alert = origIframeAlert; } catch(e) {}
    }

    var isCamping = false;
    try { isCamping = (typeof campingYn !== 'undefined' && campingYn === 'Y'); } catch(e) {}
    try {
      if (!isCamping && iframeWin && iframeWin.campingYn === 'Y') isCamping = true;
    } catch(e) {}

    if (!isCamping) {
      var hasSeatCntSelect = !!doc.querySelector('select[name="seatCnt"], select[id*="seatCnt"], .select_count select');
      var hasCanvas = !!doc.querySelector('#ez_canvas svg, svg');
      if (hasSeatCntSelect && !hasCanvas) isCamping = true;
    }

    if (isCamping) {

      var sel = doc.querySelector('select[name="seatCnt"], select[id*="seatCnt"], .select_count select');
      if (sel) {
        sel.value = String(seatCount);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        console.log('[멜론타이머] 비지정석(Standing) 매수 설정: ' + seatCount);
      }
      var confirmBtn = doc.querySelector('.btn_camping_confirm, .btColorGreen, button[id*="btnConfirm"]');
      if (confirmBtn) confirmBtn.click();
      result.success = true;
      result.standing = true;
    } else {

      var seats = [];
      var paper = null;
      try { paper = iframeWin ? iframeWin.ezCusPaper : null; } catch(e) {}

      function isDisabledColor(fillStr) {
        if (!fillStr) return false;
        var upper = fillStr.toUpperCase().trim();

        if (upper === '#DDDDDD' || upper === '#DDD' || upper === '#CCCCCC' ||
            upper === '#CCC' || upper === '#999999' || upper === '#999' ||
            upper === '#EEEEEE' || upper === '#EEE' || upper === '#D3D3D3' ||
            upper === '#C0C0C0' || upper === '#AAAAAA' || upper === '#AAA') return true;

        var rgbMatch = upper.match(/RGB\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (rgbMatch) {
          var r = parseInt(rgbMatch[1]), g = parseInt(rgbMatch[2]), b = parseInt(rgbMatch[3]);

          if (Math.abs(r - g) < 15 && Math.abs(g - b) < 15 && r >= 150) return true;
        }
        return false;
      }

      function seatCenter(el) {
        var cx = (el.attrs.x || 0) + (el.attrs.width || 0) / 2;
        var cy = (el.attrs.y || 0) + (el.attrs.height || 0) / 2;
        try {
          var m = el.matrix;
          if (m && typeof m.x === 'function' && typeof m.y === 'function') {
            var tx = m.x(cx, cy), ty = m.y(cx, cy);
            if (isFinite(tx) && isFinite(ty)) return { x: tx, y: ty };
          }
        } catch (me) {}
        return { x: cx, y: cy };
      }

      function isSeatSize(w, h) {

        return w >= 8 && w <= 16 && h >= 8 && h <= 16 && Math.abs(w - h) <= 2;
      }

      if (paper && paper.bottom) {
        var elNode = paper.bottom;
        var seatSizeFreq = {};
        var tempSeats = [];
        while (elNode) {
          if (elNode.type === 'rect') {
            var ew = elNode.attrs.width, eh = elNode.attrs.height;
            if (isSeatSize(ew, eh)) {
              var sid = elNode.id;
              if (sid && typeof sid === 'string' && sid.length > 0) {
                var fill = (elNode.attrs.fill || '');
                if (!isDisabledColor(fill)) {
                  var fo = elNode.attrs['fill-opacity'];
                  if (fo === undefined || fo === null || parseFloat(fo) >= 0.5) {
                    var rn = '', gnVal = 0, snm = '';
                    try { rn = elNode.data('rn') || ''; } catch(de) {}
                    try { gnVal = parseInt(elNode.data('gn')) || 0; } catch(de) {}
                    try { snm = elNode.data('snm') || ''; } catch(de) {}
                    var tc = seatCenter(elNode);
                    tempSeats.push({
                      node: elNode.node, id: sid,
                      x: elNode.attrs.x || 0, y: elNode.attrs.y || 0,
                      w: ew, h: eh,
                      rn: rn, gn: gnVal, snm: snm,
                      px: tc.x, py: tc.y,
                    });
                    var sizeKey = Math.round(ew) + 'x' + Math.round(eh);
                    seatSizeFreq[sizeKey] = (seatSizeFreq[sizeKey] || 0) + 1;
                  }
                }
              }
            }
          }
          elNode = elNode.next;
        }

        var dominantSize = '';
        var maxFreq = 0;
        for (var sk in seatSizeFreq) {
          if (seatSizeFreq[sk] > maxFreq) { maxFreq = seatSizeFreq[sk]; dominantSize = sk; }
        }
        if (dominantSize && maxFreq >= 5) {
          var dParts = dominantSize.split('x');
          var dw = parseInt(dParts[0]), dh = parseInt(dParts[1]);
          for (var ti = 0; ti < tempSeats.length; ti++) {
            if (Math.abs(tempSeats[ti].w - dw) <= 2 && Math.abs(tempSeats[ti].h - dh) <= 2) {
              seats.push(tempSeats[ti]);
            }
          }
          console.log('[멜론타이머] Raphael paper 좌석 수집: ' + seats.length + '석 (기준 크기: ' + dominantSize + ', 후보 ' + tempSeats.length + ')');
        } else {
          seats = tempSeats;
          console.log('[멜론타이머] Raphael paper 좌석 수집: ' + seats.length + '석 (크기 분류 불가, 전체 사용)');
        }
      }

      if (seats.length === 0) {
        var svgContainer = doc.querySelector('#ez_canvas svg') || doc.querySelector('svg');
        if (!svgContainer) {
          result.manual = true;
          console.warn('[멜론타이머] 좌석맵 없음 → 수동 선택 필요');
          return result;
        }
        var allRects = svgContainer.querySelectorAll('rect');
        var domSizeFreq = {};
        var domTemp = [];
        for (var di = 0; di < allRects.length; di++) {
          var rect = allRects[di];
          var rw = parseFloat(rect.getAttribute('width'));
          var rh = parseFloat(rect.getAttribute('height'));
          if (!isSeatSize(rw, rh)) continue;
          var dsid = rect.id;
          if (!dsid || dsid === 'null') continue;
          var dfill = rect.getAttribute('fill') || '';
          if (isDisabledColor(dfill)) continue;
          var dfo = rect.getAttribute('fill-opacity');
          if (dfo && parseFloat(dfo) < 0.5) continue;
          domTemp.push({
            node: rect, id: dsid,
            x: parseFloat(rect.getAttribute('x')) || 0,
            y: parseFloat(rect.getAttribute('y')) || 0,
            w: rw, h: rh,
            rn: '', gn: 0, snm: '',
          });
          var dsk = Math.round(rw) + 'x' + Math.round(rh);
          domSizeFreq[dsk] = (domSizeFreq[dsk] || 0) + 1;
        }

        var domDominant = '';
        var domMax = 0;
        for (var dk in domSizeFreq) {
          if (domSizeFreq[dk] > domMax) { domMax = domSizeFreq[dk]; domDominant = dk; }
        }
        if (domDominant && domMax >= 5) {
          var ddp = domDominant.split('x');
          var ddw = parseInt(ddp[0]), ddh = parseInt(ddp[1]);
          for (var dti = 0; dti < domTemp.length; dti++) {
            if (Math.abs(domTemp[dti].w - ddw) <= 2 && Math.abs(domTemp[dti].h - ddh) <= 2) {
              seats.push(domTemp[dti]);
            }
          }
        } else {
          seats = domTemp;
        }
        console.log('[멜론타이머] DOM 폴백 좌석 수집: ' + seats.length + '석');
      }

      if (seats.length === 0) {
        result.manual = true;
        console.warn('[멜론타이머] 가용 좌석 없음 → 수동 선택 필요');
        return result;
      }

      var allSeats = [];
      var seatPitch = 0;
      var rnUsable = false;

      if (paper && paper.bottom) {
        var allEl = paper.bottom;
        while (allEl) {
          if (allEl.type === 'rect') {
            var aw2 = allEl.attrs.width, ah2 = allEl.attrs.height;
            if (isSeatSize(aw2, ah2) && allEl.id && typeof allEl.id === 'string' && allEl.id.length > 0) {
              var aRn2 = '';
              var aGn2 = 0;
              try { aRn2 = allEl.data('rn') || ''; } catch(ae) {}
              try { aGn2 = parseInt(allEl.data('gn')) || 0; } catch(ae) {}
              var aC = seatCenter(allEl);
              allSeats.push({
                x: allEl.attrs.x || 0,
                y: allEl.attrs.y || 0,
                w: aw2, h: ah2,
                rn: String(aRn2), gn: aGn2,
                px: aC.x, py: aC.y,
              });
            }
          }
          allEl = allEl.next;
        }
      } else {

        try {
          var allSvg = doc.querySelector('#ez_canvas svg') || doc.querySelector('svg');
          var allDomRects = allSvg ? allSvg.querySelectorAll('rect') : [];
          for (var adi = 0; adi < allDomRects.length; adi++) {
            var adw = parseFloat(allDomRects[adi].getAttribute('width'));
            var adh = parseFloat(allDomRects[adi].getAttribute('height'));
            if (!isSeatSize(adw, adh)) continue;
            if (!allDomRects[adi].id || allDomRects[adi].id === 'null') continue;
            var adx = parseFloat(allDomRects[adi].getAttribute('x')) || 0;
            var ady = parseFloat(allDomRects[adi].getAttribute('y')) || 0;
            allSeats.push({ x: adx, y: ady, w: adw, h: adh, rn: '', gn: 0, px: adx + adw / 2, py: ady + adh / 2 });
          }
        } catch (ade) {}
      }

      for (var npi = 0; npi < seats.length; npi++) {
        if (typeof seats[npi].px !== 'number') {
          seats[npi].px = seats[npi].x + seats[npi].w / 2;
          seats[npi].py = seats[npi].y + seats[npi].h / 2;
        }
        seats[npi].rn = String(seats[npi].rn || '');
      }

      function medianNearest(list, sameRowOnly) {
        var CELL = 40, grid = {}, i, j;
        for (i = 0; i < list.length; i++) {
          var gk = Math.floor(list[i].px / CELL) + ':' + Math.floor(list[i].py / CELL);
          (grid[gk] || (grid[gk] = [])).push(i);
        }
        var found = [];
        for (i = 0; i < list.length; i++) {
          var a = list[i];
          if (sameRowOnly && !a.rn) continue;
          var gx = Math.floor(a.px / CELL), gy = Math.floor(a.py / CELL), best = Infinity;
          for (var ox = -1; ox <= 1; ox++) {
            for (var oy = -1; oy <= 1; oy++) {
              var cell = grid[(gx + ox) + ':' + (gy + oy)];
              if (!cell) continue;
              for (j = 0; j < cell.length; j++) {
                if (cell[j] === i) continue;
                var b = list[cell[j]];
                if (sameRowOnly && b.rn !== a.rn) continue;
                var d = Math.sqrt((a.px - b.px) * (a.px - b.px) + (a.py - b.py) * (a.py - b.py));
                if (d > 1 && d < best) best = d;
              }
            }
          }
          if (best < CELL) found.push(best);
        }
        if (found.length < 3) return 0;
        found.sort(function (p, q) { return p - q; });
        return found[Math.floor(found.length / 2)];
      }

      var rnKinds = 0, rnCount = 0, rnSeen = {};
      for (var rki = 0; rki < allSeats.length; rki++) {
        if (!allSeats[rki].rn) continue;
        rnCount++;
        if (!rnSeen[allSeats[rki].rn]) { rnSeen[allSeats[rki].rn] = 1; rnKinds++; }
      }
      rnUsable = rnKinds >= 2 && rnCount >= allSeats.length * 0.8;
      seatPitch = (rnUsable ? medianNearest(allSeats, true) : 0) || medianNearest(allSeats, false);

      if (rnUsable && seatPitch > 0) {
        var crowded = 0, sampled = 0;
        var step = Math.max(1, Math.floor(allSeats.length / 200));
        for (var cwi = 0; cwi < allSeats.length; cwi += step) {
          var cwA = allSeats[cwi];
          if (!cwA.rn) continue;
          sampled++;
          var near = 0;
          for (var cwj = 0; cwj < allSeats.length; cwj++) {
            if (cwj === cwi || allSeats[cwj].rn !== cwA.rn) continue;
            var cwd = Math.sqrt((cwA.px - allSeats[cwj].px) * (cwA.px - allSeats[cwj].px) + (cwA.py - allSeats[cwj].py) * (cwA.py - allSeats[cwj].py));
            if (cwd <= seatPitch * 1.45) near++;
          }
          if (near >= 3) crowded++;
        }
        if (sampled > 0 && crowded / sampled > 0.1) {
          rnUsable = false;
          seatPitch = medianNearest(allSeats, false);
        }
      }

      console.log('[멜론타이머] 전체 좌석맵 수집 (매진 포함): ' + allSeats.length +
        '석, 옆자리 간격 ' + (seatPitch ? seatPitch.toFixed(1) + 'px' : '측정불가') +
        ', 줄 이름 ' + (rnUsable ? '사용' : '미사용'));

      function areSeatsAdjacent(a, b) {
        if (!a || !b || a === b) return false;
        var dx = a.px - b.px, dy = a.py - b.py;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.5) return false;

        if (seatPitch > 0) {
          if (dist > seatPitch * 1.45) return false;
          if (rnUsable && a.rn && b.rn) return a.rn === b.rn;
          return Math.abs(dy) <= Math.max(a.h || 11, b.h || 11) * 0.6;
        }

        return !!(a.rn && a.rn === b.rn && a.gn > 0 && b.gn > 0 && Math.abs(a.gn - b.gn) === 1);
      }

      function findAdjacentRuns(rowSeats, n) {
        var k = rowSeats.length, nb = [], i, j;
        for (i = 0; i < k; i++) nb.push([]);
        for (i = 0; i < k; i++) {
          for (j = i + 1; j < k; j++) {
            if (areSeatsAdjacent(rowSeats[i], rowSeats[j])) { nb[i].push(j); nb[j].push(i); }
          }
        }
        var seen = [], runs = [];
        for (i = 0; i < k; i++) {
          if (seen[i]) continue;

          var comp = [], stack = [i];
          seen[i] = true;
          while (stack.length) {
            var cur = stack.pop();
            comp.push(cur);
            for (j = 0; j < nb[cur].length; j++) {
              if (!seen[nb[cur][j]]) { seen[nb[cur][j]] = true; stack.push(nb[cur][j]); }
            }
          }
          if (comp.length < n) continue;

          var simple = true, ends = [];
          for (j = 0; j < comp.length; j++) {
            var deg = nb[comp[j]].length;
            if (deg > 2) simple = false;
            if (deg <= 1) ends.push(comp[j]);
          }
          var order = [];
          if (simple && ends.length >= 1) {

            var prev = -1, at = ends[0];
            while (at !== -1 && order.length < comp.length) {
              order.push(at);
              var next = -1;
              for (j = 0; j < nb[at].length; j++) {
                if (nb[at][j] !== prev) { next = nb[at][j]; break; }
              }
              prev = at; at = next;
            }
          } else {

            var fa = comp[0], fb = comp[0], far = -1;
            for (j = 0; j < comp.length; j++) {
              for (var j2 = j + 1; j2 < comp.length; j2++) {
                var fd = Math.pow(rowSeats[comp[j]].px - rowSeats[comp[j2]].px, 2) + Math.pow(rowSeats[comp[j]].py - rowSeats[comp[j2]].py, 2);
                if (fd > far) { far = fd; fa = comp[j]; fb = comp[j2]; }
              }
            }
            var ax = rowSeats[fb].px - rowSeats[fa].px, ay = rowSeats[fb].py - rowSeats[fa].py;
            order = comp.slice().sort(function (p, q) {
              return (rowSeats[p].px * ax + rowSeats[p].py * ay) - (rowSeats[q].px * ax + rowSeats[q].py * ay);
            });
          }

          for (var st = 0; st + n <= order.length; st++) {
            var ok = true;
            for (var c2 = 1; c2 < n; c2++) {
              if (!areSeatsAdjacent(rowSeats[order[st + c2 - 1]], rowSeats[order[st + c2]])) { ok = false; break; }
            }
            if (ok) {
              var run = [];
              for (var r2 = 0; r2 < n; r2++) run.push(rowSeats[order[st + r2]]);
              runs.push(run);
            }
          }
        }
        return runs;
      }

      var rowMap = {};
      for (var ri = 0; ri < seats.length; ri++) {
        var rKey = seats[ri].rn;
        if (!rKey) {
          var yRound = Math.round(seats[ri].y);
          var matched = null;
          for (var ek in rowMap) {
            if (ek.charAt(0) === 'y' && Math.abs(parseInt(ek.substring(2)) - yRound) <= 2) {
              matched = ek; break;
            }
          }
          rKey = matched || ('y_' + yRound);
        }
        if (!rowMap[rKey]) rowMap[rKey] = [];
        rowMap[rKey].push(seats[ri]);
      }

      if (targetSeatList.length > 0) {
        var matchedTargets = [];
        for (var tsi = 0; tsi < targetSeatList.length; tsi++) {
          var target = targetSeatList[tsi];
          for (var si2 = 0; si2 < seats.length; si2++) {
            var s2 = seats[si2];
            var rnMatch = s2.rn && s2.rn.toUpperCase() === target.rn;
            var gnMatch = s2.gn === target.gn;
            if (rnMatch && gnMatch) {
              matchedTargets.push(s2);
              console.log('[멜론타이머] 특정 좌석 매칭: ' + target.rn + '열 ' + target.gn + '번 → id=' + s2.id);
              break;
            }
          }
        }
        if (matchedTargets.length > 0) {
          console.log('[멜론타이머] 특정 좌석 ' + matchedTargets.length + '/' + targetSeatList.length + '개 매칭');

          var mtClicked = 0;
          for (var mti = 0; mti < matchedTargets.length && mtClicked < seatCount; mti++) {
            resetConflictFlag();
            var mtEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
            matchedTargets[mti].node.dispatchEvent(mtEvt);
            if (seatConflictDetected) {
              console.log('[멜론타이머] ⚠️ 특정 좌석 충돌: ' + matchedTargets[mti].rn + '열 ' + matchedTargets[mti].gn + '번');
              continue;
            }
            mtClicked++;
          }
          if (mtClicked >= seatCount) {
            result.success = true;
            result.conflictCount = conflictCount;
            result.selectedSeats = matchedTargets.slice(0, seatCount).map(function(s) {
              return { id: s.id, rn: s.rn, gn: s.gn, x: Math.round(s.x), y: Math.round(s.y) };
            });
            restoreAlerts();
            return result;
          }

          console.log('[멜론타이머] 특정 좌석 부족 → 나머지 ' + (seatCount - matchedTargets.length) + '석 자동 선택');
          seatCount = seatCount - matchedTargets.length;
        } else {
          console.log('[멜론타이머] 특정 좌석 매칭 실패 → 자동 선택 전환');
        }
      }

      var trimRate = edgeTrimPercent / 100;
      var centerSeats = [];
      if (trimRate <= 0) {
        centerSeats = seats.slice();
      } else {
        for (var rk in rowMap) {
          var row = rowMap[rk];
          if (row.length <= 4) {
            for (var j = 0; j < row.length; j++) centerSeats.push(row[j]);
            continue;
          }
          var hasGn = row[0].gn > 0;
          if (hasGn) {
            row.sort(function(a, b) { return a.gn - b.gn; });
            var gnMin = row[0].gn, gnMax = row[row.length - 1].gn;
            var gnRange = gnMax - gnMin;
            var gnCut = Math.max(Math.ceil(gnRange * trimRate), 1);
            for (var j = 0; j < row.length; j++) {
              if (row[j].gn >= gnMin + gnCut && row[j].gn <= gnMax - gnCut) {
                centerSeats.push(row[j]);
              }
            }
          } else {
            row.sort(function(a, b) { return a.x - b.x; });
            var xMin = row[0].x, xMax = row[row.length - 1].x;
            var xRange = xMax - xMin;
            if (xRange > 50) {
              var xCut = xRange * trimRate;
              for (var j = 0; j < row.length; j++) {
                if (row[j].x >= xMin + xCut && row[j].x <= xMax - xCut) {
                  centerSeats.push(row[j]);
                }
              }
            } else {
              for (var j = 0; j < row.length; j++) centerSeats.push(row[j]);
            }
          }
        }
      }
      if (centerSeats.length > 0) {
        console.log('[멜론타이머] 양끝 제외(' + edgeTrimPercent + '%): ' + seats.length + ' → ' + centerSeats.length + '석');
        seats = centerSeats;
      }

      var minY = Infinity, maxY = -Infinity;
      var rowCenterGn = {};
      var rowMapF = {};
      for (var fi = 0; fi < seats.length; fi++) {
        if (seats[fi].y < minY) minY = seats[fi].y;
        if (seats[fi].y > maxY) maxY = seats[fi].y;
        var fKey = seats[fi].rn || ('y_' + Math.round(seats[fi].y));
        if (!rowMapF[fKey]) rowMapF[fKey] = [];
        rowMapF[fKey].push(seats[fi]);
      }
      for (var fk in rowMapF) {
        var fRow = rowMapF[fk];
        if (fRow[0].gn > 0) {
          var gnSum = 0;
          for (var j = 0; j < fRow.length; j++) gnSum += fRow[j].gn;
          rowCenterGn[fk] = gnSum / fRow.length;
        }
      }
      var sumX = 0;
      for (var ci = 0; ci < seats.length; ci++) sumX += seats[ci].x;
      var centerX = seats.length > 0 ? sumX / seats.length : 0;
      var yRange = maxY - minY;

      function calcSeatScore(seat) {

        var stageScore;
        if (seatPosition === 'back') {
          stageScore = yRange > 0 ? ((seat.y - minY) / yRange) * 100 : 50;
        } else {
          stageScore = yRange > 0 ? ((maxY - seat.y) / yRange) * 100 : 50;
        }

        var centerScore = 50;
        var sKey = seat.rn || ('y_' + Math.round(seat.y));
        if (seat.gn > 0 && rowCenterGn[sKey] !== undefined) {
          var rowSeats = rowMapF[sKey];
          var gnMin = Infinity, gnMax = -Infinity;
          for (var i = 0; i < rowSeats.length; i++) {
            if (rowSeats[i].gn < gnMin) gnMin = rowSeats[i].gn;
            if (rowSeats[i].gn > gnMax) gnMax = rowSeats[i].gn;
          }
          var gnRange = gnMax - gnMin;
          if (gnRange > 0) {
            var distFromCenter = Math.abs(seat.gn - rowCenterGn[sKey]);
            var maxDist = gnRange / 2;
            centerScore = maxDist > 0 ? (1 - distFromCenter / maxDist) * 100 : 50;
          }
        } else {

          var maxXDist = 0;
          for (var i = 0; i < seats.length; i++) {
            var d = Math.abs(seats[i].x - centerX);
            if (d > maxXDist) maxXDist = d;
          }
          if (maxXDist > 0) {
            centerScore = (1 - Math.abs(seat.x - centerX) / maxXDist) * 100;
          }
        }

        var rowScore = 50;
        if (hasRowPref) {
          var rnUpper = seat.rn ? seat.rn.toUpperCase() : '';
          if (preferredRowSet[rnUpper] || preferredRowSet[seat.rn]) {
            rowScore = 100;
          }
        }

        return stageScore * wStage + centerScore * wCenter + rowScore * wRow;
      }

      for (var qi = 0; qi < seats.length; qi++) {
        seats[qi].score = calcSeatScore(seats[qi]);
      }

      seats.sort(function(a, b) { return b.score - a.score; });

      console.log('[멜론타이머] 좌석 품질 랭킹 TOP5: ' +
        seats.slice(0, 5).map(function(s) {
          return s.rn + '-' + s.gn + '(' + Math.round(s.score) + '점)';
        }).join(', '));

      if (seatCount >= 2 && preferConsecutive) {

        var cRowMap = {};
        for (var cri = 0; cri < seats.length; cri++) {
          var cKey = (rnUsable && seats[cri].rn) ? ('r_' + seats[cri].rn) : '';
          if (!cKey) {
            var cyRound = Math.round(seats[cri].py);
            var cMatched = null;
            for (var ck in cRowMap) {
              if (ck.charAt(0) === 'y' && Math.abs(parseInt(ck.substring(2)) - cyRound) <= 2) {
                cMatched = ck; break;
              }
            }
            cKey = cMatched || ('y_' + cyRound);
          }
          if (!cRowMap[cKey]) cRowMap[cKey] = [];
          cRowMap[cKey].push(seats[cri]);
        }

        var sortedRows = [];
        for (var crk in cRowMap) {
          var cRow = cRowMap[crk];
          if (cRow.length < seatCount) continue;
          var rowY = 0, rowCx = 0, rowCy = 0;
          for (var ryi = 0; ryi < cRow.length; ryi++) {
            rowY += cRow[ryi].y; rowCx += cRow[ryi].px; rowCy += cRow[ryi].py;
          }
          sortedRows.push({
            key: crk.substring(2), seats: cRow,
            y: rowY / cRow.length, cx: rowCx / cRow.length, cy: rowCy / cRow.length,
          });
        }
        var backFirst = (seatPosition === 'back');
        sortedRows.sort(function(a, b) { return backFirst ? (b.y - a.y) : (a.y - b.y); });

        console.log('[멜론타이머] 붙은 자리 탐색: ' + seatCount + '석, ' + sortedRows.length + '개 줄 (' + (backFirst ? '뒷줄→앞줄' : '앞줄→뒷줄') + ')');

        for (var sri = 0; sri < sortedRows.length; sri++) {
          var sRowInfo = sortedRows[sri];
          var runs = findAdjacentRuns(sRowInfo.seats, seatCount);
          if (runs.length === 0) continue;

          var rowGroups = [];
          for (var rni = 0; rni < runs.length; rni++) {
            var gcx = 0, gcy = 0;
            for (var gi = 0; gi < runs[rni].length; gi++) { gcx += runs[rni][gi].px; gcy += runs[rni][gi].py; }
            gcx /= runs[rni].length; gcy /= runs[rni].length;
            rowGroups.push({
              seats: runs[rni],
              centerDist: Math.sqrt((gcx - sRowInfo.cx) * (gcx - sRowInfo.cx) + (gcy - sRowInfo.cy) * (gcy - sRowInfo.cy)),
            });
          }
          rowGroups.sort(function(a, b) { return a.centerDist - b.centerDist; });

          console.log('[멜론타이머] 줄 "' + sRowInfo.key + '": 붙은 자리 묶음 ' + rowGroups.length + '개' +
            ' | 1순위=[' + rowGroups[0].seats.map(function(s) { return (s.rn || '?') + '-' + (s.gn || '?'); }).join(', ') + ']');

          for (var rgi = 0; rgi < rowGroups.length; rgi++) {
            var tryGroup = rowGroups[rgi].seats;
            resetConflictFlag();

            for (var g = 0; g < tryGroup.length; g++) {
              var cEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
              tryGroup[g].node.dispatchEvent(cEvt);
            }

            if (seatConflictDetected) {
              console.log('[멜론타이머] ⚠️ 붙은 자리 충돌 (줄=' + sRowInfo.key + ', 묶음 ' + (rgi + 1) + ') → 다음 묶음');
              for (var ug = 0; ug < tryGroup.length; ug++) {
                try {
                  var uEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
                  tryGroup[ug].node.dispatchEvent(uEvt);
                } catch(ue) {}
              }
              continue;
            }

            console.log('[멜론타이머] ✅ 붙은 자리 선택 성공! 줄="' + sRowInfo.key + '"');
            for (var lg = 0; lg < tryGroup.length; lg++) {
              console.log('[멜론타이머]   좌석: rn=' + tryGroup[lg].rn + ', gn=' + tryGroup[lg].gn + ', id=' + tryGroup[lg].id);
            }
            result.success = true;
            result.consecutive = true;
            result.conflictCount = conflictCount;
            result.selectedSeats = tryGroup.map(function(s) {
              return { id: s.id, rn: s.rn, gn: s.gn, x: Math.round(s.x), y: Math.round(s.y) };
            });
            restoreAlerts();
            return result;
          }
          console.log('[멜론타이머] 줄 "' + sRowInfo.key + '" 의 붙은 자리 묶음이 모두 충돌 → 다음 줄');
        }

        console.log('[멜론타이머] 붙은 자리 ' + seatCount + '석 없음' +
          (conflictCount > 0 ? ' (충돌 ' + conflictCount + '회)' : '') + ' → 떨어진 자리는 잡지 않음');
        result.success = false;
        result.consecutive = false;
        result.noConsecutive = true;
        result.conflictCount = conflictCount;
        restoreAlerts();
        return result;
      }

      var clicked = 0;
      var maxIndivTries = Math.min(seats.length, 30);
      for (var si = 0; si < maxIndivTries && clicked < seatCount; si++) {
        try {
          resetConflictFlag();
          var sEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
          seats[si].node.dispatchEvent(sEvt);

          if (seatConflictDetected) {
            console.log('[멜론타이머] ⚠️ 좌석 충돌 → 스킵: id=' + seats[si].id +
              ' (rn=' + seats[si].rn + ', gn=' + seats[si].gn + ') | 다음 좌석 시도');
            continue;
          }

          clicked++;
          console.log('[멜론타이머] 좌석 확정: id=' + seats[si].id +
            ' (' + clicked + '/' + seatCount + ', rn=' + seats[si].rn +
            ', gn=' + seats[si].gn + ', score=' + Math.round(seats[si].score) + ')');
        } catch(ce) {}
      }
      result.success = (clicked >= seatCount);
      result.consecutive = false;
      result.conflictCount = conflictCount;
      if (conflictCount > 0) {
        console.log('[멜론타이머] 좌석 충돌 총 ' + conflictCount + '회 발생, ' +
          clicked + '/' + seatCount + '석 최종 확보');
      }
      if (!result.success) {
        result.manual = true;
        console.warn('[멜론타이머] 좌석 부족: ' + clicked + '/' + seatCount +
          ' (충돌 ' + conflictCount + '회)');
      }
    }
  } catch(e) {
    console.error('[멜론타이머] 좌석 선택 오류:', e);
  }

  try { if (origAlert) window.alert = origAlert; } catch(e) {}
  try { if (origIframeAlert && iframeWin) iframeWin.alert = origIframeAlert; } catch(e) {}

  return result;
}

function mwDismissSeatConflictPopup() {
  var result = { found: false, dismissed: false, message: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    var doc = iframe ? iframe.contentDocument : null;
    var iframeWin;
    try { iframeWin = iframe ? iframe.contentWindow : null; } catch(e) { iframeWin = null; }

    var docs = [document];
    if (doc) docs.push(doc);

    var conflictKeywords = ['이미 선택', '선택된 좌석', '선택할 수 없', '다른 고객',
      '예매 가능한 좌석', '잔여석이 없', '매진', '이미 예매', '선택 불가'];

    for (var di = 0; di < docs.length; di++) {
      var d = docs[di];

      var popups = d.querySelectorAll(
        '.layer_popup, .popup_alert, .pop_alert, .alert_popup, .ly_pop, ' +
        '.popup_wrap, .pop_wrap, [class*="popup"][style*="display: block"], ' +
        '[class*="popup"][style*="display:block"], [class*="alert"][style*="display: block"], ' +
        '[class*="alert"][style*="display:block"], .dimmed + div, ' +
        '.modal[style*="display: block"], .modal[style*="display:block"]'
      );

      for (var pi = 0; pi < popups.length; pi++) {
        var popup = popups[pi];
        if (!popup.offsetParent && popup.style.display !== 'block') continue;
        var popText = popup.textContent || popup.innerText || '';

        var isConflict = false;
        for (var ki = 0; ki < conflictKeywords.length; ki++) {
          if (popText.indexOf(conflictKeywords[ki]) >= 0) {
            isConflict = true;
            result.message = conflictKeywords[ki];
            break;
          }
        }

        if (isConflict) {
          result.found = true;
          console.log('[멜론타이머] ⚠️ 충돌 팝업 감지: "' + result.message + '"');

          var closeBtns = popup.querySelectorAll(
            'button, a.btn, .btn_close, .close, [class*="close"], [class*="confirm"], ' +
            'input[type="button"], a[href="javascript:"]'
          );
          var closed = false;
          for (var bi = 0; bi < closeBtns.length; bi++) {
            var btnText = (closeBtns[bi].textContent || closeBtns[bi].value || '').trim();
            if (btnText === '확인' || btnText === '닫기' || btnText === 'OK' ||
                btnText === 'Close' || btnText === '예' || btnText.length <= 4) {
              closeBtns[bi].click();
              closed = true;
              console.log('[멜론타이머] 충돌 팝업 닫기: "' + btnText + '" 클릭');
              break;
            }
          }

          if (!closed) {
            popup.style.display = 'none';

            var dimmed = d.querySelector('.dimmed, .dim, .overlay, [class*="dimmed"]');
            if (dimmed) dimmed.style.display = 'none';
            console.log('[멜론타이머] 충돌 팝업 강제 숨김');
            closed = true;
          }

          result.dismissed = closed;
          return result;
        }
      }

    }
  } catch(e) {
    console.error('[멜론타이머] 팝업 감지 오류:', e);
  }
  return result;
}

function mwCheckSeatSelectionState() {
  var result = { selectedCount: 0, hasConflictPopup: false, iframeUrl: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) return result;
    var doc = iframe.contentDocument;
    var iframeWin;
    try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }

    try { result.iframeUrl = iframe.contentWindow.location.href; } catch(e) {}

    var paper = null;
    try { paper = iframeWin ? iframeWin.ezCusPaper : null; } catch(e) {}

    if (paper && paper.bottom) {
      var el = paper.bottom;
      while (el) {
        if (el.type === 'rect') {

          var stroke = el.attrs.stroke || '';
          var sw = el.attrs['stroke-width'] || 0;
          if (stroke && sw >= 2 && stroke.toUpperCase() !== '#DDDDDD') {
            result.selectedCount++;
          }
        }
        el = el.next;
      }
    }

    var popupResult = mwDismissSeatConflictPopup();
    result.hasConflictPopup = popupResult.found;

  } catch(e) {}
  return result;
}

function mwCountAvailableSeats() {
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) return { available: 0, total: 0 };
    var iframeWin;
    try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }

    var paper = null;
    try { paper = iframeWin ? iframeWin.ezCusPaper : null; } catch(e) {}

    if (paper && paper.bottom) {
      var available = 0, total = 0;
      var el = paper.bottom;
      while (el) {
        if (el.type === 'rect' && el.attrs.width === 11 && el.attrs.height === 11) {
          total++;
          var sid = el.id;
          if (sid && typeof sid === 'string' && sid.length > 0) {
            var fill = (el.attrs.fill || '').toUpperCase();
            if (fill !== '#DDDDDD') {
              var fo = el.attrs['fill-opacity'];
              if (fo === undefined || fo === null || parseFloat(fo) >= 0.8) {
                available++;
              }
            }
          }
        }
        el = el.next;
      }
      return { available: available, total: total };
    }

    var doc = iframe.contentDocument;
    if (!doc) return { available: 0, total: 0 };
    var svg = doc.querySelector('#ez_canvas svg');
    if (!svg) return { available: 0, total: 0 };
    var rects = svg.querySelectorAll('rect');
    var available2 = 0, total2 = 0;
    for (var i = 0; i < rects.length; i++) {
      var w = parseFloat(rects[i].getAttribute('width'));
      var h = parseFloat(rects[i].getAttribute('height'));
      if (Math.abs(w - 11) > 1 || Math.abs(h - 11) > 1) continue;
      total2++;
      if (!rects[i].id || rects[i].id === 'null') continue;
      var fill2 = (rects[i].getAttribute('fill') || '').toUpperCase();
      if (fill2 === '#DDDDDD') continue;
      available2++;
    }
    return { available: available2, total: total2 };
  } catch(e) { return { available: 0, total: 0 }; }
}

function mwSelectZone(options) {
  var result = { success: false, zones: [], selectedName: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) { result.skipped = true; return result; }

    var iframeWin;
    var doc;
    try { iframeWin = iframe.contentWindow; doc = iframe.contentDocument; } catch(e) { result.skipped = true; return result; }
    if (!iframeWin || !doc) { result.skipped = true; return result; }

    var keywords = (options && options.keywords) || [];

    var allBlockItems = doc.querySelectorAll('li[onclick*="selectedBlock"]');
    var freshBlockItems = Array.prototype.filter.call(allBlockItems, function(li) {
      return !li.hasAttribute('data-mtt-stale');
    });
    var blockItems = freshBlockItems.length > 0 ? freshBlockItems : allBlockItems;
    if (blockItems.length > 0) {
      var blockZones = [];
      for (var bi = 0; bi < blockItems.length; bi++) {
        var li = blockItems[bi];
        var areaTit = '';
        var titSpan = li.querySelector('.area_tit');
        if (titSpan) areaTit = titSpan.textContent.trim();
        if (!areaTit) areaTit = li.textContent.trim();

        var remainSpan = li.querySelector('.seat_residual strong');
        var remainCount = remainSpan ? parseInt(remainSpan.textContent.replace(/,/g, '')) : -1;
        blockZones.push({ index: bi, name: areaTit, remain: remainCount, element: li });
      }

      result.zones = blockZones.map(function(z) { return { name: z.name, remain: z.remain }; });
      console.log('[멜론타이머] 구역 리스트 (' + blockZones.length + '개): ' +
        blockZones.map(function(z) { return z.name + (z.remain >= 0 ? '(' + z.remain + '석)' : ''); }).join(', '));

      var availBlocks = blockZones.filter(function(z) { return z.remain !== 0; });
      if (availBlocks.length === 0) availBlocks = blockZones;

      var targetBlock = null;
      if (keywords.length > 0) {
        for (var k = 0; k < keywords.length; k++) {
          var kw = keywords[k].toUpperCase();
          for (var z = 0; z < availBlocks.length; z++) {
            if (availBlocks[z].name.toUpperCase().indexOf(kw) !== -1) {
              targetBlock = availBlocks[z];
              break;
            }
          }
          if (targetBlock) break;
        }
      }
      if (!targetBlock) {

        availBlocks.sort(function(a, b) { return (b.remain || 0) - (a.remain || 0); });
        targetBlock = availBlocks[0];
      }

      var origConfirm = iframeWin.confirmChangeBlock;
      iframeWin.confirmChangeBlock = function() { return true; };

      try { window.data = window.data || {}; window.data.selectedSeatCount = 0; } catch(de) {}

      targetBlock.element.click();

      if (typeof origConfirm === 'function') {
        iframeWin.confirmChangeBlock = origConfirm;
      }

      result.success = true;
      result.selectedName = targetBlock.name;
      console.log('[멜론타이머] 구역 선택 완료 (리스트): "' + targetBlock.name + '"');
      return result;
    }

    var ZBT = iframeWin.ZONE_BLOCK_TITLE;
    var ZBI = iframeWin.ZONE_BLOCK_ID;

    if (!ZBT) {
      console.log('[멜론타이머] ZONE_BLOCK_TITLE 없음 + 구역 리스트 없음 → 구역 선택 스킵');
      result.skipped = true;
      return result;
    }

    var zones = [];
    for (var key in ZBT) {
      if (!ZBT.hasOwnProperty(key)) continue;
      var title = ZBT[key];

      var blockId = ZBI ? ZBI[key] : undefined;
      if (!blockId) continue;

      var cleanKey = key.replace(/^'|'$/g, '');
      var commaIdx = cleanKey.indexOf(',');
      var floor = commaIdx >= 0 ? cleanKey.substring(0, commaIdx) : cleanKey;
      var area = commaIdx >= 0 ? cleanKey.substring(commaIdx + 1) : '';

      zones.push({
        key: key, title: title || (floor + ' ' + area), blockId: blockId,
        floor: floor, area: area,
      });
    }

    result.zones = zones.map(function(z) {
      return { title: z.title, floor: z.floor, area: z.area };
    });

    if (zones.length === 0) {
      console.log('[멜론타이머] 구역 정보 없음 → 스킵');
      result.skipped = true;
      return result;
    }

    console.log('[멜론타이머] 구역맵 (' + zones.length + '개): ' +
      zones.map(function(z) { return z.floor + ',' + z.area + ' (' + z.title + ')'; }).join(', '));

    var targetZone = null;
    if (keywords.length > 0) {
      for (var k = 0; k < keywords.length; k++) {
        var kw = keywords[k].toUpperCase();
        for (var z = 0; z < zones.length; z++) {
          var searchStr = (zones[z].title + ' ' + zones[z].floor + ' ' + zones[z].area).toUpperCase();
          if (searchStr.indexOf(kw) !== -1) {
            targetZone = zones[z];
            break;
          }
        }
        if (targetZone) break;
      }
    }
    if (!targetZone) {
      targetZone = zones[0];
      console.log('[멜론타이머] 키워드 매칭 실패 → 첫 번째 구역 선택');
    }

    var origConfirm2 = iframeWin.confirmChangeBlock;
    iframeWin.confirmChangeBlock = function() { return true; };
    try { window.data = window.data || {}; window.data.selectedSeatCount = 0; } catch(de) {}

    var mFloorZoneVal = iframeWin.mFloorZone || '';
    var mAreaZoneVal = iframeWin.mAreaZone || '';

    if (typeof iframeWin.fnLoadSeatBlockById === 'function') {
      iframeWin.fnLoadSeatBlockById(
        targetZone.floor, mFloorZoneVal,
        targetZone.area, mAreaZoneVal,
        targetZone.blockId, false
      );
    } else {

      console.warn('[멜론타이머] fnLoadSeatBlockById 없음 → 폼 필드 직접 설정');
      try {
        var sForm = document.querySelector('#sForm');
        if (sForm) {
          var setField = function(name, val) {
            var el = sForm.querySelector('input[name="' + name + '"]');
            if (el) el.value = val;
          };
          setField('sntv', targetZone.floor + ',' + targetZone.area);
          setField('floorNo', targetZone.floor);
          setField('areaNo', targetZone.area);
          setField('blockId', targetZone.blockId);
        }
      } catch(fe) {}
    }

    try {
      var mapEl = document.querySelector('#mapClickYn') || document.querySelector('input[name="mapClickYn"]');
      if (mapEl) mapEl.value = 'Y';
    } catch(me) {}

    if (typeof origConfirm2 === 'function') {
      iframeWin.confirmChangeBlock = origConfirm2;
    }

    result.success = true;
    result.selectedName = targetZone.title || (targetZone.floor + ' ' + targetZone.area);
    console.log('[멜론타이머] 구역 선택 완료 (맵): "' + result.selectedName + '" (blockId=' + targetZone.blockId + ')');
  } catch(e) {
    console.error('[멜론타이머] 구역 선택 오류:', e);
  }
  return result;
}

function mwCollectAllZones(includeStale) {
  var result = { zones: [], staleOnly: false, stage: { found: false } };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) return result;
    var iframeWin, doc;
    try { iframeWin = iframe.contentWindow; doc = iframe.contentDocument; } catch(e) { return result; }
    if (!doc) return result;

    var cleanText = function(t) {
      var s = String(t == null ? '' : t);
      try { s = s.normalize('NFKC'); } catch(ne) {}
      return s.replace(/\s+/g, ' ').trim();
    };

    var parseRemain = function(t, seatCell) {
      var s = cleanText(t);
      if (!s || /^[\-–—~\/\s]*$/.test(s)) return -1;
      if (/(매진|품절)(?!\s*(임박|예정|직전))|잔여\s*없음|SOLD\s*OUT/i.test(s)) return 0;
      var m = s.match(/(?:잔여|남은)\s*(?:좌석|석)?\s*:?\s*(\d[\d,]*)/) ||
              s.match(/(\d[\d,]*)\s*(?:석|매)/) ||
              s.match(/\(\s*(\d[\d,]*)\s*\)/);
      if (!m && seatCell) m = s.match(/(\d[\d,]*)/);
      if (!m) return -1;
      var n = parseInt(m[1].replace(/,/g, ''), 10);
      return isNaN(n) ? -1 : n;
    };

    var stripSeatText = function(t) {
      return cleanText(t)
        .replace(/(잔여|남은)\s*(좌석|석)?\s*:?\s*(\d[\d,]*\s*(석|매)?|-)/g, ' ')
        .replace(/\(\s*\d[\d,]*\s*(석|매)?\s*\)/g, ' ')
        .replace(/\d[\d,]*\s*(석|매)/g, ' ')
        .replace(/₩\s*\d[\d,]*|\d[\d,]*\s*원/g, ' ')
        .replace(/(매진|품절)(\s*(임박|예정|직전))?|잔여\s*없음|남음|SOLD\s*OUT/gi, ' ')
        .replace(/(잔여|남은)\s*(좌석|석)?/g, ' ')
        .replace(/\(\s*\)|\[\s*\]/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s\-\/|:·,]+|[\s\-\/|:·,]+$/g, '');
    };

    var blockItems = doc.querySelectorAll('li[onclick*="selectedBlock"]');
    if (blockItems.length > 0) {
      var freshItems = Array.prototype.filter.call(blockItems, function(li) {
        return !li.hasAttribute('data-mtt-stale');
      });
      if (freshItems.length > 0) {
        blockItems = freshItems;
      } else if (includeStale) {
        result.staleOnly = true;
      } else {
        return result;
      }
    }
    if (blockItems.length === 0) {
      blockItems = doc.querySelectorAll('li[onclick*="selectBlock"], li[data-block], .block_list li, .area_list li');
    }
    if (blockItems.length === 0) {

      var allLis = doc.querySelectorAll('li[onclick]');
      var filtered = [];
      for (var fi = 0; fi < allLis.length; fi++) {
        if (allLis[fi].querySelector('.area_tit, .seat_residual, .zone_name')) {
          filtered.push(allLis[fi]);
        }
      }
      if (filtered.length > 0) blockItems = filtered;
    }
    if (blockItems.length === 0) return result;

    var zones = [];
    for (var i = 0; i < blockItems.length; i++) {
      var li = blockItems[i];
      var areaTit = '';
      var titSpan = li.querySelector('.area_tit');
      if (titSpan) areaTit = cleanText(titSpan.textContent);

      if (!areaTit) areaTit = stripSeatText(li.textContent).substring(0, 50);

      var remainCount = -1;
      var seatCells = [
        li.querySelector('.seat_residual strong'), li.querySelector('.seat_residual'),
        li.querySelector('.seat_remain'), li.querySelector('[class*="residual"]'),
      ];
      var hasSeatCell = false;
      for (var ri = 0; ri < seatCells.length && remainCount < 0; ri++) {
        if (!seatCells[ri]) continue;
        hasSeatCell = true;
        remainCount = parseRemain(seatCells[ri].textContent, true);
      }
      if (!hasSeatCell) {

        var restText = li.textContent || '';
        if (titSpan && titSpan.textContent) restText = restText.replace(titSpan.textContent, ' ');
        remainCount = parseRemain(restText, false);
      }
      if (remainCount < 0 && /(^|\s)sold[_\-]?out(\s|$)/i.test(li.getAttribute('class') || '')) {
        remainCount = 0;
      }

      var sntv = '';
      var mouseover = li.getAttribute('onmouseover') || '';
      var sntvMatch = mouseover.match(/viewGradeZone\s*\(\s*'([^']*)'/);
      if (sntvMatch) sntv = sntvMatch[1];

      var flatName = cleanText(areaTit).toUpperCase().replace(/\s+/g, '');
      var isStanding = /STANDING|스탠딩|입석|자유석|비지정/.test(flatName);

      zones.push({
        index: i,
        name: areaTit,
        remain: remainCount,
        sntv: sntv,
        stageY: 99999,
        stageDist: 99999,
        isStanding: isStanding,
      });
    }

    var stage = null;
    try {

      var shapes = {};
      var paper = null;
      if (iframeWin && iframeWin.ZONE_BLOCK_IDX) {
        var zbi = iframeWin.ZONE_BLOCK_IDX;
        for (var zi = 0; zi < zbi.length; zi++) {
          try {
            var blockSntv = zbi[zi].GetSNTV();
            var blockObj = zbi[zi].getObj();
            if (blockObj && typeof blockObj.getBBox === 'function') {
              var bbox = blockObj.getBBox();

              var shape = { cx: bbox.x + bbox.width / 2, cy: bbox.y + bbox.height / 2, client: null };
              try {
                var cr = (blockObj.node && blockObj.node.getBoundingClientRect) ? blockObj.node.getBoundingClientRect() : null;
                if (cr && cr.width > 0 && cr.height > 0) {
                  shape.client = { cx: cr.left + cr.width / 2, cy: cr.top + cr.height / 2 };
                }
              } catch(ce) {}
              shapes[blockSntv] = shape;
              if (!paper && blockObj.paper) paper = blockObj.paper;
            }
          } catch(ze) {}
        }
      }
      var mapped = [];
      for (var mi = 0; mi < zones.length; mi++) {
        if (zones[mi].sntv && shapes[zones[mi].sntv] !== undefined) mapped.push(zones[mi]);
      }

      if (mapped.length > 0) {

        var stageLabelRank = function(t) {
          var s = cleanText(t).toUpperCase().replace(/[\s\-_()\[\]{}<>·.]/g, '');
          if (!s || s.length > 12 || s.indexOf('BACKSTAGE') !== -1) return 0;
          if (/^(MAIN)?STAGE$|^(메인)?무대$|^무대STAGE$|^STAGE무대$/.test(s)) return 2;
          return (s.indexOf('STAGE') !== -1 || s.indexOf('무대') !== -1) ? 1 : 0;
        };

        var pickStage = function(rank, box, space, how) {
          if (!rank || !box) return;
          var x = (box.left != null) ? box.left : box.x;
          var y = (box.top != null) ? box.top : box.y;
          var w = box.width || 0, h = box.height || 0;
          if (!(w > 0 && h > 0) || !isFinite(x) || !isFinite(y)) return;
          var area = w * h;
          if (!stage || rank > stage.rank || (rank === stage.rank && area > stage.area)) {
            stage = { rank: rank, area: area, x: x + w / 2, y: y + h / 2, space: space, how: how };
          }
        };

        if (paper) {
          var visitPaper = function(el) {
            try {
              if (!el || el.removed) return;
              var rank = 0;
              if (el.type === 'text') {
                rank = stageLabelRank((el.attr && el.attr('text')) || (el.node && el.node.textContent) || '');
              }
              if (!rank && el.type === 'image' && el.attr && /stage/i.test(String(el.attr('src') || ''))) rank = 1;
              if (!rank && el.node && el.node.getAttribute &&
                  /(^|[^a-z])stage/i.test((el.node.getAttribute('id') || '') + ' ' + (el.node.getAttribute('class') || ''))) {
                rank = 1;
              }
              if (rank) pickStage(rank, el.getBBox(), 'paper', 'paper-' + el.type);
            } catch(ve) {}
          };
          try {
            if (typeof paper.forEach === 'function') {
              paper.forEach(function(el) { visitPaper(el); });
            } else {
              for (var pel = paper.bottom; pel; pel = pel.next) visitPaper(pel);
            }
          } catch(pe) {}
        }

        if (!stage && doc.body) {
          var allEls = doc.body.getElementsByTagName('*');
          for (var ei = 0; ei < allEls.length && ei < 20000; ei++) {
            var dEl = allEls[ei];
            try {
              if (dEl.childElementCount > 0) continue;
              var dTag = String(dEl.tagName || '').toUpperCase();
              var dRank = (dTag === 'IMG')
                ? (/STAGE|무대/i.test((dEl.getAttribute('alt') || '') + ' ' + (dEl.getAttribute('src') || '')) ? 1 : 0)
                : stageLabelRank(dEl.textContent);
              if (!dRank) continue;

              if (dEl.closest && dEl.closest('li[onclick], #divGradeSummary, select, button, script, style, noscript')) continue;
              pickStage(dRank, dEl.getBoundingClientRect(), 'client', 'dom-' + dTag.toLowerCase());
            } catch(de) {}
          }
        }
      }

      var useStage = !!stage;
      for (var ui = 0; useStage && ui < mapped.length; ui++) {
        var up = (stage.space === 'paper') ? shapes[mapped[ui].sntv] : shapes[mapped[ui].sntv].client;
        if (!up || !isFinite(up.cx) || !isFinite(up.cy)) useStage = false;
      }
      for (var di = 0; di < mapped.length; di++) {
        var shp = shapes[mapped[di].sntv];
        mapped[di].stageY = shp.cy;
        mapped[di].stageDist = shp.cy;
        if (useStage) {
          var pt = (stage.space === 'paper') ? shp : shp.client;
          var dx = pt.cx - stage.x, dy = pt.cy - stage.y;
          mapped[di].stageDist = Math.sqrt(dx * dx + dy * dy);
        }
      }
      if (useStage && mapped.length > 0) {
        result.stage = { found: true, x: Math.round(stage.x), y: Math.round(stage.y), space: stage.space, source: stage.how };
      }
    } catch(e) {}

    console.log('[멜론타이머] 전체 구역 수집: ' + zones.length + '개' +
      (result.stage.found ? ' (무대 표시 기준 거리순: ' + result.stage.source + ')' : ' (무대 표시 없음 → 위쪽 기준)') + ' - ' +
      zones.map(function(z) {
        return z.name + '(잔여' + z.remain + ',Y=' + Math.round(z.stageY) +
          (result.stage.found ? ',거리=' + Math.round(z.stageDist) : '') +
          (z.isStanding ? ',Standing' : '') + ')';
      }).join(', '));
    result.zones = zones;
  } catch(e) {
    console.error('[멜론타이머] 전체 구역 수집 오류:', e);
  }
  return result;
}

function mwSelectZoneByIndex(index) {
  var result = { success: false, selectedName: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) return result;
    var iframeWin, doc;
    try { iframeWin = iframe.contentWindow; doc = iframe.contentDocument; } catch(e) { return result; }
    if (!doc) return result;

    var allBlocks = doc.querySelectorAll('li[onclick*="selectedBlock"]');
    var freshBlocks = Array.prototype.filter.call(allBlocks, function(li) {
      return !li.hasAttribute('data-mtt-stale');
    });
    var blockItems = freshBlocks.length > 0 ? freshBlocks : allBlocks;
    if (index >= blockItems.length) return result;

    var origConfirm = iframeWin.confirmChangeBlock;
    iframeWin.confirmChangeBlock = function() { return true; };
    try { window.data = window.data || {}; window.data.selectedSeatCount = 0; } catch(e) {}

    blockItems[index].click();

    if (typeof origConfirm === 'function') {
      iframeWin.confirmChangeBlock = origConfirm;
    }

    var areaTit = blockItems[index].querySelector('.area_tit');
    result.success = true;
    result.selectedName = areaTit ? areaTit.textContent.trim() : '';
    console.log('[멜론타이머] 구역 인덱스 선택: #' + index + ' "' + result.selectedName + '"');
  } catch(e) {
    console.error('[멜론타이머] 구역 인덱스 선택 오류:', e);
  }
  return result;
}

function mwSelectPaymentMethod() {
  var result = { success: false, method: '', reason: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) { result.reason = 'no iframe'; return result; }
    var doc = iframe.contentDocument;
    if (!doc) { result.reason = 'no doc'; return result; }

    var found = false;

    var payInputs = doc.querySelectorAll(
      'input[name*="payMethod"], input[name*="PayMethod"], input[name*="payType"], ' +
      'input[name*="PayType"], input[name*="pay_method"], input[name*="payWay"]'
    );
    for (var i = 0; i < payInputs.length; i++) {
      var val = (payInputs[i].value || '').toLowerCase();
      if (val.indexOf('vbank') >= 0 || val.indexOf('vaccount') >= 0 ||
          val.indexOf('bank') >= 0 || val.indexOf('transfer') >= 0) {
        payInputs[i].checked = true;
        payInputs[i].click();
        payInputs[i].dispatchEvent(new Event('change', { bubbles: true }));
        found = true;
        result.method = 'input[name] radio: ' + val;
        console.log('[멜론타이머] 결제수단 선택: 무통장입금 (radio value=' + val + ')');
        break;
      }
    }

    if (!found) {
      var allClickables = doc.querySelectorAll(
        'li, a, button, label, span, div[class*="pay"], div[class*="Pay"]'
      );
      var keywords = ['무통장', '가상계좌', '무통장입금', 'VBank', 'Virtual Account'];
      for (var j = 0; j < allClickables.length; j++) {
        var txt = (allClickables[j].textContent || '').trim();
        for (var k = 0; k < keywords.length; k++) {
          if (txt.indexOf(keywords[k]) >= 0 && txt.length < 30) {
            allClickables[j].click();
            found = true;
            result.method = 'text click: "' + txt + '"';
            console.log('[멜론타이머] 결제수단 선택: "' + txt + '" 클릭');
            break;
          }
        }
        if (found) break;
      }
    }

    if (!found) {
      var selects = doc.querySelectorAll('select[name*="pay"], select[id*="pay"]');
      for (var si = 0; si < selects.length; si++) {
        var opts = selects[si].querySelectorAll('option');
        for (var oi = 0; oi < opts.length; oi++) {
          var optText = (opts[oi].textContent || '').trim();
          var optVal = (opts[oi].value || '').toLowerCase();
          if (optText.indexOf('무통장') >= 0 || optVal.indexOf('vbank') >= 0 ||
              optVal.indexOf('bank') >= 0) {
            selects[si].value = opts[oi].value;
            selects[si].dispatchEvent(new Event('change', { bubbles: true }));
            found = true;
            result.method = 'select option: ' + optText;
            console.log('[멜론타이머] 결제수단 선택: select → "' + optText + '"');
            break;
          }
        }
        if (found) break;
      }
    }

    if (!found) {
      var iframeWin;
      try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }
      if (iframeWin) {
        var funcNames = ['selPayMethod', 'setPayMethod', 'changePayType', 'fnSelPayMethod'];
        for (var fi = 0; fi < funcNames.length; fi++) {
          if (typeof iframeWin[funcNames[fi]] === 'function') {
            try {
              iframeWin[funcNames[fi]]('vbank');
              found = true;
              result.method = 'JS function: ' + funcNames[fi] + '("vbank")';
              console.log('[멜론타이머] 결제수단 선택: ' + funcNames[fi] + '("vbank") 호출');
            } catch(fe) {}
            break;
          }
        }
      }
    }

    if (!found) {
      result.reason = '결제수단 선택 UI를 찾을 수 없음';
      console.warn('[멜론타이머] 무통장입금 선택 실패: UI 감지 불가');

      var payArea = doc.querySelector('.payment_area, .pay_area, [class*="payment"], [class*="pay_method"]');
      if (payArea) {
        console.log('[멜론타이머] 결제 영역 HTML (첫 500자): ' + payArea.innerHTML.substring(0, 500));
      }
    }

    result.success = found;
  } catch(e) {
    result.reason = e.message;
    console.error('[멜론타이머] 결제수단 선택 오류:', e);
  }
  return result;
}

function mwFillPaymentForm(options) {
  var depositBank = (options && options.depositBank) || '';
  var taxDeduction = (options && options.taxDeduction) || 'none';
  var phoneOption = (options && options.phoneOption) || 'existing';
  var customPhone = (options && options.customPhone) || '';

  var result = { success: false, bankSet: false, taxSet: false, phoneSet: false, reason: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe || !iframe.contentDocument) { result.reason = 'no iframe'; return result; }
    var doc = iframe.contentDocument;

    var bankNames = {
      'NH': ['NH농협', '농협', 'NH', 'NH Bank'],
      'KB': ['KB국민', '국민', 'KB', 'Kookmin'],
      'SHINHAN': ['신한', 'Shinhan'],
      'WOORI': ['우리', 'Woori'],
      'HANA': ['하나', 'Hana', 'KEB하나'],
      'IBK': ['IBK기업', '기업', 'IBK'],
      'SC': ['SC제일', 'SC', 'SC First'],
      'CITY': ['씨티', 'Citi'],
      'KDB': ['KDB산업', '산업', 'KDB'],
      'SUHYUP': ['수협', 'Suhyup'],
      'BUSAN': ['부산', 'Busan'],
      'DAEGU': ['대구', 'Daegu'],
      'KWANGJU': ['광주', 'Kwangju'],
      'JEONBUK': ['전북', 'Jeonbuk'],
      'JEJU': ['제주', 'Jeju'],
      'POST': ['우체국', 'Post'],
      'SHINHYUP': ['신협', 'Shinhyup'],
      'SAEMAEUL': ['새마을금고', '새마을', 'Saemaeul'],
      'KBANK': ['케이뱅크', 'K뱅크', 'Kbank'],
      'KAKAO': ['카카오뱅크', '카카오', 'Kakao'],
      'TOSS': ['토스뱅크', '토스', 'Toss'],
    };

    if (depositBank) {
      var bankSelects = doc.querySelectorAll(
        'select[name*="bank"], select[id*="bank"], select[name*="Bank"], select[id*="Bank"], ' +
        'select[name*="vbank"], select[id*="vbank"]'
      );
      var targetNames = bankNames[depositBank] || [depositBank];

      for (var bsi = 0; bsi < bankSelects.length; bsi++) {
        var bSel = bankSelects[bsi];
        var bOpts = bSel.querySelectorAll('option');
        for (var boi = 0; boi < bOpts.length; boi++) {
          var bText = (bOpts[boi].textContent || '').trim();
          var bVal = (bOpts[boi].value || '').toUpperCase();
          var matched = false;
          for (var tni = 0; tni < targetNames.length; tni++) {
            if (bText.indexOf(targetNames[tni]) >= 0 || bVal.indexOf(depositBank) >= 0) {
              matched = true; break;
            }
          }
          if (matched) {
            bSel.value = bOpts[boi].value;
            bSel.dispatchEvent(new Event('change', { bubbles: true }));
            result.bankSet = true;
            console.log('[멜론타이머] 입금은행 선택: ' + bText + ' (value=' + bOpts[boi].value + ')');
            break;
          }
        }
        if (result.bankSet) break;
      }

      if (!result.bankSet) {
        console.warn('[멜론타이머] 입금은행 select 미발견, 텍스트 기반 탐색...');

        var bankInputs = doc.querySelectorAll('input[name*="bank"], input[name*="Bank"]');
        for (var bi = 0; bi < bankInputs.length; bi++) {
          var biv = (bankInputs[bi].value || '').toUpperCase();
          if (biv.indexOf(depositBank) >= 0) {
            bankInputs[bi].checked = true;
            bankInputs[bi].click();
            bankInputs[bi].dispatchEvent(new Event('change', { bubbles: true }));
            result.bankSet = true;
            console.log('[멜론타이머] 입금은행 라디오 선택: ' + biv);
            break;
          }
        }
      }
    }

    var taxInputs = doc.querySelectorAll(
      'input[name*="tax"], input[name*="Tax"], input[name*="dedu"], input[name*="Dedu"], ' +
      'input[name*="cashReceipt"], input[name*="CashReceipt"], ' +
      'input[name*="income"], input[name*="Income"]'
    );

    if (taxInputs.length > 0) {
      for (var ti = 0; ti < taxInputs.length; ti++) {
        var tVal = (taxInputs[ti].value || '').toLowerCase();
        var tLabel = '';

        var tLabelEl = taxInputs[ti].closest('label') || doc.querySelector('label[for="' + taxInputs[ti].id + '"]');
        if (tLabelEl) tLabel = tLabelEl.textContent || '';

        if (taxDeduction === 'none') {
          if (tVal === 'n' || tVal === 'no' || tVal === 'none' || tVal === '0' ||
              tLabel.indexOf('안 함') >= 0 || tLabel.indexOf('미발행') >= 0 ||
              tLabel.indexOf('신청안함') >= 0) {
            taxInputs[ti].checked = true;
            taxInputs[ti].click();
            result.taxSet = true;
            console.log('[멜론타이머] 소득공제: 안 함');
            break;
          }
        } else {
          if (tVal === 'y' || tVal === 'yes' || tVal === 'personal' || tVal === '1' ||
              tLabel.indexOf('소득공제') >= 0 || tLabel.indexOf('발행') >= 0 ||
              tLabel.indexOf('신청') >= 0) {
            taxInputs[ti].checked = true;
            taxInputs[ti].click();
            result.taxSet = true;
            console.log('[멜론타이머] 소득공제: 본인 신청');
            break;
          }
        }
      }
    } else {

      var taxCheckboxes = doc.querySelectorAll(
        'input[type="checkbox"][id*="tax"], input[type="checkbox"][id*="cash"], ' +
        'input[type="checkbox"][id*="dedu"]'
      );
      for (var tci = 0; tci < taxCheckboxes.length; tci++) {
        if (taxDeduction === 'personal' && !taxCheckboxes[tci].checked) {
          taxCheckboxes[tci].click();
          result.taxSet = true;
        } else if (taxDeduction === 'none' && taxCheckboxes[tci].checked) {
          taxCheckboxes[tci].click();
          result.taxSet = true;
        }
      }
      if (!result.taxSet) result.taxSet = true;
    }

    if (phoneOption === 'existing') {
      result.phoneSet = true;
      console.log('[멜론타이머] 연락처: 기존 번호 유지');
    } else if (phoneOption === 'custom' && customPhone) {
      var phoneDigits = customPhone.replace(/[^0-9]/g, '');

      var p1 = doc.querySelector('input[name*="hpNo1"], input[name*="phone1"], input[name*="hp1"], input[name*="cellNo1"]');
      var p2 = doc.querySelector('input[name*="hpNo2"], input[name*="phone2"], input[name*="hp2"], input[name*="cellNo2"]');
      var p3 = doc.querySelector('input[name*="hpNo3"], input[name*="phone3"], input[name*="hp3"], input[name*="cellNo3"]');

      if (p1 && p2 && p3 && phoneDigits.length >= 10) {
        var part1 = phoneDigits.substring(0, 3);
        var part2 = phoneDigits.substring(3, phoneDigits.length - 4);
        var part3 = phoneDigits.substring(phoneDigits.length - 4);
        p1.value = part1; p1.dispatchEvent(new Event('input', { bubbles: true }));
        p2.value = part2; p2.dispatchEvent(new Event('input', { bubbles: true }));
        p3.value = part3; p3.dispatchEvent(new Event('input', { bubbles: true }));
        result.phoneSet = true;
        console.log('[멜론타이머] 연락처 3분할 입력: ' + part1 + '-' + part2 + '-' + part3);
      } else {

        var singlePhone = doc.querySelector(
          'input[name*="phone"], input[name*="hp"], input[name*="mobile"], ' +
          'input[name*="Phone"], input[name*="cellNo"], input[type="tel"]'
        );
        if (singlePhone) {
          singlePhone.value = phoneDigits;
          singlePhone.dispatchEvent(new Event('input', { bubbles: true }));
          singlePhone.dispatchEvent(new Event('change', { bubbles: true }));
          result.phoneSet = true;
          console.log('[멜론타이머] 연락처 단일 필드 입력: ' + phoneDigits);
        }
      }
    }

    result.success = result.bankSet || true;
    console.log('[멜론타이머] 결제 정보 입력 결과: bank=' + result.bankSet +
      ', tax=' + result.taxSet + ', phone=' + result.phoneSet);
  } catch(e) {
    result.reason = e.message;
    console.error('[멜론타이머] 결제 정보 입력 오류:', e);
  }
  return result;
}

function mwAgreeAndSubmitPayment() {
  var result = { success: false, method: '', reason: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe || !iframe.contentDocument) { result.reason = 'no iframe'; return result; }
    var doc = iframe.contentDocument;
    var iframeWin;
    try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }

    var allAgreeChecked = false;

    var allAgreeSelectors = [
      'input[id*="allAgree"]', 'input[id*="AllAgree"]', 'input[id*="all_agree"]',
      'input[name*="allAgree"]', 'input[name*="AllAgree"]',
      '.check_all input[type="checkbox"]', '.agree_all input[type="checkbox"]',
      'input[id*="chkAll"]', 'input[id*="agreeAll"]',
    ];
    for (var asi = 0; asi < allAgreeSelectors.length; asi++) {
      var allCb = doc.querySelector(allAgreeSelectors[asi]);
      if (allCb && !allCb.checked) {
        allCb.click();
        allAgreeChecked = true;
        console.log('[멜론타이머] 전체동의 클릭: ' + allAgreeSelectors[asi]);
        break;
      } else if (allCb && allCb.checked) {
        allAgreeChecked = true;
        console.log('[멜론타이머] 전체동의 이미 체크됨');
        break;
      }
    }

    if (!allAgreeChecked) {
      var individualCbs = doc.querySelectorAll(
        'input[type="checkbox"][name*="agree"], input[type="checkbox"][name*="Agree"], ' +
        'input[type="checkbox"][id*="agree"], input[type="checkbox"][id*="Agree"], ' +
        'input[type="checkbox"][name*="chk"], input[type="checkbox"][class*="agree"]'
      );
      var checkedCount = 0;
      for (var ici = 0; ici < individualCbs.length; ici++) {
        if (!individualCbs[ici].checked) {
          individualCbs[ici].click();
        }
        checkedCount++;
      }
      if (checkedCount > 0) {
        allAgreeChecked = true;
        console.log('[멜론타이머] 개별 약관 ' + checkedCount + '개 체크');
      }
    }

    if (!allAgreeChecked) {
      var labels = doc.querySelectorAll('label, span, div');
      for (var li = 0; li < labels.length; li++) {
        var lText = (labels[li].textContent || '').trim();
        if ((lText.indexOf('전체') >= 0 && lText.indexOf('동의') >= 0) ||
            (lText.indexOf('모두') >= 0 && lText.indexOf('동의') >= 0)) {
          labels[li].click();
          allAgreeChecked = true;
          console.log('[멜론타이머] 전체동의 텍스트 클릭: "' + lText.substring(0, 20) + '"');
          break;
        }
      }
    }

    if (!allAgreeChecked) {
      console.warn('[멜론타이머] 약관 동의 체크박스 미발견');
    }

    var payClicked = false;

    if (iframeWin) {
      var payFuncs = ['goPayment', 'doPay', 'doPayment', 'fnPay', 'goOrder',
                      'doOrder', 'fnPayment', 'submitPayment', 'goPay'];
      for (var pfi = 0; pfi < payFuncs.length; pfi++) {
        if (typeof iframeWin[payFuncs[pfi]] === 'function') {
          try {
            iframeWin[payFuncs[pfi]]();
            payClicked = true;
            result.method = 'JS: ' + payFuncs[pfi] + '()';
            console.log('[멜론타이머] 결제 실행: ' + payFuncs[pfi] + '() 호출');
          } catch(pfe) {
            console.warn('[멜론타이머] ' + payFuncs[pfi] + '() 호출 실패:', pfe.message);
          }
          if (payClicked) break;
        }
      }
    }

    if (!payClicked) {
      var payBtnSelectors = [
        '#btnPayment', '#btnPay', '#btn_payment', '#btn_pay',
        '.btn_pay a', '.btn_payment a', '.btColorGreen',
        'button[class*="pay"]', 'a[class*="pay"]',
        'button[id*="pay"]', 'a[id*="pay"]',
      ];
      for (var pbsi = 0; pbsi < payBtnSelectors.length; pbsi++) {
        var payBtn = doc.querySelector(payBtnSelectors[pbsi]);
        if (payBtn) {
          var rect = payBtn.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            payBtn.click();
            payClicked = true;
            result.method = 'button: ' + payBtnSelectors[pbsi];
            console.log('[멜론타이머] 결제 버튼 클릭: ' + payBtnSelectors[pbsi]);
            break;
          }
        }
      }
    }

    if (!payClicked) {
      var allBtns = doc.querySelectorAll('button, a.btn, a[class*="btn"], input[type="button"]');
      var payKeywords = ['결제하기', '결제', '예매하기', '예매 확인', '결제 진행', '주문하기'];
      for (var abi = 0; abi < allBtns.length; abi++) {
        var abText = (allBtns[abi].textContent || allBtns[abi].value || '').trim();
        for (var pki = 0; pki < payKeywords.length; pki++) {
          if (abText.indexOf(payKeywords[pki]) >= 0) {
            allBtns[abi].click();
            payClicked = true;
            result.method = 'text button: "' + abText + '"';
            console.log('[멜론타이머] 결제 버튼 클릭: "' + abText + '"');
            break;
          }
        }
        if (payClicked) break;
      }
    }

    if (!payClicked) {
      result.reason = '결제 버튼을 찾을 수 없음';
      console.warn('[멜론타이머] 결제 버튼 미발견');
    }

    result.success = payClicked;
  } catch(e) {
    result.reason = e.message;
    console.error('[멜론타이머] 약관동의/결제 오류:', e);
  }
  return result;
}

function mwClickNextStep() {
  var result = { success: false, method: '' };
  try {
    var iframe = document.getElementById('oneStopFrame');
    if (!iframe) return result;
    var doc = iframe.contentDocument;
    var iframeWin;
    try { iframeWin = iframe.contentWindow; } catch(e) { iframeWin = null; }

    if (iframeWin && typeof iframeWin.goTicketType === 'function') {

      var selectedCount = 0;
      try { selectedCount = window.data ? window.data.selectedSeatCount : 0; } catch(e) {}
      try {
        if (!selectedCount && typeof parent !== 'undefined' && parent.data) {
          selectedCount = parent.data.selectedSeatCount;
        }
      } catch(e) {}

      iframeWin.goTicketType();
      result.success = true;
      result.method = 'goTicketType()';
      console.log('[멜론타이머] 다음 단계: goTicketType() 호출');
      return result;
    }

    if (doc) {
      var nextBtn = doc.querySelector('#nextTicketSelection');
      if (nextBtn) {
        nextBtn.click();
        result.success = true;
        result.method = '#nextTicketSelection';
        console.log('[멜론타이머] 다음 단계: #nextTicketSelection 클릭');
        return result;
      }
    }

    var selectors = [
      '.btNext a', '.btnOne.btnOneB',
      '#nextTicketSelection',
      '.btn_onestop a',
      '.btn_next', '.btColorGreen',
      'a.btn_reserve', '[id*="btnNext"]',
    ];
    var targetDoc = doc || document;
    for (var i = 0; i < selectors.length; i++) {
      var btn = targetDoc.querySelector(selectors[i]);
      if (btn) {
        var rect = btn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          btn.click();
          result.success = true;
          result.method = selectors[i];
          console.log('[멜론타이머] 다음 단계 버튼 클릭: ' + selectors[i]);
          return result;
        }
      }
    }

    console.warn('[멜론타이머] 다음 단계 버튼을 찾을 수 없음');
  } catch(e) {
    console.error('[멜론타이머] 다음 단계 클릭 오류:', e);
  }
  return result;
}

function tlmwReadScheduleState() {
  try {
    const RD = window.RESERVE_DATA;
    if (!RD) return { ok: false, reason: 'RESERVE_DATA 없음' };

    const rounds = (window.roundInfo || []).map((r, i) => ({
      index: i,
      productRound: r.productRound,
      scheduleId: r.scheduleId,
      productDate: r.productDate,
      displayTime: r.displayTime,
      soldOut: !!r.soldOut,
    }));

    return {
      ok: true,
      selectedDate: RD.SELECTED_DATE || '',
      selectedRound: RD.SELECTED_ROUND === 0 ? 0 : (RD.SELECTED_ROUND || ''),
      selectedSchedule: RD.SELECTED_SCHEDULE || '',
      roundCount: rounds.length,
      rounds,
      hasSelectScheduleItem: typeof window.selectScheduleItem === 'function',
    };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

function tlmwSelectRound(index, scheduleId) {
  try {
    var rounds = window.roundInfo || [];
    if (!rounds.length) return { ok: false, reason: '회차 정보 없음' };

    var i = -1;
    var want = String(scheduleId == null ? '' : scheduleId).replace(/\s+/g, '');
    if (want) {
      for (var k = 0; k < rounds.length; k++) {
        if (String(rounds[k].scheduleId) === want) { i = k; break; }
      }
      if (i < 0) {
        return { ok: false, reason: '회차 번호 ' + want + '이(가) 이 날짜의 회차 목록에 없어요' };
      }
    } else {
      i = parseInt(index, 10);
      if (isNaN(i) || i < 0) i = 0;
      if (i >= rounds.length) {
        return { ok: false, reason: '회차 순번 ' + i + '이(가) 범위를 벗어났어요 (이 날짜의 회차 ' + rounds.length + '개)' };
      }
    }

    var target = rounds[i];
    if (!target) return { ok: false, reason: '해당 회차 없음' };

    if (window.jQuery) {
      window.jQuery('[id^=round_]').removeClass('select');
    } else {
      document.querySelectorAll('[id^=round_]').forEach(function (el) { el.classList.remove('select'); });
    }

    if (typeof window.selectScheduleItem === 'function') {
      window.selectScheduleItem(i);
    } else {
      var a = document.querySelector('#round_' + target.productRound + ' a');
      if (a) a.click();
      else return { ok: false, reason: 'selectScheduleItem/링크 없음' };
    }

    var RD = window.RESERVE_DATA || {};
    var filled = !!(RD.SELECTED_ROUND || RD.SELECTED_ROUND === 0);

    var same = String(RD.SELECTED_SCHEDULE) === String(target.scheduleId);
    return {
      ok: filled && same,
      reason: filled ? (same ? '' : '다른 회차가 선택됨') : '선택 값이 채워지지 않음',
      index: i,
      selectedRound: RD.SELECTED_ROUND,
      selectedSchedule: RD.SELECTED_SCHEDULE,
      label: (target.productDate || '') + ' ' + (target.displayTime || ''),
    };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

function tlmwReserveNext() {
  try {
    const RD = window.RESERVE_DATA || {};
    if (!RD.SELECTED_DATE || (!RD.SELECTED_ROUND && RD.SELECTED_ROUND !== 0)) {
      return {
        ok: false,
        reason: '선택 미완료',
        selectedDate: RD.SELECTED_DATE || '',
        selectedRound: RD.SELECTED_ROUND || '',
      };
    }
    if (typeof window.reserveNext !== 'function') {
      return { ok: false, reason: 'reserveNext 없음' };
    }
    window.reserveNext();
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

function tlmwAlertGuard(opts) {
  try {
    var o = opts || {};
    var KEY = '__tlmAlertGuard';
    var g = window[KEY];
    var norm = function (t) { return String(t === undefined || t === null ? '' : t).replace(/\s+/g, ' ').trim(); };

    if (o.on) {
      if (!g || window.alert !== g.wrapper) {

        var prev = g;
        g = { orig: window.alert, log: (prev && prev.log) || [], known: {}, until: 0, wrapper: null };
        (function (guard) {
          guard.wrapper = function (msg) {
            var text = String(msg === undefined || msg === null ? '' : msg);
            var live = Date.now() < guard.until;
            var rec = { text: text, at: Date.now(), shown: true };
            if (live && guard.known[norm(text)]) {
              rec.shown = false;
              guard.log.push(rec);
              return undefined;
            }
            guard.log.push(rec);
            if (!live && window.alert === guard.wrapper) window.alert = guard.orig;
            return guard.orig.call(window, msg);
          };
        })(g);
        window[KEY] = g;
        window.alert = g.wrapper;
      }
      g.known = {};
      (Array.isArray(o.known) ? o.known : []).forEach(function (t) { var k = norm(t); if (k) g.known[k] = true; });
      g.until = Date.now() + Math.max(500, Math.min(15000, parseInt(o.ttlMs, 10) || 5000));
    } else if (o.on === false && g) {
      g.until = 0;
      if (window.alert === g.wrapper) window.alert = g.orig;
    }

    var since = Math.max(0, parseInt(o.since, 10) || 0);
    return {
      ok: true,
      active: !!(g && window.alert === g.wrapper && Date.now() < g.until),
      total: g ? g.log.length : 0,
      log: g ? g.log.slice(since) : [],
    };
  } catch (e) {
    return { ok: false, active: false, total: 0, log: [], reason: String((e && e.message) || e) };
  }
}

function tlmwSeatState() {
  try {
    var tkx = window.tk;
    var plan = tkx && tkx.state && tkx.state.plan;
    var sel = tkx && tkx.state && tkx.state.select;
    if (!plan || !sel) return { ok: false, reason: 'no-plan' };
    var grade = sel.selectedGrade || null;
    var blocks = [];
    if (grade && typeof plan.getBlocksInGradeByGradeId === 'function') {
      var list = plan.getBlocksInGradeByGradeId(grade.gradeId) || [];
      for (var i = 0; i < list.length; i++) {
        var b = list[i];
        if (!b) continue;
        var full = (plan.blockMap && plan.blockMap[b.blockId]) || b;
        blocks.push({
          blockId: b.blockId,
          name: String(full.blockName || b.blockName || ''),
          remain: typeof b.remainCnt === 'number' ? b.remainCnt : null,

          zone: !!(plan.blockZoneMap && plan.blockZoneMap[b.blockId]),
        });
      }
    }
    var T = sel.SELECTED_TYPE || {};
    return {
      ok: true,
      hasArea: !!plan.hasArea,

      directOnly: !!(plan.SELECT_TYPE && plan.selectType === plan.SELECT_TYPE.DIRECT),
      type: sel.selectedType === T.SELF_SELECT ? 'self' : (sel.selectedType === T.AUTO_SELECT ? 'auto' : 'none'),
      gradeId: grade ? grade.gradeId : null,
      blockId: sel.selectedBlock ? sel.selectedBlock.blockId : null,
      selectedCount: sel.selectedSeatMap ? Object.keys(sel.selectedSeatMap).length : 0,

      loading: (function () {
        try {
          var m = tkx.state.waitingDetail && tkx.state.waitingDetail.loading;
          for (var k in m) { if (Object.prototype.hasOwnProperty.call(m, k) && m[k] === false) return true; }
        } catch (e) {   }
        return false;
      })(),
      blocks: blocks,
    };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

function tlmwPickSeats(opts) {
  return (async function () {
    try {
      var o = opts || {};
      var count = Math.max(1, parseInt(o.count, 10) || 1);
      var adjacentOnly = o.adjacentOnly !== false;
      var back = o.position === 'back';
      var center = o.position === 'center';
      var balanced = o.position === 'balanced';
      var has = Object.prototype.hasOwnProperty;

      var trim = Math.max(0, Math.min(40, parseFloat(o.edgeTrim) || 0)) / 100;
      var avoid = {};
      (Array.isArray(o.avoid) ? o.avoid : []).forEach(function (id) { avoid[String(id)] = true; });

      var tkx = window.tk;
      var plan = tkx && tkx.state && tkx.state.plan;
      var sel = tkx && tkx.state && tkx.state.select;
      var EM = window.TLEventManager;
      var signals = EM && typeof EM.getInstance === 'function' && EM.getInstance() && EM.getInstance().signals;
      var signal = signals && signals.c2a_selectSeatEvent;
      if (!plan || !sel || !signal || typeof signal.dispatch !== 'function') return { status: 'not-ready', reason: 'no-plan' };

      var selectedIds = function () { return sel.selectedSeatMap ? Object.keys(sel.selectedSeatMap) : []; };
      if (selectedIds().length > 0) return { status: 'user' };

      var gradeId = sel.selectedGrade ? sel.selectedGrade.gradeId : null;
      var blockId = o.blockId != null ? o.blockId : (sel.selectedBlock ? sel.selectedBlock.blockId : null);

      var limTotal = Number(plan.limitTotalCount);
      if (limTotal > 0 && count > limTotal) return { status: 'limit', max: limTotal };

      var seatsHere = function () {
        var out = [];
        var map = plan.seatMap || {};
        for (var id in map) {
          if (!has.call(map, id)) continue;
          var st = map[id];
          if (!st) continue;
          if (blockId != null && String(st.blockId) !== String(blockId)) continue;
          out.push(st);
        }
        return out;
      };

      var waitMs = parseInt(o.waitMs, 10);
      var end = Date.now() + (isNaN(waitMs) ? 6000 : Math.max(0, waitMs));
      var all = [];
      var soldKnown = false;

      var busy = function () {
        if (!o.waitLoading) return false;
        try {
          var lm = tkx.state.waitingDetail && tkx.state.waitingDetail.loading;
          for (var lk in lm) { if (has.call(lm, lk) && lm[lk] === false) return true; }
        } catch (e) {   }
        return false;
      };
      for (;;) {
        all = seatsHere();
        if (all.length) {
          var sm = plan.seatSoldMap || {};
          for (var i = 0; i < all.length; i++) { if (has.call(sm, all[i].logicalSeatId)) { soldKnown = true; break; } }
          if (soldKnown && !busy()) break;
        }
        if (Date.now() >= end) break;
        await new Promise(function (r) { setTimeout(r, 100); });
      }
      if (!all.length) return { status: 'not-ready', reason: 'no-seats' };
      if (!soldKnown) return { status: 'not-ready', reason: 'no-sold-info' };
      if (busy()) return { status: 'not-ready', reason: 'loading' };
      if (selectedIds().length > 0) return { status: 'user' };

      var sold = plan.seatSoldMap || {};
      var isFree = function (st) {
        return !sold[st.logicalSeatId] && !avoid[String(st.logicalSeatId)] && (gradeId == null || st.gradeId === gradeId);
      };

      var rowVal = function (t) {
        t = String(t || '').trim();
        if (/^\d+$/.test(t)) return parseInt(t, 10);
        if (/^[A-Za-z]$/.test(t)) return t.toUpperCase().charCodeAt(0) - 64;
        return null;
      };
      var rowOf = function (st) {
        var m = String(st.mapInfo || '').match(/([0-9A-Za-z가-힣]+)\s*열/);
        var v = m ? rowVal(m[1]) : null;
        if (v !== null) return v;
        return (typeof st.rowIdx === 'number' && st.rowIdx >= 0) ? st.rowIdx : 0;
      };
      var rows = (function (text) {
        var t = String(text || '').replace(/열/g, '').trim();
        if (!t) return null;
        var p = t.split(/\s*[-~]\s*/);
        var a = rowVal(p[0]);
        var b = rowVal(p.length > 1 ? p[1] : p[0]);
        if (a === null || b === null) return null;
        return { lo: Math.min(a, b), hi: Math.max(a, b) };
      })(o.rows);

      var esc = function (t) { return t.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'); };
      var targets = String(o.targets || '').split(',').map(function (t) { return t.replace(/\s+/g, ''); }).filter(Boolean)
        .map(function (t) { return new RegExp('(^|[^0-9A-Za-z])' + esc(t) + '(?![0-9])'); });
      var targetRank = function (seats) {
        for (var i = 0; i < targets.length; i++) {
          for (var j = 0; j < seats.length; j++) {
            if (targets[i].test(String(seats[j].mapInfo || '').replace(/\s+/g, ''))) return i;
          }
        }
        return targets.length;
      };

      var windows = [];

      var edgeOf = function (lo, hi, len) {
        var cut = (trim > 0 && len > 4) ? Math.max(Math.ceil((hi - lo) * trim), 1) : 0;
        return { cut: cut, lo: lo + cut, hi: hi - cut, mid: (lo + hi) / 2, half: (hi - lo) / 2 };
      };
      var isEdge = function (e, ord) { return e.cut > 0 && (ord < e.lo || ord > e.hi); };

      var addRun = function (run, lo, hi, e) {
        for (var st = 0; st + count <= run.length; st++) {
          var left = st;
          var right = run.length - (st + count);
          var win = run.slice(st, st + count);

          if (right === 0 && left !== 0) win.reverse();
          var lonely = left === 1 || right === 1;

          var soft = lonely && run.length === count + 1;
          var first = run[st].__ord;
          var last = run[st + count - 1].__ord;
          var c = (first + last) / 2;
          windows.push({
            seats: win, lonely: lonely && !soft, soft: soft, mid: Math.abs(c - (lo + hi) / 2),
            midN: e.half > 0 ? Math.min(1, Math.abs(c - e.mid) / e.half) : 0,
            edge: isEdge(e, first) || isEdge(e, last),
          });
        }
      };
      var byLink = {};
      var loose = [];
      all.forEach(function (st) {
        if (st.linkedId >= 1 && st.orderNum >= 1) {
          var k = st.blockId + ':' + st.linkedId;
          (byLink[k] = byLink[k] || []).push(st);
        } else {
          loose.push(st);
        }
      });
      Object.keys(byLink).forEach(function (k) {
        var row = byLink[k].slice().sort(function (a, b) { return a.orderNum - b.orderNum; });
        var lo = row[0].orderNum;
        var hi = row[row.length - 1].orderNum;
        var e = edgeOf(lo, hi, row.length);
        var run = [];
        var flush = function () { if (run.length >= count) addRun(run, lo, hi, e); run = []; };
        row.forEach(function (st) {
          st.__edge = isEdge(e, st.orderNum);
          if (!isFree(st)) { flush(); return; }
          if (run.length && run[run.length - 1].orderNum + 1 !== st.orderNum) flush();
          st.__ord = st.orderNum;
          run.push(st);
        });
        flush();
      });

      if (loose.length) {
        var known = function (st) { return typeof st.rowIdx === 'number' && st.rowIdx >= 0 && typeof st.colIdx === 'number' && st.colIdx >= 0; };

        var rowAll = {};
        loose.forEach(function (st) {
          st.__edge = false;
          if (!known(st)) return;
          var ka = st.blockId + ':' + st.rowIdx;
          var ra = rowAll[ka] = rowAll[ka] || { lo: st.colIdx, hi: st.colIdx, n: 0 };
          if (st.colIdx < ra.lo) ra.lo = st.colIdx;
          if (st.colIdx > ra.hi) ra.hi = st.colIdx;
          ra.n++;
        });
        Object.keys(rowAll).forEach(function (ka) { rowAll[ka].e = edgeOf(rowAll[ka].lo, rowAll[ka].hi, rowAll[ka].n); });
        loose.forEach(function (st) { if (known(st)) st.__edge = isEdge(rowAll[st.blockId + ':' + st.rowIdx].e, st.colIdx); });

        var byRow = {};
        loose.forEach(function (st) {
          if (!isFree(st)) return;
          if (count === 1) { st.__ord = 0; windows.push({ seats: [st], lonely: false, soft: false, mid: 0, midN: 0, edge: !!st.__edge }); return; }
          if (!known(st)) return;
          var k = st.blockId + ':' + st.rowIdx;
          (byRow[k] = byRow[k] || []).push(st);
        });
        Object.keys(byRow).forEach(function (k) {
          var row = byRow[k].slice().sort(function (a, b) { return a.colIdx - b.colIdx; });
          var lo = row[0].colIdx;
          var hi = row[row.length - 1].colIdx;
          var run = [];
          var flush = function () { if (run.length >= count) addRun(run, lo, hi, rowAll[k].e); run = []; };
          row.forEach(function (st) {
            if (run.length && run[run.length - 1].colIdx + 1 !== st.colIdx) flush();
            st.__ord = st.colIdx;
            run.push(st);
          });
          flush();
        });
      }

      var scattered = false;
      if (!windows.length && count >= 2 && !adjacentOnly) {

        var free = all.filter(isFree).sort(function (a, b) { return back ? rowOf(b) - rowOf(a) : rowOf(a) - rowOf(b); });
        var inner = free.filter(function (st) { return !st.__edge; });
        if (inner.length >= count) free = inner;
        if (free.length >= count) {
          windows.push({ seats: free.slice(0, count), lonely: false, soft: false, mid: 0, midN: 0, edge: false });
          scattered = true;
        }
      }
      if (!windows.length) return { status: 'none', reason: 'no-run' };

      windows.forEach(function (w) {
        w.row = rowOf(w.seats[0]);
        w.inRows = !rows || w.seats.every(function (st) { var r = rowOf(st); return r >= rows.lo && r <= rows.hi; });
        w.target = targetRank(w.seats);
      });

      if (trim > 0 && windows.some(function (w) { return !w.edge; })) {
        windows = windows.filter(function (w) { return !w.edge || w.target < targets.length; });
      }

      if (balanced) {
        var minRow = Infinity;
        var maxRow = -Infinity;
        windows.forEach(function (w) { if (w.row < minRow) minRow = w.row; if (w.row > maxRow) maxRow = w.row; });
        var span = maxRow - minRow;
        windows.forEach(function (w) {
          var backN = span > 0 ? (w.row - minRow) / span : 0;
          w.score = 0.5 * (1 - backN) + 0.5 * (1 - (w.midN || 0));
        });
      }
      windows.sort(function (a, b) {
        return (a.target - b.target)
          || (Number(!a.inRows) - Number(!b.inRows))
          || (Number(a.lonely) - Number(b.lonely))
          || (Number(a.soft) - Number(b.soft))
          || (balanced ? b.score - a.score : 0)
          || (center ? a.mid - b.mid : 0)
          || (back ? b.row - a.row : a.row - b.row)
          || (a.mid - b.mid);
      });

      var deadCtl = plan.isSports && tkx.controller && tkx.controller.deadSeat && tkx.controller.deadSeat.deadSeatController;
      var deadCheck = function () {
        try {
          if (deadCtl && typeof deadCtl.getDeadSeatsAboutSelectedSeat === 'function') return deadCtl.getDeadSeatsAboutSelectedSeat() || [];
        } catch (e) {   }
        return [];
      };
      var release = function () {

        selectedIds().forEach(function (id) {
          var st = plan.seatMap[id];
          if (st && sel.selectedSeatMap[id]) signal.dispatch(st);
        });
        return selectedIds().length === 0;
      };

      for (var wi = 0; wi < windows.length && wi < 3; wi++) {
        var w = windows[wi];
        var ok = true;
        var refused = false;
        for (var si = 0; si < w.seats.length; si++) {
          var seat = plan.seatMap[w.seats[si].logicalSeatId] || w.seats[si];
          signal.dispatch(seat);
          if (!sel.selectedSeatMap || !sel.selectedSeatMap[seat.logicalSeatId]) { ok = false; refused = true; break; }
        }
        if (refused) {

          if (!release()) return { status: 'error', reason: 'stuck' };
          return { status: 'blocked' };
        }

        if (ok && selectedIds().length !== count) ok = false;
        if (ok && deadCheck().length > 0) ok = false;
        if (ok) {
          return {
            status: 'picked',
            seats: w.seats.map(function (st) { return String(st.mapInfo || st.logicalSeatId); }),
            ids: w.seats.map(function (st) { return String(st.logicalSeatId); }),
            lonely: !!(w.lonely || w.soft), scattered: scattered, inRows: !!w.inRows, target: w.target < targets.length,
            edge: !!w.edge,
          };
        }
        if (!release()) return { status: 'error', reason: 'stuck' };
        deadCheck();
      }
      return { status: 'none', reason: 'rejected' };
    } catch (e) {
      return { status: 'error', reason: String((e && e.message) || e) };
    }
  })();
}

function nolmwSeatInfo(opts) {
  var empty = function (reason) {
    return { ok: false, total: 0, read: 0, named: 0, grid: 0, seats: [], blocks: [], sample: '', reason: reason };
  };
  try {
    var o = opts || {};
    var limit = Math.max(1, parseInt(o.limit, 10) || 6000);
    var pack = o.pack === true;
    var nodes;
    if (Array.isArray(o.only)) {
      nodes = [];
      for (var q = 0; q < o.only.length && q < 60000; q++) {
        var one = document.getElementById('seat_block_' + o.only[q]);
        if (one && String(one.tagName).toLowerCase() === 'circle') nodes.push(one);
      }
    } else {
      nodes = document.querySelectorAll('circle.js-seat[id^="seat_block_"]');
    }
    var total = nodes.length;
    var out = { ok: true, total: total, read: 0, named: 0, grid: 0, seats: [], blocks: [], sample: '' };

    var keyOf = function (el) {
      var names = Object.keys(el);
      for (var i = 0; i < names.length; i++) {
        if (names[i].indexOf('__reactFiber$') === 0 || names[i].indexOf('__reactInternalInstance$') === 0) return names[i];
      }
      return null;
    };
    var str = function (v) { return v === null || v === undefined ? '' : String(v); };
    var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
    var money = function (v) {
      var n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      return typeof n === 'number' && isFinite(n) && n > 0 ? n : null;
    };

    if (pack) {

      out.pack = { blocks: [], grades: [], floors: [], rows: [] };
      out.grades = [];
      try {
        var box = document.querySelector('[class*="SeatMap_seatMap__"]');
        var bk = box ? keyOf(box) : null;
        var bf = bk ? box[bk] : null;
        for (var up = 0; bf && up < 14; up++, bf = bf.return) {
          var bp = bf.memoizedProps;
          if (bp && Array.isArray(bp.seatGradeInfos)) {
            for (var gi0 = 0; gi0 < bp.seatGradeInfos.length && gi0 < 200; gi0++) {
              var g0 = bp.seatGradeInfos[gi0];
              if (!g0 || typeof g0 !== 'object') continue;
              out.grades.push({ code: str(g0.seatGrade), name: str(g0.seatGradeName), price: money(g0.salesPrice), remain: num(g0.remainCount) });
            }
            break;
          }
        }
      } catch (e) {   }
    }
    if (!total) return out;

    var fiberKey = null;
    for (var k = 0; k < total && k < 50 && !fiberKey; k++) fiberKey = keyOf(nodes[k]);
    if (!fiberKey) { out.ok = false; out.reason = 'no-fiber'; return out; }

    var seenBlock = {};
    var tables = { block: {}, grade: {}, floor: {} };
    var indexOf = function (kind, list, key, value) {
      var at = tables[kind][key];
      if (at === undefined) { at = list.length; list.push(value); tables[kind][key] = at; }
      return at;
    };
    for (var n = 0; n < total && out.read < limit; n++) {
      var el = nodes[n];
      var cur = el[fiberKey];
      var seat = null;
      var blockKey = null;

      for (var d = 0; cur && d < 8; d++) {
        var p = cur.memoizedProps || cur.pendingProps;
        if (p && p.seat && typeof p.seat === 'object' && p.seat.seatInfoId !== undefined && p.seat.seatInfoId !== null
          && 'seat_block_' + p.seat.seatInfoId === el.id) {
          seat = p.seat;
          blockKey = p.blockKey;
          break;
        }
        cur = cur.return;
      }
      if (!seat) continue;
      if (blockKey === undefined || blockKey === null || blockKey === '') {
        var group = el.parentNode;
        blockKey = group && group.id && String(group.id).indexOf('seat_block_') === 0 ? String(group.id).slice(11) : '';
      }
      blockKey = str(blockKey);
      var gid = seat.seatGroupId;
      var item = {
        id: el.id,
        block: blockKey,
        grade: str(seat.seatGradeName),
        gcode: str(seat.seatGrade),
        floor: str(seat.floor),
        row: str(seat.rowNo),
        no: str(seat.seatNo),
        ri: num(seat.rowIdx),
        ci: num(seat.colIdx),
        gid: gid === null || gid === undefined || gid === '' || gid === 0 ? null : str(gid),
      };
      if (pack) {
        out.pack.rows.push([
          el.id.slice(11),
          indexOf('block', out.pack.blocks, blockKey, blockKey),
          indexOf('grade', out.pack.grades, item.grade + '\u0001' + item.gcode, [item.grade, item.gcode]),
          indexOf('floor', out.pack.floors, item.floor, item.floor),
          item.row, item.no, item.ri, item.ci, item.gid, money(seat.salesPrice),
        ]);
      } else {
        out.seats.push(item);
      }
      out.read++;
      if (item.floor || item.row || item.no) {
        out.named++;
        if (!out.sample) out.sample = [item.floor, item.row, item.no ? item.no + '번' : ''].filter(Boolean).join(' ');
      }
      if (item.ri !== null && item.ci !== null) out.grid++;
      if (blockKey && !seenBlock[blockKey]) {
        seenBlock[blockKey] = true;
        if (out.blocks.length < 12) out.blocks.push(blockKey);
      }
    }
    if (!out.read) { out.ok = false; out.reason = 'no-seat-props'; }
    return out;
  } catch (e) {
    return empty(String((e && e.message) || e));
  }
}

function nolmwSeatBlocks() {
  var fail = function (reason) { return { ok: false, blocks: [], view: null, reason: reason }; };
  try {
    var box = document.querySelector('[class*="SeatMap_seatMap__"]');
    if (!box) return fail('no-map');
    var keyOf = function (el) {
      var names = Object.keys(el);
      for (var i = 0; i < names.length; i++) {
        if (names[i].indexOf('__reactFiber$') === 0 || names[i].indexOf('__reactInternalInstance$') === 0) return names[i];
      }
      return null;
    };
    var key = keyOf(box);
    if (!key) return fail('no-fiber');

    var fin = function (v) { return (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && isFinite(Number(v)); };
    var isBlock = function (b) {
      return !!b && typeof b === 'object' && typeof b.blockKey === 'string' && b.blockKey !== ''
        && fin(b.absoluteLeft) && fin(b.absoluteRight) && fin(b.absoluteTop) && fin(b.absoluteBottom);
    };
    var best = null;
    var consider = function (a) {
      if (!Array.isArray(a) || !a.length || a.length > 5000 || !isBlock(a[0]) || !isBlock(a[a.length - 1])) return false;
      if (!best || a.length > best.length) best = a;
      return true;
    };
    var budget = 8000;
    var scan = function (v, depth) {
      if (budget-- <= 0 || v === null || typeof v !== 'object') return;
      if (consider(v)) return;
      if (depth >= 3) return;

      if (v.nodeType || v.$$typeof || (typeof v.tag === 'number' && 'return' in v)) return;
      if (typeof Map !== 'undefined' && (v instanceof Map || v instanceof Set)) return;
      var i;
      if (Array.isArray(v)) {
        for (i = 0; i < v.length && i < 16; i++) scan(v[i], depth + 1);
        return;
      }
      var names;
      try { names = Object.keys(v); } catch (e) { return; }
      for (i = 0; i < names.length && i < 24; i++) {
        var child;
        try { child = v[names[i]]; } catch (e) { continue; }
        scan(child, depth + 1);
      }
    };

    var fiber = box[key];
    for (var up = 0; fiber && up < 14 && !best; up++, fiber = fiber.return) {
      var props = fiber.memoizedProps;
      if (props && typeof props === 'object') consider(props.seatBlocks);

      var hook = fiber.memoizedState;
      var guard = 0;
      while (hook && typeof hook === 'object' && 'next' in hook && guard++ < 400) {
        scan(hook.memoizedState, 0);
        hook = hook.next;
      }
    }
    if (!best) return fail('no-blocks');

    var view = null;
    var svg = box.querySelector('svg[viewBox]');
    var vb = svg ? String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number) : [];
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) view = { w: vb[2], h: vb[3] };
    if (!view) {
      var img = box.querySelector('[class*="SeatMap_placeImg__"] img');
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) view = { w: img.naturalWidth, h: img.naturalHeight };
    }

    var blocks = [];
    for (var i = 0; i < best.length; i++) {
      var b = best[i];
      if (!isBlock(b)) continue;
      var name = b.selfDefineBlock === null || b.selfDefineBlock === undefined ? '' : String(b.selfDefineBlock);
      if (!name) { var at = b.blockKey.indexOf(':'); name = at >= 0 ? b.blockKey.slice(at + 1) : b.blockKey; }
      blocks.push({
        key: b.blockKey, name: name,
        l: Math.min(Number(b.absoluteLeft), Number(b.absoluteRight)), r: Math.max(Number(b.absoluteLeft), Number(b.absoluteRight)),
        t: Math.min(Number(b.absoluteTop), Number(b.absoluteBottom)), b: Math.max(Number(b.absoluteTop), Number(b.absoluteBottom)),
      });
    }
    if (!blocks.length) return fail('no-blocks');
    return { ok: true, blocks: blocks, view: view };
  } catch (e) {
    return fail(String((e && e.message) || e));
  }
}

function nolmwPriceInfo() {
  var fail = function (reason) { return { ok: false, groups: [], reason: reason }; };
  try {
    var groups = document.querySelectorAll('[class*="PriceGroup_group__"]');
    if (!groups.length) return fail('no-groups');
    var keyOf = function (el) {
      var names = Object.keys(el);
      for (var i = 0; i < names.length; i++) {
        if (names[i].indexOf('__reactFiber$') === 0 || names[i].indexOf('__reactInternalInstance$') === 0) return names[i];
      }
      return null;
    };
    var str = function (v) { return v === null || v === undefined ? '' : String(v); };
    var num = function (v) {
      var n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      return typeof n === 'number' && isFinite(n) ? n : 0;
    };
    var out = { ok: true, groups: [] };
    var known = 0;
    for (var g = 0; g < groups.length && g < 60; g++) {
      var title = groups[g].querySelector('[class*="PriceGroup_title__"]');
      var group = { name: title ? str(title.textContent).replace(/\s+/g, ' ').trim() : '', rows: [] };
      var items = groups[g].querySelectorAll('li[class*="PriceItem_typeItem__"]');
      for (var r = 0; r < items.length && r < 200; r++) {
        var li = items[r];
        var key = keyOf(li);
        var cur = key ? li[key] : null;
        var p = null;

        for (var d = 0; cur && d < 6 && !p; d++) {
          var props = cur.memoizedProps || cur.pendingProps;
          if (props && props.price && typeof props.price === 'object' && ('pgCode' in props.price) && ('priceGrade' in props.price)) p = props.price;
          cur = cur.return;
        }
        if (!p) { group.rows.push({ known: false }); continue; }
        known++;
        group.rows.push({
          known: true,
          seatGrade: str(p.seatGrade), seatGradeName: str(p.seatGradeName),
          pgCode: str(p.pgCode), priceGrade: str(p.priceGrade), priceGradeName: str(p.priceGradeName),
          discountName: str(p.discountName).trim(), discountValue: num(p.discountValue), discountType: str(p.discountType),
          discountSeq: num(p.discountSeq), kindOfDiscount: str(p.kindOfDiscount),
          certify: str(p.randomCertifySeq), membership: !!p.isMembership, hpoint: !!p.isHPointCertify,
          kindOfSettle: str(p.kindOfSettle), issueCode: str(p.issueCode), cardKind: str(p.cardKind), dbl: !!p.dblDiscountOrNot,
          setType: str(p.priceSettingType), setCount: num(p.priceSettingCount),
          maxCount: num(p.priceMaxCount), remain: num(p.remainCount),
          notice: str(p.notice), price: num(p.discountSalesPrice),
        });
      }
      out.groups.push(group);
    }
    if (!known) return fail('no-price-props');
    return out;
  } catch (e) {
    return fail(String((e && e.message) || e));
  }
}

let melonRecalTimeout = null;
let melonRecalDone = false;

function clearAllTimers() {
  chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.clear(WATCHDOG_ALARM);
  if (refreshTimeout) {
    clearTimeout(refreshTimeout);
    refreshTimeout = null;
  }
  if (melonRecalTimeout) {
    clearTimeout(melonRecalTimeout);
    melonRecalTimeout = null;
  }
  stopKeepAlive();
}

function melonScheduleRecal(remaining) {
  if (melonRecalDone || melonRecalTimeout || !(remaining > 25000)) return;
  melonRecalTimeout = setTimeout(() => {
    melonRecalTimeout = null;
    melonRecalibrate().catch((e) => console.warn('[멜론타이머] 시계 재점검 실패:', e && e.message));
  }, remaining - 20000);
}

async function melonRecalibrate() {
  const { timerState: st } = await chrome.storage.local.get('timerState');

  if (!st || !st.isRunning || !st.targetTimestamp || typeof st.refreshOffsetSec !== 'number') return;

  const clock = await measureClockOffset('melon', { fresh: true });
  melonRecalDone = true;
  if (!clock) {
    sendLog('🕒 시계를 다시 재지 못했어요. 처음 잰 값으로 진행해요', '');
    return;
  }

  const refreshTs = st.targetTimestamp - st.refreshOffsetSec * 1000 - clock.offsetMs;
  const diff = refreshTs - st.refreshTimestamp;
  if (Math.abs(diff) < 30) return;

  const { timerState: now } = await chrome.storage.local.get('timerState');
  if (!now || !now.isRunning || isExecuting) return;

  const next = { ...now, refreshTimestamp: refreshTs, clockOffsetMs: clock.offsetMs };
  await chrome.storage.local.set({ timerState: next });
  chrome.alarms.create(ALARM_NAME, { when: refreshTs });
  if (refreshTimeout) clearTimeout(refreshTimeout);
  startKeepAlive();
  refreshTimeout = setTimeout(() => executeRefreshAndInject(next), Math.max(0, refreshTs - Date.now()));
  console.log(`[멜론타이머] 시계 재점검: 서버−PC=${clock.offsetMs}ms → 새로고침 시각 ${diff > 0 ? '+' : ''}${diff}ms 조정`);
  sendLog(`🕒 시계를 다시 쟀어요. 시작 시각을 ${diff > 0 ? '+' : ''}${diff}ms 맞췄어요`, '');
}

const keepAliveOwners = new Set();

function startKeepAlive(owner = 'melon') {
  keepAliveOwners.add(owner);
  if (keepAliveInterval) return;
  keepAliveInterval = setInterval(() => {
    chrome.runtime.getPlatformInfo(() => {});
  }, 20000);
  console.log(`[티켓매크로] keep-alive 시작 (${owner})`);
}

function stopKeepAlive(owner = 'melon') {
  keepAliveOwners.delete(owner);
  if (keepAliveOwners.size > 0) return;
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
    console.log('[티켓매크로] keep-alive 중지');
  }
}

const STALE_TIMER_MS = 60 * 1000;

async function startTimer(state) {
  clearAllTimers();
  isExecuting = false;
  melonRecalDone = false;

  const { refreshTimestamp } = state;
  const now = Date.now();
  const delay = refreshTimestamp - now;

  if (delay < -STALE_TIMER_MS) {
    console.warn(`[멜론타이머] 오픈 시각이 ${Math.round(-delay / 1000)}초 지난 타이머 → 만료 처리`);
    sendLog('⏰ 오픈 시각이 지난 타이머라 실행하지 않았어요', 'error');
    await chrome.storage.local.set({ timerState: { isRunning: false, expired: true } });
    return;
  }

  if (delay <= 0) {
    await executeRefreshAndInject(state);
    return;
  }

  chrome.alarms.create(ALARM_NAME, { when: refreshTimestamp });

  chrome.alarms.create(WATCHDOG_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: 1,
  });

  if (delay <= 5 * 60 * 1000) {
    startKeepAlive();
    refreshTimeout = setTimeout(async () => {
      await executeRefreshAndInject(state);
    }, delay);
    melonScheduleRecal(delay);
  }

  const refreshTime = new Date(refreshTimestamp);
  console.log(`[멜론타이머] 타이머 설정됨: ${delay}ms 후 (${refreshTime.toLocaleTimeString('ko-KR')}) | alarm=${ALARM_NAME}, watchdog=1분주기, keepAlive=${delay <= 5*60*1000}`);
}

async function executeRefreshAndInject(state) {

  if (isExecuting) {
    console.log('[멜론타이머] 이미 실행 중 → 스킵');
    return;
  }
  isExecuting = true;
  clearAllTimers();

  const {
    targetUrl,
    dateIndex = 1,
    timeIndex = 0,
    autoInject = true,
    injectDelay = 500,
    playSound = true,
  } = state;

  console.log(`[멜론타이머] 🎯 실행! ${new Date().toLocaleTimeString('ko-KR')}`);
  sendLog('공연 페이지를 새로고침하는 중이에요', 'success');

  try {

    const [tabs1, tabs2] = await Promise.all([
      chrome.tabs.query({ url: 'https://ticket.melon.com/*' }),
      chrome.tabs.query({ url: 'https://tkglobal.melon.com/*' }),
    ]);
    const tabs = [...tabs1, ...tabs2];
    let targetTab = null;

    for (const tab of tabs) {
      try {
        if (tab.url && targetUrl && tab.url.includes(new URL(targetUrl).search)) {
          targetTab = tab;
          break;
        }
      } catch (e) {}
    }
    if (!targetTab && tabs.length > 0) {
      targetTab = tabs[0];
    }

    if (targetTab) {
      await chrome.tabs.update(targetTab.id, { active: true });
      await chrome.tabs.reload(targetTab.id, { bypassCache: true });
      console.log(`[멜론타이머] 기존 탭 새로고침 (ID: ${targetTab.id})`);
      sendLog(`탭을 새로고침했어요 (ID: ${targetTab.id})`);
    } else {
      targetTab = await chrome.tabs.create({ url: targetUrl, active: true });
      console.log(`[멜론타이머] 새 탭 열기 (ID: ${targetTab.id})`);
      sendLog(`새 탭을 열었어요 (ID: ${targetTab.id})`);
    }

    if (autoInject) {

      await waitForTabLoad(targetTab.id, 15000);
      sendLog(`페이지를 다 불러왔어요. ${injectDelay}ms 뒤에 자동 호출을 실행해요`);

      await sleep(injectDelay);

      try {
        await chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          world: 'MAIN',
          func: () => {
            try {
              sessionStorage.removeItem('NFMPT.data');
              sessionStorage.removeItem('NFMPT.stdData');
              sessionStorage.removeItem('NFMPT.lastTime');
              sessionStorage.removeItem('NFMPT.reqCnt');
              console.log('[멜론타이머] MProtect 데이터 클리어 (background 주입)');
            } catch(e) {}
          },
        });
      } catch (e) {
        console.warn('[멜론타이머] MProtect 클리어 주입 실패:', e.message);
      }

      await chrome.scripting.executeScript({
        target: { tabId: targetTab.id },
        world: 'MAIN',
        func: autoCallCodeFunc,
        args: [dateIndex, timeIndex],
      });

      console.log(`[멜론타이머] 자동호출 코드 주입 완료 (날짜: ${dateIndex}, 회차: ${timeIndex})`);
      sendLog(`✅ 자동 호출을 실행했어요 · 날짜 순번 ${dateIndex} · 회차 순번 ${timeIndex}`, 'success');

      const popupDetector = (tabId, changeInfo, tab) => {
        if (changeInfo.status === 'complete' && tab.url && tab.url.includes('/reservation/popup')) {
          chrome.tabs.onUpdated.removeListener(popupDetector);
          clearTimeout(detectorTimeout);
          console.log(`[멜론타이머] 예매 팝업 탭 감지 (ID: ${tabId})`);
          sendLog('예매창이 떴어요');
          chrome.runtime.sendMessage({
            action: 'flow-status-update',
            state: 'popup_detected',
            timestamp: Date.now(),
          }).catch(() => {});

          setTimeout(async () => {
            try {
              const resp = await chrome.tabs.sendMessage(tabId, { action: 'ping' });
              if (resp && resp.status === 'alive') {
                sendLog('예매창에서 확장이 움직이기 시작했어요');
              }
            } catch (e) {

              console.log('[멜론타이머] 팝업 content script 아직 미로드, 자동 주입 대기');
            }
          }, 300);
        }
      };
      chrome.tabs.onUpdated.addListener(popupDetector);

      const detectorTimeout = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(popupDetector);
      }, 30000);
    }

    if (playSound) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          func: () => {
            try {
              const ctx = new (window.AudioContext || window.webkitAudioContext)();
              const beep = (freq, start, dur) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.connect(g); g.connect(ctx.destination);
                o.type = 'sine'; o.frequency.value = freq;
                g.gain.setValueAtTime(0.3, start);
                g.gain.exponentialRampToValueAtTime(0.01, start + dur);
                o.start(start); o.stop(start + dur);
              };
              const t = ctx.currentTime;
              beep(880, t, 0.12);
              beep(1100, t + 0.15, 0.12);
              beep(1320, t + 0.3, 0.25);
            } catch (e) {}
          },
        });
      } catch (e) {}
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId: targetTab.id },
        func: (dateIdx, timeIdx) => {
          const div = document.createElement('div');
          div.id = 'melon-timer-indicator';
          div.innerHTML = `
            <div style="
              position: fixed; top: 12px; right: 12px; z-index: 999999;
              background: radial-gradient(circle at 18px 50%, #03b26c 4px, transparent 4.5px), #333d4b; color: #fff;
              padding: 12px 18px 12px 34px; border-radius: 16px;
              font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', Pretendard, 'Noto Sans KR', 'Malgun Gothic', sans-serif;
              font-size: 15px; line-height: 22.5px; font-weight: 600;
              box-shadow: 0 8px 24px rgba(0,0,0,.2);
              animation: mtSlide 0.4s ease; pointer-events: none;
            ">
              자동 호출을 실행했어요 · 날짜 순번 ${dateIdx} · 회차 순번 ${timeIdx}
            </div>
            <style>
              @keyframes mtSlide {
                from { transform: translateX(120%); opacity: 0; }
                to { transform: translateX(0); opacity: 1; }
              }
            </style>
          `;
          document.body.appendChild(div);
          setTimeout(() => div.remove(), 10000);
        },
        args: [dateIndex, timeIndex],
      });
    } catch (e) {}

    chrome.runtime.sendMessage({ action: 'timerFired' }).catch(() => {});

    await chrome.storage.local.set({
      timerState: { isRunning: false, completed: true },
    });

  } catch (err) {
    console.error('[멜론타이머] 실행 오류:', err);
    sendLog(`❌ 문제가 생겼어요: ${err.message}`, 'error');

    await chrome.storage.local.set({
      timerState: { isRunning: false, completed: false, error: err.message },
    }).catch(() => {});
  } finally {
    isExecuting = false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForTabLoad(tabId, timeout = 15000) {
  return new Promise((resolve) => {
    const start = Date.now();

    function check() {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError) {
          resolve();
          return;
        }
        if (tab.status === 'complete') {
          resolve();
        } else if (Date.now() - start > timeout) {
          console.log('[멜론타이머] 페이지 로드 타임아웃, 진행합니다.');
          resolve();
        } else {
          setTimeout(check, 100);
        }
      });
    }
    check();
  });
}

function sendLog(text, type = '') {
  chrome.runtime.sendMessage({ action: 'log', text, type }).catch(() => {});
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    console.log('[멜론타이머] 🔔 메인 alarm 발동!');
    const { timerState } = await chrome.storage.local.get('timerState');
    if (timerState && timerState.isRunning) {
      const remaining = timerState.refreshTimestamp - Date.now();
      if (remaining <= 0) {
        await executeRefreshAndInject(timerState);
      } else if (remaining <= 60000) {

        startKeepAlive();
        refreshTimeout = setTimeout(() => executeRefreshAndInject(timerState), remaining);
        melonScheduleRecal(remaining);
      }
    }
    return;
  }

  if (alarm.name === WATCHDOG_ALARM) {
    const { timerState } = await chrome.storage.local.get('timerState');
    if (!timerState || !timerState.isRunning) {
      chrome.alarms.clear(WATCHDOG_ALARM);
      stopKeepAlive();
      return;
    }
    const remaining = timerState.refreshTimestamp - Date.now();
    console.log(`[멜론타이머] 🐕 watchdog 체크: ${Math.round(remaining/1000)}초 남음`);
    if (remaining <= 0) {

      await executeRefreshAndInject(timerState);
    } else if (remaining <= 5 * 60 * 1000 && !keepAliveInterval) {

      startKeepAlive();
      if (!refreshTimeout) {
        refreshTimeout = setTimeout(async () => {
          await executeRefreshAndInject(timerState);
        }, remaining);
        melonScheduleRecal(remaining);
        console.log(`[멜론타이머] watchdog → 정밀 타이머 설정: ${remaining}ms`);
      }
    }
    return;
  }

  if (alarm.name === TL_ALARM_NAME || alarm.name === TL_WATCHDOG_ALARM) {
    const { tlTimerState } = await chrome.storage.local.get('tlTimerState');
    if (!tlTimerState || !tlTimerState.isRunning) {
      chrome.alarms.clear(TL_WATCHDOG_ALARM);
      stopKeepAlive('ticketlink');
      return;
    }

    const remaining = tlTimerState.openTimestamp - Date.now();
    if (alarm.name === TL_WATCHDOG_ALARM) {
      console.log(`[티켓링크] 🐕 watchdog 체크: ${Math.round(remaining / 1000)}초 남음`);
    }

    if (remaining <= 0) {
      await tlFire(tlTimerState);
    } else if (remaining <= 5 * 60 * 1000) {

      tlArmPrecise(tlTimerState, remaining);
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'startTimer') {
    member.requireAuth().then((auth) => {
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      chrome.storage.local.get('settings').then(({ settings }) => {
        if (settings && settings.ocrEnabled) {
          preloadOCR();
        }
      });
      startTimer(msg);
      sendResponse({ status: 'ok' });
    });
    return true;
  }

  if (msg.action === 'stopTimer') {
    clearAllTimers();
    chrome.storage.local.set({ timerState: { isRunning: false } });
    sendResponse({ status: 'ok' });
    return;
  }

  if (msg.action === 'injectNow') {
    member.requireAuth().then((auth) => {
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      executeRefreshAndInject({
        targetUrl: msg.targetUrl,
        dateIndex: msg.dateIndex,
        timeIndex: msg.timeIndex,
        autoInject: true,
        injectDelay: msg.injectDelay || 500,
        playSound: msg.playSound,
      });
      sendResponse({ status: 'ok' });
    });
    return true;
  }

  if (msg.action === 'request-ocr') {
    (async () => {
      try {
        const { settings } = await chrome.storage.local.get('settings');
        const engine = (settings && settings.ocrEngine) || 'tesseract';
        const apiKey = (settings && settings.claudeApiKey) || '';
        const multiCandidate = msg.multiCandidate || false;

        console.log('[멜론타이머] OCR 요청 수신, 엔진:', engine, ', multi:', multiCandidate, ', 이미지 크기:', (msg.imageData || '').length);

        const visionOpts = {
          expectedLength: msg.expectedLength || 0,
          cleanedImage: msg.cleanedImage || null,
        };

        async function tesseractMultiOCR(imageData) {
          await ensureOffscreenDocument();
          try {
            return await chrome.runtime.sendMessage({
              action: 'ocr-recognize',
              imageData,
              multiCandidate: true,
            });
          } catch (msgErr) {
            console.warn('[멜론타이머] Offscreen 메시지 오류, 재시도:', msgErr.message);
            offscreenCreating = null;
            try {
              const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
              if (contexts.length > 0) await chrome.offscreen.closeDocument();
            } catch (e) {}
            await ensureOffscreenDocument();
            return await chrome.runtime.sendMessage({
              action: 'ocr-recognize',
              imageData,
              multiCandidate: true,
            });
          }
        }

        function mergeCandidates(tessCandidates, claudeResult) {
          const all = [];

          if (tessCandidates && tessCandidates.length > 0) {
            for (const c of tessCandidates) {
              all.push({ text: c.text, confidence: c.confidence, strategy: 'tess:' + c.strategy, engine: 'tesseract' });
            }
          }

          if (claudeResult && claudeResult.success && claudeResult.text) {
            const ct = claudeResult.text.toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (ct.length >= 3 && ct.length <= 8) {
              all.push({
                text: ct,
                confidence: Math.max(claudeResult.confidence || 90, 85),
                strategy: 'claude-vision', engine: 'claude',
              });
            }

            const alt = (claudeResult.alt || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (alt && alt !== ct && alt.length >= 3 && alt.length <= 8) {
              all.push({
                text: alt,

                confidence: Math.min(84, Math.max(70, (claudeResult.confidence || 90) - 15)),
                strategy: 'claude-vision-alt', engine: 'claude',
              });
            }
          }

          const seen = {};
          const unique = [];
          for (const c of all) {
            if (!seen[c.text] || seen[c.text].confidence < c.confidence) {
              seen[c.text] = c;
            }
          }
          for (const key of Object.keys(seen)) {
            unique.push(seen[key]);
          }

          unique.sort((a, b) => b.confidence - a.confidence);
          return unique;
        }

        if (engine === 'claude' && apiKey) {
          try {
            const claudeResult = await callClaudeVisionOCR(msg.imageData, apiKey, visionOpts);
            if (multiCandidate) {
              const candidates = mergeCandidates([], claudeResult);
              sendResponse({ success: true, candidates, best: candidates[0] || { text: '', confidence: 0 } });
            } else {
              sendResponse(claudeResult);
            }
            return;
          } catch (claudeErr) {
            console.error('[멜론타이머] Claude API 오류:', claudeErr.message);
            sendResponse({ success: false, error: 'Claude API: ' + claudeErr.message });
            return;
          }
        }

        if (engine === 'hybrid' && apiKey) {
          console.log('[멜론타이머] 하이브리드 병렬 OCR 시작...');

          const [tessSettled, claudeSettled] = await Promise.allSettled([
            tesseractMultiOCR(msg.imageData),
            callClaudeVisionOCR(msg.imageData, apiKey, visionOpts),
          ]);

          let tessCandidates = [];
          if (tessSettled.status === 'fulfilled' && tessSettled.value && tessSettled.value.success) {
            tessCandidates = tessSettled.value.candidates || [];

            if (tessCandidates.length === 0 && tessSettled.value.text) {
              tessCandidates = [{ text: tessSettled.value.text, confidence: tessSettled.value.confidence || 0, strategy: 'single' }];
            }
          } else if (tessSettled.status === 'rejected') {
            console.warn('[멜론타이머] Tesseract 실패 (hybrid):', tessSettled.reason);
          }

          let claudeResult = null;
          if (claudeSettled.status === 'fulfilled') {
            claudeResult = claudeSettled.value;
          } else {
            console.warn('[멜론타이머] Claude API 실패 (hybrid):', claudeSettled.reason);
          }

          console.log(`[멜론타이머] 하이브리드 결과: Tesseract ${tessCandidates.length}개 후보, Claude ${claudeResult && claudeResult.success ? '"' + claudeResult.text + '"' : '실패'}`);

          if (multiCandidate) {
            const candidates = mergeCandidates(tessCandidates, claudeResult);
            console.log(`[멜론타이머] 병합 후보 ${candidates.length}개: ${candidates.slice(0, 5).map(c => c.text + '(' + Math.round(c.confidence) + '%,' + c.engine + ')').join(', ')}`);
            sendResponse({ success: candidates.length > 0, candidates, best: candidates[0] || { text: '', confidence: 0 } });
          } else {

            if (claudeResult && claudeResult.success && claudeResult.text) {
              const ct = claudeResult.text.toUpperCase().replace(/[^A-Z0-9]/g, '');
              if (ct.length >= 3 && ct.length <= 8) {
                sendResponse(claudeResult);
                return;
              }
            }
            if (tessCandidates.length > 0) {
              const best = tessCandidates[0];
              sendResponse({ success: true, text: best.text, confidence: best.confidence, engine: 'tesseract' });
              return;
            }
            sendResponse({ success: false, error: 'Both engines failed' });
          }
          return;
        }

        if (multiCandidate) {
          const tessResult = await tesseractMultiOCR(msg.imageData);
          if (tessResult && tessResult.success) {
            const candidates = (tessResult.candidates || []).map(c => ({
              ...c, engine: 'tesseract',
            }));
            console.log(`[멜론타이머] Tesseract 후보 ${candidates.length}개`);
            sendResponse({ success: candidates.length > 0, candidates, best: candidates[0] || { text: '', confidence: 0 } });
          } else {
            sendResponse({ success: false, error: tessResult ? tessResult.error : 'null response', candidates: [] });
          }
        } else {

          await ensureOffscreenDocument();
          let result = null;
          try {
            result = await chrome.runtime.sendMessage({
              action: 'ocr-recognize',
              imageData: msg.imageData,
            });
          } catch (msgErr) {
            console.error('[멜론타이머] Offscreen 메시지 오류:', msgErr.message);
            offscreenCreating = null;
            try {
              const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
              if (contexts.length > 0) await chrome.offscreen.closeDocument();
            } catch (e) {}
            await ensureOffscreenDocument();
            result = await chrome.runtime.sendMessage({
              action: 'ocr-recognize',
              imageData: msg.imageData,
            });
          }
          if (result) result.engine = 'tesseract';
          console.log('[멜론타이머] OCR 결과:', result ? `text="${result.text}", conf=${result.confidence}` : 'null');
          sendResponse(result || { success: false, error: 'null response from offscreen' });
        }
      } catch (err) {
        console.error('[멜론타이머] OCR 전체 파이프라인 오류:', err);
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'get-page-data') {
    (async () => {
      try {
        const platform = ['melon', 'ticketlink', 'nol'].includes(msg.platform) ? msg.platform : 'melon';
        const patterns = platform === 'ticketlink'
          ? ['https://www.ticketlink.co.kr/*', 'https://m.ticketlink.co.kr/*']
          : platform === 'nol'
            ? ['https://nol.yanolja.com/ticket/*', 'https://tickets.interpark.com/*', 'https://poticket.interpark.com/*']
            : ['https://ticket.melon.com/*', 'https://tkglobal.melon.com/*'];
        const groups = await Promise.all(patterns.map((url) => chrome.tabs.query({ url })));
        const tabs = groups.flat();
        if (tabs.length === 0) {
          const names = { melon: '멜론티켓', ticketlink: '티켓링크', nol: 'NOL 티켓' };
          sendResponse({ success: false, error: `${names[platform]} 탭을 찾지 못했어요` });
          return;
        }

        let targetTab = tabs.find((t) => t.active)
          || tabs.find((t) => t.url && t.url.includes('reservation/popup'))
          || tabs.find((t) => t.url && t.url.includes('onestop'))
          || tabs[0];
        const action = platform === 'ticketlink' ? 'tl-collect-page-data'
          : platform === 'nol' ? 'nol-collect-page-data' : 'collect-page-data';
        const result = await chrome.tabs.sendMessage(targetTab.id, { action });
        sendResponse(result);
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'flow-status-update') {
    const relay = {
      action: 'flow-status-update',
      state: msg.state,
      timestamp: msg.timestamp,
    };
    if (msg.queueData) relay.queueData = msg.queueData;
    chrome.runtime.sendMessage(relay).catch(() => {});
    sendResponse({ status: 'ok' });
    return;
  }

  if (msg.action === 'preload-ocr') {
    preloadOCR().then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (msg.action === 'exec-main-world') {
    const funcMap = {
      collectGlobals: mwCollectGlobals,
      clearMProtect: mwClearMProtect,
      aliveNotice: mwAliveNotice,
      readQueueState: mwReadQueueState,
      selectGrade: mwSelectGrade,
      smartSelectGrade: mwSmartSelectGrade,
      selectZone: mwSelectZone,
      collectAllZones: mwCollectAllZones,
      selectZoneByIndex: mwSelectZoneByIndex,
      selectSeat: mwSelectSeat,
      dismissConflictPopup: mwDismissSeatConflictPopup,
      checkSeatState: mwCheckSeatSelectionState,
      countSeats: mwCountAvailableSeats,
      clickNextStep: mwClickNextStep,
      selectPayment: mwSelectPaymentMethod,
      fillPayment: mwFillPaymentForm,
      agreeAndPay: mwAgreeAndSubmitPayment,

      tlReadScheduleState: tlmwReadScheduleState,
      tlSelectRound: tlmwSelectRound,
      tlReserveNext: tlmwReserveNext,
      tlAlertGuard: tlmwAlertGuard,
      tlSeatState: tlmwSeatState,
      tlPickSeats: tlmwPickSeats,

      nolSeatInfo: nolmwSeatInfo,
      nolSeatBlocks: nolmwSeatBlocks,
      nolPriceInfo: nolmwPriceInfo,
    };
    const func = funcMap[msg.funcName];
    if (!func) {
      sendResponse({ success: false, error: 'Unknown func: ' + msg.funcName });
      return;
    }
    (async () => {
      try {
        const tabId = sender.tab ? sender.tab.id : null;
        if (!tabId) {
          sendResponse({ success: false, error: 'No tab ID' });
          return;
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          func,
          args: msg.args || [],
        });
        const result = results && results[0] ? results[0].result : null;
        sendResponse({ success: true, result });
      } catch (err) {
        console.error('[멜론타이머] exec-main-world 오류:', err);
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'measure-clock') {
    (async () => {
      try {
        const result = await measureClockOffset(msg.site || 'ticketlink', { fresh: !!msg.fresh });
        sendResponse({ success: !!result, clock: result });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'tl-startTimer') {
    member.requireAuth().then((auth) => {
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      chrome.storage.local.get('tlSettings').then(({ tlSettings }) => {
        if (!tlSettings || tlSettings.ocrEnabled !== false) {
          preloadOCR();
        }
      });
      tlStartTimer(msg);
      sendResponse({ status: 'ok' });
    });
    return true;
  }

  if (msg.action === 'tl-stopTimer') {
    tlClearTimer();

    (async () => {
      await tlDisarm();
      await chrome.storage.local.set({ tlTimerState: { isRunning: false } });
      sendResponse({ status: 'ok' });
    })();
    return true;
  }

  if (msg.action === 'tl-openNow') {
    (async () => {
      const auth = await member.requireAuth();
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      const mode = await tlEntryMode();
      await tlArm(msg, true, mode);
      sendResponse({ status: 'ok', mode });
      if (mode === 'direct') tlExecuteDirectEntry(msg);
      else tlExecuteNormalEntry(msg);
    })();
    return true;
  }

  if (msg.action === 'tl-whoami') {
    sendResponse({ tabId: (sender && sender.tab && sender.tab.id) || null });
    return;
  }

  if (msg.action === 'tl-direct-failed') {
    (async () => {
      const switched = await tlFallbackToWatch(msg.reason);
      sendResponse({ status: 'ok', switched });
    })();
    return true;
  }

  if (msg.action === 'tl-has-reserve-window') {
    (async () => {
      try {
        const [tabs, popupSetting] = await Promise.all([
          chrome.tabs.query({
            url: ['https://www.ticketlink.co.kr/reserve/*', 'https://m.ticketlink.co.kr/reserve/*'],
          }),
          tlPopupSetting(sender && sender.tab && sender.tab.url),
        ]);
        sendResponse({
          open: tabs.length > 0, reserveTabs: tabs.length,
          navAt: tlLastReserveNavAt, now: Date.now(), popupSetting,
        });
      } catch (err) {
        sendResponse({ open: null, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'tl-get-product-info') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({ url: '*://www.ticketlink.co.kr/*' });
        if (tabs.length === 0) {
          sendResponse({ success: false, error: 'No TicketLink tab found' });
          return;
        }
        const tab = tabs.find(t => t.url && t.url.includes('/product/' + msg.productId)) || tabs[0];

        sendResponse({
          success: true,
          name: tab.title ? tab.title.split(' | ')[0].substring(0, 30) : '',
          scheduleId: '',
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'tl-flow-status-update') {
    chrome.runtime.sendMessage({
      action: 'tl-flow-status-update',
      state: msg.state,
      stateLabel: msg.stateLabel,
      isError: msg.isError,
    }).catch(() => {});
    sendResponse({ status: 'ok' });
    return;
  }

});

const CLOCK_URLS = {
  ticketlink: 'https://www.ticketlink.co.kr/robots.txt',
  melon: 'https://ticket.melon.com/robots.txt',
};
const CLOCK_CACHE_MS = 5 * 60 * 1000;
const clockCache = {};

async function measureClockOffset(site, opts) {
  opts = opts || {};
  const url = CLOCK_URLS[site];
  if (!url) return null;

  const cached = clockCache[site];
  if (!opts.fresh && cached && Date.now() - cached.at < CLOCK_CACHE_MS) return cached;

  const samples = opts.samples || 8;
  let lo = -Infinity;
  let hi = Infinity;
  let ok = 0;

  const once = async () => {
    const t0 = Date.now();
    const res = await fetch(`${url}?_=${t0}`, { method: 'HEAD', cache: 'no-store', credentials: 'omit' });
    const t1 = Date.now();
    const serverSec = Date.parse(res.headers.get('date') || '');
    return { t0, t1, serverSec };
  };

  try { await once(); } catch (e) {   }

  for (let i = 0; i < samples; i++) {
    try {
      const r = await once();
      if (!isNaN(r.serverSec) && r.t1 - r.t0 < 1500) {
        lo = Math.max(lo, r.serverSec - r.t1);
        hi = Math.min(hi, r.serverSec + 1000 - r.t0);
        ok++;
      }
    } catch (e) {   }
    await sleep(130 + (i % 3) * 37);
  }

  if (ok < 3 || !(hi > lo)) return null;
  const result = {
    offsetMs: Math.round((lo + hi) / 2),
    errorMs: Math.round((hi - lo) / 2),
    samples: ok,
    at: Date.now(),
  };
  clockCache[site] = result;
  return result;
}

let tlTimerTimeout = null;
let tlRecalTimeout = null;
let tlRecalDone = false;
let tlIsExecuting = false;
const TL_ALARM_NAME = 'ticketlinkRefresh';
const TL_WATCHDOG_ALARM = 'ticketlinkWatchdog';

const TL_ARM_MIN_MINUTES = 30;

async function tlArm(opts, force, mode) {
  opts = opts || {};
  const pid = opts.productId
    || ((String(opts.targetUrl || '').match(/product\/(\d+)/) || [])[1])
    || '';

  let minutes = TL_ARM_MIN_MINUTES;
  try {
    const { tlSettings } = await chrome.storage.local.get('tlSettings');
    const queueMin = parseInt(tlSettings && tlSettings.queueTimeoutMin) || 5;
    minutes = Math.max(TL_ARM_MIN_MINUTES, 10 + queueMin + 15);
  } catch (e) {   }

  const now = Date.now();
  await chrome.storage.local.set({
    tlArmed: {
      until: now + minutes * 60000, productId: String(pid), force: !!force, at: now,
      mode: mode === 'direct' ? 'direct' : 'watch',
    },
  });
  console.log(`[티켓링크] 자동화 장전: 상품 ${pid || '(미지정)'}, ${minutes}분, 방식=${mode || 'watch'}`);
}

async function tlDisarm() {
  await chrome.storage.local.remove('tlArmed');
}

async function tlPopupSetting(url) {
  try {
    if (!chrome.contentSettings || !chrome.contentSettings.popups) return null;
    const primaryUrl = /^https:\/\/(www|m)\.ticketlink\.co\.kr\//.test(url || '')
      ? url : 'https://www.ticketlink.co.kr/';
    const res = await chrome.contentSettings.popups.get({ primaryUrl });
    return (res && res.setting) || null;
  } catch (e) {
    return null;
  }
}

let tlLastReserveNavAt = 0;
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (!info.url && info.status !== 'loading') return;
  const url = info.url || (tab && (tab.pendingUrl || tab.url)) || '';
  if (/^https:\/\/(www|m)\.ticketlink\.co\.kr\/reserve\//.test(url)) {
    tlLastReserveNavAt = Date.now();
  }
});

function tlClearTimer() {
  if (tlTimerTimeout) {
    clearTimeout(tlTimerTimeout);
    tlTimerTimeout = null;
  }
  if (tlRecalTimeout) {
    clearTimeout(tlRecalTimeout);
    tlRecalTimeout = null;
  }

  chrome.alarms.clear(TL_ALARM_NAME);
  chrome.alarms.clear(TL_WATCHDOG_ALARM);
  stopKeepAlive('ticketlink');
}

function tlArmPrecise(state, remaining) {
  if (tlTimerTimeout) clearTimeout(tlTimerTimeout);
  startKeepAlive('ticketlink');
  tlTimerTimeout = setTimeout(() => tlFire(state), Math.max(0, remaining));

  if (!tlRecalDone && !tlRecalTimeout && remaining > 25000) {
    tlRecalTimeout = setTimeout(() => {
      tlRecalTimeout = null;
      tlRecalibrate().catch((e) => console.warn('[티켓링크] 시계 재점검 실패:', e && e.message));
    }, remaining - 20000);
  }
}

async function tlRecalibrate() {
  const { tlTimerState: st } = await chrome.storage.local.get('tlTimerState');
  if (!st || !st.isRunning || !st.targetTimestamp) return;

  const clock = await measureClockOffset('ticketlink', { fresh: true });
  tlRecalDone = true;
  if (!clock) {
    tlSendLog('🕒 시계를 다시 재지 못했어요. 처음 잰 값으로 진행해요', '');
    return;
  }

  const openTs = st.targetTimestamp - clock.offsetMs + (parseInt(st.fireDelayMs) || 0);
  const diff = openTs - st.openTimestamp;
  if (Math.abs(diff) < 30) return;

  const { tlTimerState: now } = await chrome.storage.local.get('tlTimerState');
  if (!now || !now.isRunning) return;

  const next = { ...now, openTimestamp: openTs, clockOffsetMs: clock.offsetMs };
  await chrome.storage.local.set({ tlTimerState: next });
  chrome.alarms.create(TL_ALARM_NAME, { when: openTs });
  tlArmPrecise(next, openTs - Date.now());
  console.log(`[티켓링크] 시계 재점검: 서버−PC=${clock.offsetMs}ms → 발동 시각 ${diff > 0 ? '+' : ''}${diff}ms 조정`);
  tlSendLog(`🕒 시계를 다시 쟀어요. 시작 시각을 ${diff > 0 ? '+' : ''}${diff}ms 맞췄어요`, '');
}

function tlStartTimer(state) {
  tlClearTimer();
  tlIsExecuting = false;
  tlRecalDone = false;

  const openTs = state.openTimestamp || state.targetTimestamp;
  const delay = openTs - Date.now();

  if (delay < -STALE_TIMER_MS) {
    console.warn(`[티켓링크] 오픈 시각이 ${Math.round(-delay / 1000)}초 지난 타이머 → 만료 처리`);
    tlSendLog('⏰ 오픈 시각이 지난 타이머라 실행하지 않았어요', 'error');
    chrome.storage.local.set({ tlTimerState: { isRunning: false, expired: true } });
    return;
  }

  console.log(`[티켓링크] 타이머 설정: ${delay}ms 후 실행`);
  chrome.storage.local.set({ tlTimerState: { ...state, isRunning: true, openTimestamp: openTs } });

  if (delay <= 0) {
    tlFire(state);
    return;
  }

  chrome.alarms.create(TL_ALARM_NAME, { when: openTs });
  chrome.alarms.create(TL_WATCHDOG_ALARM, { delayInMinutes: 1, periodInMinutes: 1 });

  if (delay <= 5 * 60 * 1000) {
    tlArmPrecise(state, delay);
  }
}

async function tlFire(state) {

  if (tlIsExecuting) {
    console.log('[티켓링크] 이미 실행 중 → 스킵');
    return;
  }
  tlIsExecuting = true;
  tlClearTimer();

  try {

    await chrome.storage.local.set({ tlTimerState: { isRunning: false, completed: true } });

    console.log('[티켓링크] 타이머 발동!');
    chrome.runtime.sendMessage({ action: 'tl-timerFired' }).catch(() => {});

    await tlBeginEntry(state, false);
  } catch (err) {
    console.error('[티켓링크] 실행 오류:', err);
    tlSendLog(`❌ 문제가 생겼어요: ${err.message}`, 'error');
  } finally {
    tlIsExecuting = false;
  }
}

const TL_RESERVE_FEATURES =
  'width=990, height=932, toolbar=no, location=no, directories=no, status=no, menubar=no, resizable=no, copyhistory=no';

function tlmwOpenReserveWindow(productId, features) {
  try {
    var w = window.open('/reserve/product/' + productId, '예매하기', features);
    return { opened: !!w };
  } catch (e) {
    return { opened: false, error: e.message };
  }
}

async function tlEntryMode() {
  try {
    const { tlSettings } = await chrome.storage.local.get('tlSettings');
    return (tlSettings && tlSettings.entryMode === 'watch') ? 'watch' : 'direct';
  } catch (e) {
    return 'direct';
  }
}

function tlProductIdOf(opts) {
  return String((opts && opts.productId)
    || ((String((opts && opts.targetUrl) || '').match(/product\/(\d+)/) || [])[1])
    || '');
}

async function tlFindProductTab(pid) {
  const [pc, mo] = await Promise.all([
    chrome.tabs.query({ url: 'https://www.ticketlink.co.kr/*' }),
    chrome.tabs.query({ url: 'https://m.ticketlink.co.kr/*' }),
  ]);
  const re = new RegExp(`/product/${pid}(?:\\D|$)`);
  return [...pc, ...mo].find((t) => t.url && re.test(t.url) && !/\/reserve\//.test(t.url)) || null;
}

async function tlBeginEntry(opts, force) {
  const mode = await tlEntryMode();
  await tlArm(opts, force, mode);
  if (mode === 'direct') await tlExecuteDirectEntry(opts);
  else await tlExecuteNormalEntry(opts);
}

async function tlExecuteDirectEntry(opts) {
  const pid = tlProductIdOf(opts);
  if (!pid) {
    tlSendLog('상품 번호를 알 수 없어서 버튼 감시 방식으로 진행해요', 'error');
    return tlFallbackToWatch('no-product-id');
  }

  await chrome.storage.local.set({ tlHandoff: { by: 'direct', productId: pid, at: Date.now() } });

  let opened = false;
  let how = '';
  let reserveTabId = null;

  try {

    const productTab = await tlFindProductTab(pid);
    if (productTab) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: productTab.id },
          world: 'MAIN',
          func: tlmwOpenReserveWindow,
          args: [pid, TL_RESERVE_FEATURES],
        });
        opened = !!(results && results[0] && results[0].result && results[0].result.opened);
        if (opened) {
          how = 'page';

          for (let i = 0; i < 10 && reserveTabId === null; i++) {
            const all = await chrome.tabs.query({});
            const mine = all.filter((t) => t.openerTabId === productTab.id
              && /ticketlink\.co\.kr\/reserve\/product\//.test(t.pendingUrl || t.url || ''));
            if (mine.length) reserveTabId = Math.max(...mine.map((t) => t.id));
            else await sleep(50);
          }
        }
      } catch (e) {
        console.warn('[티켓링크] 페이지 안에서 열기 실패:', e.message);
      }
    }

    if (!opened) {
      const win = await chrome.windows.create({
        url: `https://www.ticketlink.co.kr/reserve/product/${pid}`,
        type: 'popup', width: 990, height: 932, focused: true,
      });
      opened = true;
      how = productTab ? 'window-blocked' : 'window-notab';
      reserveTabId = (win.tabs && win.tabs[0] && win.tabs[0].id) || null;
    }
  } catch (err) {
    console.error('[티켓링크] 예매창 바로 열기 실패:', err);
    tlSendLog(`예매창을 열지 못했어요 (${err.message}). 버튼 감시 방식으로 바꿔요`, 'error');
    return tlFallbackToWatch('open-error');
  }

  try {
    const { tlArmed } = await chrome.storage.local.get('tlArmed');
    if (tlArmed) await chrome.storage.local.set({ tlArmed: { ...tlArmed, reserveTabId, openedBy: how } });
  } catch (e) {   }

  if (how === 'page') {
    tlSendLog('🎯 예매창을 열었어요 (자동 호출)', 'success');
  } else if (how === 'window-blocked') {
    tlSendLog('🎯 예매창을 확장이 직접 열었어요 (티켓링크 팝업이 막혀 있어서 페이지 안에서 열지 못했어요. '
      + '‘준비 점검 → 팝업 허용하기’를 해 두면 사이트 버튼과 같은 방식으로 열려요)', '');
  } else {
    tlSendLog('🎯 예매창을 확장이 직접 열었어요 (상품 페이지 탭이 없어요. 미리 열어 두면 사이트 버튼과 같은 방식으로 열려요)', '');
  }
}

async function tlFallbackToWatch(reason) {
  let armed = null;
  try { ({ tlArmed: armed } = await chrome.storage.local.get('tlArmed')); } catch (e) {   }
  if (!armed || !armed.until || armed.until < Date.now()) return false;
  if (armed.mode === 'watch') return false;

  await chrome.storage.local.set({ tlArmed: { ...armed, mode: 'watch', fellBack: reason || 'unknown' } });
  console.log('[티켓링크] 바로 열기 실패(' + reason + ') → 버튼 감시 방식으로 전환');
  tlSendLog('↩️ 예매창을 바로 열 수 없어서, 상품 페이지의 예매 버튼을 기다리는 방식으로 바꿔요', '');

  let targetUrl = '';
  try {
    const { tlSettings } = await chrome.storage.local.get('tlSettings');
    targetUrl = (tlSettings && tlSettings.targetUrl) || '';
  } catch (e) {   }
  if (!targetUrl && armed.productId) targetUrl = `https://www.ticketlink.co.kr/product/${armed.productId}`;
  await tlExecuteNormalEntry({ targetUrl, productId: armed.productId });
  return true;
}

async function tlExecuteNormalEntry(opts) {
  const targetUrl = opts.targetUrl;
  if (!targetUrl) {
    console.error('[티켓링크] 상품 URL 없음');
    return;
  }

  tlSendLog('🔄 상품 페이지를 새로고침하고, 예매 버튼이 열릴 때까지 기다려요', 'success');

  try {
    const [pc, mo] = await Promise.all([
      chrome.tabs.query({ url: 'https://www.ticketlink.co.kr/*' }),
      chrome.tabs.query({ url: 'https://m.ticketlink.co.kr/*' }),
    ]);
    const tabs = [...pc, ...mo];

    const pid = (targetUrl.match(/product\/(\d+)/) || [])[1];
    let targetTab = pid ? tabs.find((t) => t.url && t.url.includes(`/product/${pid}`)) : null;
    if (!targetTab && tabs.length > 0) targetTab = tabs[0];

    if (targetTab) {
      await chrome.tabs.update(targetTab.id, { active: true });
      await chrome.tabs.reload(targetTab.id, { bypassCache: true });
      console.log(`[티켓링크] 기존 탭 새로고침 (ID: ${targetTab.id})`);
      tlSendLog(`탭을 새로고침했어요 (ID: ${targetTab.id})`, '');
    } else {
      targetTab = await chrome.tabs.create({ url: targetUrl, active: true });
      console.log(`[티켓링크] 새 탭 열기 (ID: ${targetTab.id})`);
      tlSendLog(`새 탭을 열었어요 (ID: ${targetTab.id})`, '');
    }

    await waitForTabLoad(targetTab.id, 15000);
    await sleep(parseInt(opts.injectDelay) || 300);
    chrome.tabs.sendMessage(targetTab.id, { action: 'tl-enter-now' }).catch(() => {});
  } catch (err) {
    console.error('[티켓링크] 일반 진입 실패:', err);
    tlSendLog(`들어가지 못했어요: ${err.message}`, 'error');
  }
}

function tlSendLog(text, type) {
  chrome.runtime.sendMessage({
    action: 'log', platform: 'ticketlink', text, type: type || '',
  }).catch(() => {});
}

chrome.runtime.onStartup.addListener(async () => {

  const { timerState } = await chrome.storage.local.get('timerState');
  if (timerState && timerState.isRunning) {
    console.log('[멜론타이머] 서비스워커 재시작 → 타이머 복구');
    await startTimer(timerState);
  }

  const { tlTimerState } = await chrome.storage.local.get('tlTimerState');
  if (tlTimerState && tlTimerState.isRunning) {
    console.log('[티켓링크] 서비스워커 재시작 → 타이머 복구');
    tlStartTimer(tlTimerState);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  console.log('[티켓매크로] 확장 프로그램 설치/업데이트됨');
  const { timerState } = await chrome.storage.local.get('timerState');
  if (timerState && timerState.isRunning) {
    await startTimer(timerState);
  }
  const { tlTimerState } = await chrome.storage.local.get('tlTimerState');
  if (tlTimerState && tlTimerState.isRunning) {
    tlStartTimer(tlTimerState);
  }
});

let popupWindowId = null;
let popupOpening = null;

async function rememberedPopupWindow() {

  if (popupWindowId === null) {
    try {
      const saved = await chrome.storage.session.get('popupWindowId');
      if (typeof saved.popupWindowId === 'number') popupWindowId = saved.popupWindowId;
    } catch (e) {   }
  }
  if (popupWindowId === null) return null;
  try {
    const win = await chrome.windows.get(popupWindowId);
    if (win) return win;
  } catch (e) {   }
  popupWindowId = null;
  return null;
}

const POPUP_MIN_W = 440;
const POPUP_MIN_H = 600;

function popupBounds(b) {
  const num = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : null);
  if (!b) return null;
  const width = num(b.width);
  const height = num(b.height);
  if (width === null || height === null || width < 300 || width > 2000 || height < 300 || height > 2400) return null;
  const out = { width: Math.max(width, POPUP_MIN_W), height: Math.max(height, POPUP_MIN_H) };

  const left = num(b.left);
  const top = num(b.top);
  if (left !== null && top !== null && left > -10000 && top > -10000 && left < 30000 && top < 30000) {
    out.left = left;
    out.top = top;
  }
  return out;
}

async function createPopupWindow(bounds) {
  const url = chrome.runtime.getURL('src/popup.html');
  const size = popupBounds(bounds);
  let win;
  if (size) {
    try {
      win = await chrome.windows.create(Object.assign({ url, type: 'popup' }, size));
    } catch (e) {

      win = await chrome.windows.create({ url, type: 'popup', width: size.width, height: size.height });
    }
  } else {

    let height = 760;
    try {
      const cur = await chrome.windows.getLastFocused();
      if (cur && cur.height) height = Math.max(600, Math.min(860, cur.height));
    } catch (e) {   }
    win = await chrome.windows.create({ url, type: 'popup', width: 440, height });
  }
  popupWindowId = win.id;
  try { await chrome.storage.session.set({ popupWindowId: win.id }); } catch (e) {   }
  return win;
}

function showPopupWindow(bounds) {
  if (popupOpening) return popupOpening;
  popupOpening = (async () => {
    const win = await rememberedPopupWindow();
    if (win) {
      try {
        await chrome.windows.update(popupWindowId, { focused: true, ...(win.state === 'minimized' ? { state: 'normal' } : {}) });
        return win;
      } catch (e) {
        popupWindowId = null;
      }
    }
    return createPopupWindow(bounds);
  })();
  const done = () => { popupOpening = null; };
  popupOpening.then(done, done);
  return popupOpening;
}

chrome.action.onClicked.addListener(() => {
  showPopupWindow().catch((e) => console.error('[티켓매크로] 확장 창을 열지 못함:', e));
});

if (chrome.windows && chrome.windows.onBoundsChanged) {
  chrome.windows.onBoundsChanged.addListener(async (win) => {
    if (!win || win.state !== 'normal') return;
    if (win.width >= POPUP_MIN_W && win.height >= POPUP_MIN_H) return;
    if (popupWindowId === null) await rememberedPopupWindow();
    if (win.id !== popupWindowId) return;
    chrome.windows.update(win.id, {
      width: Math.max(win.width, POPUP_MIN_W),
      height: Math.max(win.height, POPUP_MIN_H),
    }).catch(() => {});
  });
}

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === popupWindowId) {
    popupWindowId = null;
    try { chrome.storage.session.remove('popupWindowId'); } catch (e) {   }
  }
});

const REOPEN_KEY = 'reopenWindow';
const REOPEN_FRESH_MS = 60 * 1000;
const UPDATE_NOTICE_KEY = 'updateNotice';

async function reloadKeepingWindow(sender, msg) {
  const windowId = (sender && sender.tab && typeof sender.tab.windowId === 'number') ? sender.tab.windowId : popupWindowId;
  let bounds = null;
  let closeFirst = false;
  if (typeof windowId === 'number') {
    try {
      const win = await chrome.windows.get(windowId, { populate: true });
      if (win && win.state === 'normal') bounds = { left: win.left, top: win.top, width: win.width, height: win.height };

      if (win && win.type === 'popup' && (win.tabs || []).length <= 1) {
        const all = await chrome.windows.getAll();
        closeFirst = all.some((w) => w.id !== windowId);
      }
    } catch (e) {   }
  }
  try {
    await chrome.storage.local.set({
      [REOPEN_KEY]: {
        at: Date.now(),
        windowId: typeof windowId === 'number' ? windowId : null,
        bounds,
        updated: !!(msg && msg.updated),
        commit: String((msg && msg.commit) || '').slice(0, 40),
      },
    });
  } catch (e) {   }
  if (closeFirst) {
    try { await chrome.windows.remove(windowId); } catch (e) {   }
  }
  chrome.runtime.reload();
}

async function removeLeftoverWindow(oldId) {
  if (typeof oldId !== 'number' || oldId === popupWindowId) return;
  try {
    const win = await chrome.windows.get(oldId, { populate: true });
    const tabs = (win && win.tabs) || [];
    if (!win || win.type !== 'popup' || tabs.length !== 1) return;

    if (/^https?:/i.test(String(tabs[0].url || tabs[0].pendingUrl || ''))) return;
    await chrome.windows.remove(oldId);
  } catch (e) {   }
}

let reopenDone = null;

function reopenWindowAfterReload() {
  if (reopenDone) return reopenDone;
  reopenDone = (async () => {
    let flag = null;
    try {
      flag = (await chrome.storage.local.get(REOPEN_KEY))[REOPEN_KEY] || null;

      if (flag) await chrome.storage.local.remove(REOPEN_KEY);
    } catch (e) {
      return false;
    }
    if (!flag) return false;
    const age = Date.now() - Number(flag.at);
    if (!(age >= 0 && age <= REOPEN_FRESH_MS)) return false;
    if (flag.updated) {
      try {
        await chrome.storage.local.set({ [UPDATE_NOTICE_KEY]: { at: Date.now(), commit: String(flag.commit || '') } });
      } catch (e) {   }
    }
    try {
      await showPopupWindow(flag.bounds);
    } catch (e) {
      console.error('[티켓매크로] 확장 창을 다시 열지 못함:', e);
      return false;
    }
    await removeLeftoverWindow(flag.windowId);
    return true;
  })();
  return reopenDone;
}

async function replaceOrphanedPopupWindow() {
  let orphans = [];
  try {
    const base = chrome.runtime.getURL('');
    const mine = (u) => /^chrome-extension:\/\//.test(base) && u.indexOf(base) === 0;
    const newTab = (u) => /^(chrome|edge):\/\/(newtab|new-tab-page)/i.test(u);
    const all = await chrome.windows.getAll({ populate: true });
    orphans = all.filter((w) => {
      const tabs = w.tabs || [];
      if (w.type !== 'popup' || tabs.length !== 1 || w.id === popupWindowId) return false;
      const urls = [String(tabs[0].url || ''), String(tabs[0].pendingUrl || '')];
      return urls.some((u) => newTab(u) || mine(u));
    });
  } catch (e) {
    return false;
  }
  if (orphans.length !== 1) return false;
  const old = orphans[0];
  const bounds = old.state === 'normal' ? { left: old.left, top: old.top, width: old.width, height: old.height } : null;
  try {
    await showPopupWindow(bounds);
  } catch (e) {
    return false;
  }
  await removeLeftoverWindow(old.id);
  return true;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.action !== 'reload-extension') return;
  sendResponse({ status: 'reloading' });
  reloadKeepingWindow(sender, msg);
});

const UPDATE_HOST = 'com.melon.ticket.updater';
const UPDATE_ALARM = 'autoUpdateCheck';
const UPDATE_STATE_KEY = 'updateState';
const UPDATE_REMOTE_MANIFEST = 'https://raw.githubusercontent.com/dlw1rma/melon-ticket-timer/main/manifest.json';
const TICKET_TAB_URLS = chrome.runtime.getManifest().content_scripts.flatMap((c) => c.matches);
let updateApplying = false;

function isNewerVersion(remote, local) {
  const a = String(remote || '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(local || '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function isRunActive() {
  try {
    const st = await chrome.storage.local.get(['timerState', 'tlTimerState', 'tlArmed', 'nolTimerState', 'nolArmed']);
    const now = Date.now();
    return !!((st.timerState && st.timerState.isRunning)
      || (st.tlTimerState && st.tlTimerState.isRunning) || (st.tlArmed && st.tlArmed.until > now)
      || (st.nolTimerState && st.nolTimerState.isRunning) || (st.nolArmed && st.nolArmed.until > now));
  } catch (e) {
    return false;
  }
}

async function updateBlockers() {
  const why = [];
  if (await isRunActive()) why.push('run');
  try {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP', 'SIDE_PANEL'] });
    if (ctx.length) why.push('window');
  } catch (e) {   }
  try {
    const tabs = await chrome.tabs.query({ url: TICKET_TAB_URLS });
    if (tabs.length) why.push('tabs');
  } catch (e) {   }
  return why;
}

async function setUpdateState(patch) {
  let cur = {};
  try { cur = (await chrome.storage.local.get(UPDATE_STATE_KEY))[UPDATE_STATE_KEY] || {}; } catch (e) {   }
  const next = { ...cur, ...patch };
  try { await chrome.storage.local.set({ [UPDATE_STATE_KEY]: next }); } catch (e) {   }
  return next;
}

function sendUpdateHost(message) {
  return new Promise((resolve, reject) => {
    if (typeof chrome.runtime.sendNativeMessage !== 'function') {
      reject(new Error('nativeMessaging 권한이 없어요'));
      return;
    }
    chrome.runtime.sendNativeMessage(UPDATE_HOST, message, (resp) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(resp);
    });
  });
}

async function checkForUpdate() {
  const local = chrome.runtime.getManifest().version;
  const r = await member.checkLatest(UPDATE_REMOTE_MANIFEST);
  if (!r.ok) {
    const state = await setUpdateState({ checkedAt: Date.now(), checkError: r.error });
    return { ok: false, local, error: r.error, state };
  }
  const latest = r.latest || '';
  const state = await setUpdateState({ latest, source: r.source, checkedAt: Date.now(), checkError: '' });
  return { ok: true, local, latest, source: r.source, hasUpdate: isNewerVersion(latest, local), state };
}

function hideSecret(text, secret) {
  const s = String(text || '');
  return secret ? s.split(secret).join('…') : s;
}

async function applyUpdate(sender, auto) {
  if (updateApplying) return { ok: false, error: '이미 업데이트하는 중이에요' };
  updateApplying = true;
  let cred = null;
  try {
    let st = {};
    try { st = (await chrome.storage.local.get(UPDATE_STATE_KEY))[UPDATE_STATE_KEY] || {}; } catch (e) {   }
    const request = { action: 'update', auto: !!auto };
    if (st.source === 'server') {
      cred = await member.updateCredentials();
      if (!cred) return { ok: false, loggedOut: true, error: Member.NEED_LOGIN };
      request.server = cred.server;
      request.token = cred.token;
    }
    await setUpdateState({ applying: true, applyError: '', helperMissing: false });
    const resp = await sendUpdateHost(request);
    if (resp && resp.error) resp.error = hideSecret(resp.error, cred && cred.token);
    if (resp && resp.skipped) {
      await setUpdateState({ applying: false, autoSkipped: resp.skipped });
      console.log('[티켓매크로] 자동 업데이트 건너뜀: ' + resp.error);
      return { ok: false, skipped: resp.skipped };
    }
    if (!resp || !resp.success) throw new Error((resp && resp.error) || '업데이트 도우미가 실패했어요');
    await setUpdateState({ applying: false });
    console.log('[티켓매크로] 업데이트 완료 (' + (resp.commit || '') + ') → 다시 불러옴');
    if (sender && sender.tab) reloadKeepingWindow(sender, { updated: true, commit: resp.commit || '' });
    else if (await rememberedPopupWindow()) reloadKeepingWindow(null, { updated: true, commit: resp.commit || '' });
    else chrome.runtime.reload();
    return { ok: true };
  } catch (e) {
    const message = hideSecret(e.message, cred && cred.token);
    const helperMissing = /not found|forbidden|not exist/i.test(message);
    await setUpdateState({ applying: false, applyError: message, helperMissing });
    console.warn('[티켓매크로] 업데이트 실패:', message);
    return { ok: false, error: message, helperMissing };
  } finally {
    updateApplying = false;
  }
}

async function autoUpdateTick() {
  try { await member.quietCheck(); } catch (e) {   }
  const r = await checkForUpdate();
  if (!r.ok || !r.hasUpdate) return;
  let why = await updateBlockers();
  if (why.includes('window') && !(await member.status(false)).loggedIn) why = why.filter((w) => w !== 'window');
  if (why.length) {
    console.log('[티켓매크로] 새 버전 v' + r.latest + ' 있음 — 지금은 미룸 (' + why.join(', ') + ')');
    return;
  }
  await applyUpdate(null, true);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === UPDATE_ALARM) autoUpdateTick();
});

chrome.alarms.get(UPDATE_ALARM).then((a) => {
  if (!a) chrome.alarms.create(UPDATE_ALARM, { delayInMinutes: 1, periodInMinutes: 30 });
}).catch(() => {});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.action === 'update-check') {
    checkForUpdate().then(sendResponse);
    return true;
  }
  if (msg.action === 'update-apply') {
    applyUpdate(sender, false).then(sendResponse);
    return true;
  }
});

function fromExtensionPage(sender) {
  const base = chrome.runtime.getURL('');
  return !!(sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.indexOf(base) === 0);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.action !== 'string' || !/^(auth|board)-/.test(msg.action)) return;
  if (!fromExtensionPage(sender)) return;
  const job = member.handle(msg);
  if (!job) return;
  job.then(sendResponse, () => sendResponse({ success: false, message: '잠시 뒤에 다시 해 주세요' }));
  return true;
});

const AUTH_WATCH_ALARM = 'authWatch';
const AUTH_POKE_MS = 30 * 1000;
const STOP_FLOW_BY_SCRIPT = {
  'src/content.js': ['stopFlow', 'stopSnipe'],
  'src/ticketlink-content.js': ['tl-stop-flow'],
  'src/nol-content.js': ['nol-stop-flow'],
};
const TICKET_URL_RES = TICKET_TAB_URLS.map((p) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'));
let authPokeAt = 0;

function authUsable(a) {
  return !!(a && typeof a === 'object' && typeof a.token === 'string' && a.token && !a.mustChange);
}

async function stopAllRuns() {
  try { clearAllTimers(); } catch (e) {   }
  try { tlClearTimer(); } catch (e) {   }
  try { nolClearTimer(); } catch (e) {   }
  try {
    await tlDisarm();
    await nolDisarm();
    await chrome.storage.local.set({
      timerState: { isRunning: false },
      tlTimerState: { isRunning: false },
      nolTimerState: { isRunning: false },
    });
  } catch (e) {   }
  for (const cs of chrome.runtime.getManifest().content_scripts) {
    const actions = cs.js.map((f) => STOP_FLOW_BY_SCRIPT[f]).find(Boolean);
    if (!actions) continue;
    let tabs = [];
    try { tabs = await chrome.tabs.query({ url: cs.matches }); } catch (e) {   }
    for (const tab of tabs) {
      for (const action of actions) chrome.tabs.sendMessage(tab.id, { action }).catch(() => {});
    }
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.auth) return;
  if (authUsable(changes.auth.newValue)) return;
  stopAllRuns();
});

async function authWatchTick() {
  let busy = await isRunActive();
  if (!busy) {
    try { busy = (await chrome.tabs.query({ url: TICKET_TAB_URLS })).length > 0; } catch (e) {   }
  }
  if (!busy) return;
  authPokeAt = Date.now();
  try { await member.quietCheck(true); } catch (e) {   }
}

function authPoke() {
  const t = Date.now();
  if (t - authPokeAt >= 0 && t - authPokeAt < AUTH_POKE_MS) return;
  authPokeAt = t;
  member.quietCheck(true).catch(() => {});
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTH_WATCH_ALARM) authWatchTick();
});

chrome.alarms.get(AUTH_WATCH_ALARM).then((a) => {
  if (!a) chrome.alarms.create(AUTH_WATCH_ALARM, { delayInMinutes: 1, periodInMinutes: 1 });
}).catch(() => {});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== 'loading') return;
  const url = info.url || (tab && (tab.pendingUrl || tab.url)) || '';
  if (TICKET_URL_RES.some((re) => re.test(url))) authPoke();
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const reopened = await reopenWindowAfterReload();
  if (!reopened && details && details.reason === 'update') await replaceOrphanedPopupWindow();
});
reopenWindowAfterReload();

const NOL_ALARM = 'nolOpen';
const NOL_WATCHDOG = 'nolWatchdog';
const NOL_SERVER_TIME_URL = 'https://tickets-edge.interpark.com/v1/getServerTime';
const NOL_ARM_MINUTES = 45;

let nolTimeout = null;
let nolRecalTimeout = null;
let nolRecalDone = false;
let nolExecuting = false;
let nolExecToken = 0;

function nolSendLog(text, type) {
  chrome.runtime.sendMessage({ action: 'log', platform: 'nol', text, type: type || '' }).catch(() => {});
}

function nolMode(mode) {
  return mode === 'gate' ? 'gate' : 'call';
}

async function nolMeasureClock(opts) {
  opts = opts || {};
  const cached = clockCache.nol;
  if (!opts.fresh && cached && Date.now() - cached.at < CLOCK_CACHE_MS) return cached;

  let best = null;
  let ok = 0;
  for (let i = 0; i < 6; i++) {
    try {
      const t0 = Date.now();
      const res = await fetch(`${NOL_SERVER_TIME_URL}?nc=${t0}`, { cache: 'no-store', credentials: 'omit' });
      const body = await res.text();
      const t1 = Date.now();
      const server = Number(body);
      if (res.ok && Number.isFinite(server) && server > 1e12) {
        ok++;
        const rtt = t1 - t0;
        if (i > 0 && (!best || rtt < best.rtt)) {
          best = { rtt, offsetMs: Math.round(server - (t0 + t1) / 2) };
        }
      }
    } catch (e) {   }
    await sleep(60);
  }
  if (!best || ok < 3) return null;
  const result = { offsetMs: best.offsetMs, errorMs: Math.max(5, Math.round(best.rtt / 2)), samples: ok, at: Date.now() };
  clockCache.nol = result;
  return result;
}

function nolPlan(state, clockOffsetMs) {
  const mode = nolMode(state.mode);
  const openAt = state.targetTimestamp - (clockOffsetMs || 0);
  const leadMs = Math.max(0, parseInt(state.leadSec) || 0) * 1000;
  const delayMs = parseInt(state.fireDelayMs) || 0;
  if (mode === 'gate') return { mode, openAt, goAt: openAt - leadMs, callAt: null };
  return { mode, openAt, goAt: leadMs > 0 ? openAt - leadMs : null, callAt: openAt + delayMs };
}

function nolFirstPhase(state) {
  const plan = nolPlan(state, state.clockOffsetMs || 0);
  if (plan.goAt === null) return 'call';
  if (plan.mode === 'call' && Date.now() >= plan.openAt) return 'call';
  return 'go';
}

function nolFireTime(state, clockOffsetMs) {
  const plan = nolPlan(state, clockOffsetMs);
  const phase = state.phase || nolFirstPhase(state);
  return phase === 'call' && plan.callAt !== null ? plan.callAt : plan.goAt;
}

async function nolArm(state) {
  const now = Date.now();
  const hasTime = !!(state && state.targetTimestamp);
  const plan = hasTime ? nolPlan(state, state.clockOffsetMs || 0) : null;
  await chrome.storage.local.remove('nolRun');
  await chrome.storage.local.set({
    nolArmed: {
      until: now + NOL_ARM_MINUTES * 60000,
      at: now,
      goodsCode: String((state && state.goodsCode) || ''),
      mode: nolMode(state && state.mode),

      openAt: plan ? plan.openAt : 0,
      tabId: null,
    },
  });
}

async function nolPatchArmed(patch) {
  const { nolArmed } = await chrome.storage.local.get('nolArmed');
  if (!nolArmed) return null;
  const next = { ...nolArmed, ...patch };
  await chrome.storage.local.set({ nolArmed: next });
  return next;
}

async function nolDisarm() {
  await chrome.storage.local.remove(['nolArmed', 'nolRun']);
}

function nolClearTimer() {
  if (nolTimeout) { clearTimeout(nolTimeout); nolTimeout = null; }
  if (nolRecalTimeout) { clearTimeout(nolRecalTimeout); nolRecalTimeout = null; }
  chrome.alarms.clear(NOL_ALARM);
  chrome.alarms.clear(NOL_WATCHDOG);
  stopKeepAlive('nol');
}

function nolArmPrecise(state, remaining) {
  if (nolTimeout) clearTimeout(nolTimeout);
  startKeepAlive('nol');
  nolTimeout = setTimeout(() => nolFire(state), Math.max(0, remaining));

  if (!nolRecalDone && !nolRecalTimeout && remaining > 25000) {
    nolRecalTimeout = setTimeout(() => {
      nolRecalTimeout = null;
      nolRecalibrate().catch((e) => console.warn('[NOL티켓] 시계 재점검 실패:', e && e.message));
    }, remaining - 20000);
  }
}

function nolSchedule(state) {
  const delay = state.openTimestamp - Date.now();
  chrome.alarms.create(NOL_ALARM, { when: state.openTimestamp });
  chrome.alarms.create(NOL_WATCHDOG, { delayInMinutes: 1, periodInMinutes: 1 });
  if (delay <= 5 * 60 * 1000) nolArmPrecise(state, delay);
}

async function nolRecalibrate() {
  const { nolTimerState: st } = await chrome.storage.local.get('nolTimerState');
  if (!st || !st.isRunning || !st.targetTimestamp) return;
  const clock = await nolMeasureClock({ fresh: true });
  nolRecalDone = true;
  if (!clock) {
    nolSendLog('🕒 시계를 다시 재지 못했어요. 처음 잰 값으로 진행해요', '');
    return;
  }
  const { nolTimerState: now } = await chrome.storage.local.get('nolTimerState');
  if (!now || !now.isRunning || now.phase !== st.phase) return;
  const openTs = nolFireTime(now, clock.offsetMs);
  const diff = openTs - now.openTimestamp;
  if (Math.abs(diff) < 30) return;

  const next = { ...now, openTimestamp: openTs, clockOffsetMs: clock.offsetMs, openAt: nolPlan(now, clock.offsetMs).openAt };
  await chrome.storage.local.set({ nolTimerState: next });

  await nolPatchArmed({ openAt: nolPlan(next, clock.offsetMs).openAt });
  chrome.alarms.create(NOL_ALARM, { when: openTs });
  nolArmPrecise(next, openTs - Date.now());
  nolSendLog(`🕒 시계를 다시 쟀어요. 시작 시각을 ${diff > 0 ? '+' : ''}${diff}ms 맞췄어요`, '');
}

function nolStartTimer(state) {
  nolClearTimer();
  nolExecuting = false;
  nolRecalDone = false;

  const mode = nolMode(state.mode);
  const phase = state.phase || nolFirstPhase({ ...state, mode });
  const offset = state.clockOffsetMs || 0;
  const plan = state.targetTimestamp ? nolPlan({ ...state, mode }, offset) : null;

  let openTs = state.openTimestamp;
  if (!openTs && plan) openTs = phase === 'call' ? plan.callAt : plan.goAt;
  if (!openTs) openTs = state.targetTimestamp;

  const lastTs = plan ? plan.openAt + (mode === 'call' ? Math.max(0, parseInt(state.fireDelayMs) || 0) : 0) : openTs;
  if (Date.now() - lastTs > STALE_TIMER_MS) {
    nolSendLog('⏰ 시각이 지난 타이머라 실행하지 않았어요', 'error');
    chrome.storage.local.set({ nolTimerState: { isRunning: false, expired: true } });
    return;
  }

  const next = { ...state, mode, phase, isRunning: true, openTimestamp: openTs };
  chrome.storage.local.set({ nolTimerState: next });
  if (openTs - Date.now() <= 0) { nolFire(next); return; }
  nolSchedule(next);
}

async function nolFire(state) {
  if (nolExecuting) return;
  nolExecuting = true;
  const token = ++nolExecToken;
  nolClearTimer();
  try {
    const mode = nolMode(state.mode);
    const phase = state.phase || nolFirstPhase({ ...state, mode });
    const callTs = mode === 'call' && state.targetTimestamp
      ? nolPlan({ ...state, mode }, state.clockOffsetMs || 0).callAt : null;

    if (mode === 'call' && phase === 'go' && callTs !== null && callTs - Date.now() > 1500) {

      const next = { ...state, mode, phase: 'call', isRunning: true, openTimestamp: callTs };
      await chrome.storage.local.set({ nolTimerState: next });
      chrome.runtime.sendMessage({ action: 'nol-timerFired', mode, phase: 'go' }).catch(() => {});
      await nolArm({ ...state, mode });
      nolRecalDone = false;
      nolSchedule(next);
      nolExecuting = false;
      await nolGo(state, {});
      return;
    }

    await chrome.storage.local.set({ nolTimerState: { isRunning: false, completed: true } });
    chrome.runtime.sendMessage({ action: 'nol-timerFired', mode, phase: mode === 'call' ? 'call' : 'go' }).catch(() => {});
    if (mode === 'call') {
      const { nolArmed } = await chrome.storage.local.get('nolArmed');
      if (!nolArmed || nolArmed.until < Date.now() || String(nolArmed.goodsCode) !== String(state.goodsCode || '')) {
        await nolArm({ ...state, mode });
      }
      await nolCall(state);
    } else {
      await nolArm({ ...state, mode });
      await nolGo(state, {});
    }
  } catch (err) {
    console.error('[NOL티켓] 실행 오류:', err);
    nolSendLog(`❌ 문제가 생겼어요: ${err.message}`, 'error');
  } finally {
    if (nolExecToken === token) nolExecuting = false;
  }
}

async function nolFindProductTab(goodsCode) {
  const tabs = await chrome.tabs.query({ url: 'https://nol.yanolja.com/ticket/products/*' });
  const re = new RegExp(`/ticket/products/${goodsCode}(?:[/?#]|$)`);
  return tabs.find((t) => t.url && re.test(t.url)) || null;
}

function nolTabKind(url) {
  const s = String(url || '');
  if (/^https:\/\/nol\.yanolja\.com\/ticket\/(?:places\/[^/]+\/)?products\//.test(s)) return 'product';
  if (/^https:\/\/tickets\.interpark\.com\/gates\//.test(s)) return /\/gates\/(?:[a-z]{2}\/)?error/.test(s) ? 'error' : 'gate';
  if (/^https:\/\/tickets\.interpark\.com\/waiting(?:[/?#]|$)/.test(s)) return 'waiting';
  if (/^https:\/\/tickets\.interpark\.com\/onestop(?:[/?#]|$)/.test(s)) return 'booking';
  if (/^https:\/\/(?:sso|accounts)\.yanolja\.com\//.test(s)) return 'transit';
  return 'other';
}

async function nolShowTab(tab) {
  try { await chrome.tabs.update(tab.id, { active: true }); } catch (e) {   }
  try {
    if (tab.windowId == null) return;
    const win = await chrome.windows.get(tab.windowId);
    if (win && win.state === 'minimized') await chrome.windows.update(tab.windowId, { state: 'normal' });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch (e) {   }
}

async function nolGo(state, opts) {
  const isCall = !!(opts && opts.call);
  const goodsCode = String((state && state.goodsCode) || '');
  let tab = goodsCode ? await nolFindProductTab(goodsCode) : null;

  if (!tab) {

    const url = (state && state.targetUrl) || (goodsCode ? `https://nol.yanolja.com/ticket/products/${goodsCode}` : '');
    if (!url) { nolSendLog('상품 주소가 없어서 가지 못했어요', 'error'); return false; }
    nolSendLog('상품 페이지가 열려 있지 않아서 새로 열어요 (미리 열어 두면 더 빨라요)', '');
    tab = await chrome.tabs.create({ url, active: true });
    await waitForTabLoad(tab.id, 15000);
    await sleep(300);
  }
  await nolShowTab(tab);
  await nolPatchArmed({ tabId: tab.id });

  for (let i = 0; i < 5; i++) {
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { action: 'nol-go', call: isCall });
      if (res && res.success) {
        nolSendLog(isCall ? '📞 자동 호출 · 게이트로 갔어요' : '➡️ 게이트로 갔어요', 'success');
        return true;
      }
      if (res && res.error) {
        nolSendLog(`게이트로 가지 못했어요 (${res.error}). 상품 페이지에서 예매하기를 직접 눌러 주세요`, 'error');
        return false;
      }
    } catch (e) {   }
    await sleep(300);
  }
  nolSendLog('상품 페이지가 응답하지 않아요. 그 탭을 새로고침한 뒤 예매하기를 직접 눌러 주세요', 'error');
  return false;
}

async function nolFindFlowTab(goodsCode) {
  const { nolArmed } = await chrome.storage.local.get('nolArmed');
  if (nolArmed && nolArmed.tabId != null) {
    try {
      const t = await chrome.tabs.get(nolArmed.tabId);
      if (t) return t;
    } catch (e) {   }
  }
  try {
    const tabs = await chrome.tabs.query({ url: 'https://tickets.interpark.com/*' });
    const gate = tabs.find((t) => nolTabKind(t.url) === 'gate' && (!goodsCode || String(t.url).includes(goodsCode)));
    if (gate) return gate;
  } catch (e) {   }
  return goodsCode ? nolFindProductTab(goodsCode) : null;
}

const NOL_SKIP_TEXT = {
  'not-call-mode': '시작한 상태가 아니에요',
  stopped: '멈춘 상태예요',
  dialog: '사이트 안내창이 떠 있어요',
  'not-gate': '게이트 화면이 아니에요',
};

async function nolCall(state) {
  const goodsCode = String((state && state.goodsCode) || '');
  let shown = false;

  for (let i = 0; i < 12; i++) {
    const tab = await nolFindFlowTab(goodsCode);
    if (!tab) return nolGo(state, { call: true });
    const kind = nolTabKind(tab.url);

    if (kind === 'product') return nolGo(state, { call: true });
    if (kind === 'waiting' || kind === 'booking') {
      nolSendLog('이미 대기열·예매창에 들어가 있어서 호출하지 않았어요', '');
      return true;
    }
    if (kind === 'error') {
      nolSendLog('게이트가 오류 화면이라 호출하지 않았어요. 상품 페이지에서 예매하기를 직접 눌러 주세요', 'error');
      return false;
    }
    if (kind === 'gate') {
      if (!shown) { await nolShowTab(tab); shown = true; }
      try {
        const res = await chrome.tabs.sendMessage(tab.id, { action: 'nol-call', reason: 'timer' });
        if (res && res.success) {
          if (!res.skipped) nolSendLog('📞 자동 호출 · 게이트를 다시 불러왔어요', 'success');
          return true;
        }
        if (res && res.skipped === 'cert') {
          nolSendLog('인증 단계가 있는 공연이라 자동 호출을 하지 않았어요. 오픈되면 예매 버튼을 직접 눌러 주세요', 'error');
          return false;
        }
        if (res && res.skipped === 'limit') {
          nolSendLog('자동 호출 한도(3번)를 다 썼어요. 예매 버튼을 직접 눌러 주세요', 'error');
          return false;
        }
        if (res && res.skipped && res.skipped !== 'wrong-page') {
          nolSendLog(`자동 호출을 하지 않았어요 (${NOL_SKIP_TEXT[res.skipped] || res.skipped})`, '');
          return false;
        }
      } catch (e) {   }
    }

    await sleep(150);
  }
  nolSendLog('게이트 탭이 응답하지 않아서 자동 호출을 보내지 못했어요. 예매 버튼을 직접 눌러 주세요', 'error');
  return false;
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== NOL_ALARM && alarm.name !== NOL_WATCHDOG) return;
  const { nolTimerState } = await chrome.storage.local.get('nolTimerState');
  if (!nolTimerState || !nolTimerState.isRunning) {
    chrome.alarms.clear(NOL_WATCHDOG);
    stopKeepAlive('nol');
    return;
  }
  const remaining = nolTimerState.openTimestamp - Date.now();
  if (remaining <= 0) await nolFire(nolTimerState);
  else if (remaining <= 5 * 60 * 1000) nolArmPrecise(nolTimerState, remaining);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.action !== 'string' || msg.action.indexOf('nol-') !== 0) return;

  if (msg.action === 'nol-measure-clock') {
    (async () => {
      const clock = await nolMeasureClock({ fresh: !!msg.fresh }).catch(() => null);
      sendResponse({ success: !!clock, clock });
    })();
    return true;
  }

  if (msg.action === 'nol-startTimer') {
    member.requireAuth().then((auth) => {
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      nolStartTimer(msg);
      sendResponse({ status: 'ok' });
    });
    return true;
  }

  if (msg.action === 'nol-stopTimer') {
    nolClearTimer();
    (async () => {
      await nolDisarm();
      await chrome.storage.local.set({ nolTimerState: { isRunning: false } });
      sendResponse({ status: 'ok' });
    })();
    return true;
  }

  if (msg.action === 'nol-goNow') {
    (async () => {
      const auth = await member.requireAuth();
      if (!auth.ok) {
        sendResponse(authReject(auth));
        return;
      }
      await nolArm({ goodsCode: msg.goodsCode, mode: msg.mode });
      sendResponse({ status: 'ok' });
      nolGo(msg, {});
    })();
    return true;
  }

  if (msg.action === 'nol-keep-armed') {
    (async () => {
      const { nolArmed } = await chrome.storage.local.get('nolArmed');
      if (nolArmed && nolArmed.until && Date.now() <= nolArmed.until) {
        await nolPatchArmed({ until: Date.now() + NOL_ARM_MINUTES * 60000 });
      }
      sendResponse({ status: 'ok' });
    })();
    return true;
  }

  if (msg.action === 'nol-flow-status-update' || msg.action === 'nol-cue') {
    sendResponse({ status: 'ok' });
    return;
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const { nolTimerState } = await chrome.storage.local.get('nolTimerState');
  if (nolTimerState && nolTimerState.isRunning) nolStartTimer(nolTimerState);
});
chrome.runtime.onInstalled.addListener(async () => {
  const { nolTimerState } = await chrome.storage.local.get('nolTimerState');
  if (nolTimerState && nolTimerState.isRunning) nolStartTimer(nolTimerState);
});

console.log('[티켓매크로] Background service worker 시작됨 (멜론+티켓링크+NOL)');
