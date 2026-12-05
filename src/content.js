

(function () {
  'use strict';

  if (window.__melonTicketTimerV2) return;
  window.__melonTicketTimerV2 = true;

  const MAX_OCR_RETRIES = 20;
  const AUDIO_FALLBACK_THRESHOLD = 5;
  const LOW_CONFIDENCE = 0;
  const AUTO_SUBMIT_CONFIDENCE = 0;

  let ocrInProgress = false;
  let ocrRetryCount = 0;
  let ocrCooldownUntil = 0;

  function log(msg) {
    console.log(`%c[멜론타이머]%c ${msg}`, 'color: #1db954; font-weight: bold;', '');
  }

  function warn(msg) {
    console.warn(`%c[멜론타이머]%c ${msg}`, 'color: #f5a623; font-weight: bold;', '');
  }

  function getFormFieldValue(name) {
    const input = document.querySelector(`#sForm input[name="${name}"]`);
    return input ? input.value : '';
  }

  function collectFormFields() {
    const form = document.querySelector('#sForm');
    if (!form) return {};
    const fields = {};
    form.querySelectorAll('input[name]').forEach((input) => {
      fields[input.name] = input.value;
    });
    return fields;
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none') return false;
    if (style.visibility === 'hidden') return false;
    if (parseFloat(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function collectCaptchaStatus() {
    const certification = document.getElementById('certification');
    const captchaImg = document.getElementById('captchaImg');
    const captchaEncStr = document.getElementById('captchaEncStr');
    let chkcapt = '';
    try { chkcapt = sessionStorage.getItem('chkcapt') || ''; } catch (e) {}

    return {
      visible: isElementVisible(certification),
      hasImage: !!captchaImg,
      imgSrc: captchaImg ? (captchaImg.src || '').substring(0, 80) : '',
      captchaEncStr: captchaEncStr ? captchaEncStr.value : '',
      chkcapt,
      ocrInProgress,
      ocrRetryCount,
    };
  }

  const FlowHalt = {
    dead: false,
    stopped: false,

    alive() {
      if (this.dead) return false;
      let ok = false;
      try { ok = !!(chrome.runtime && chrome.runtime.id); } catch (e) { ok = false; }
      if (!ok) this.shutdown();
      return ok;
    },

    ok() {
      return !this.stopped && this.alive();
    },

    cleanup() {
      try { FlowManager.snipeStopped = true; } catch (e) {   }
      try { QueueMonitor.stop(); QueueMonitor.stopAliveNotice(); } catch (e) {   }
      ['melon-ocr-indicator', 'melon-flow-payment'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.remove();
      });
    },

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      this.cleanup();
      console.log('[멜론타이머] 정지 요청 → 이 탭에서 진행 중인 자동화를 멈춤');
    },

    shutdown() {
      if (this.dead) return;
      this.dead = true;
      this.cleanup();
      try { observer.disconnect(); } catch (e) {   }
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      console.log('[멜론타이머] 확장 프로그램이 꺼졌거나 새로고침됨 → 이 탭의 자동화를 모두 멈춤');
    },
  };

  FlowHalt.timer = setInterval(() => { FlowHalt.alive(); }, 1000);

  async function execMainWorld(funcName, args) {

    if (!FlowHalt.ok()) return null;
    try {
      const resp = await chrome.runtime.sendMessage({
        action: 'exec-main-world',
        funcName,
        args: args || [],
      });
      if (resp && resp.success) {
        return resp.result;
      }
      warn('execMainWorld(' + funcName + ') 실패: ' + (resp ? resp.error : 'no response'));
      return null;
    } catch (e) {
      warn('execMainWorld(' + funcName + ') 오류: ' + e.message);
      return null;
    }
  }

  async function injectGlobalsCollector() {
    const result = await execMainWorld('collectGlobals');
    return result || {};
  }

  async function collectAllPageData() {
    const formFields = collectFormFields();
    const globals = await injectGlobalsCollector();
    const captcha = collectCaptchaStatus();
    const queue = collectQueueStatus();
    const selectorHealth = {
      '#sForm': document.querySelectorAll('#sForm').length,
      '#calendar': document.querySelectorAll('#calendar').length,
      '.item_date': document.querySelectorAll('.item_date').length,
      '.item_time': document.querySelectorAll('.item_time').length,
      '#captchaImg': document.querySelectorAll('#captchaImg').length,
      '#NetFunnel_Skin_Top': document.querySelectorAll('#NetFunnel_Skin_Top').length,
    };
    return { platform: '멜론티켓', url: location.href, title: document.title, formFields, globals, captcha, queue, selectorHealth };
  }

  function getCaptchaElements() {
    const img = document.getElementById('captchaImg');
    const input = document.getElementById('label-for-captcha');
    const submitBtn = document.getElementById('btnComplete');
    const reloadBtn = document.getElementById('btnReload');
    return { img, input, submitBtn, reloadBtn };
  }

  function isCaptchaPage() {
    const { img, input } = getCaptchaElements();
    return !!(img && input);
  }

  function extractCaptchaImage() {
    const { img } = getCaptchaElements();
    if (!img) return null;

    const src = img.src;
    if (!src) return null;

    if (src.startsWith('data:')) {
      return src;
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return canvas.toDataURL('image/png');
    } catch (e) {

      warn('CAPTCHA 이미지 추출 실패 (CORS): ' + e.message);
      return src;
    }
  }

  function showOCRIndicator(text, confidence, status, engine) {

    const existing = document.getElementById('melon-ocr-indicator');
    if (existing) existing.remove();

    const colors = {
      success: { edge: '#03b26c' },
      warning: { edge: '#fe9800' },
      error: { edge: '#f04452' },
      info: { edge: '#3182f6' },
    };
    const color = colors[status] || colors.info;

    const engineLabel = engine === 'claude' ? 'Claude' : engine === 'audio' ? 'Audio' : 'Tesseract';

    const div = document.createElement('div');
    div.id = 'melon-ocr-indicator';
    div.innerHTML = `
      <div style="
        position: fixed; bottom: 20px; right: 20px; z-index: 999999;
        background: radial-gradient(circle at 18px 23px, ${color.edge} 4px, transparent 4.5px), #333d4b; color: #fff;
        padding: 12px 18px 12px 34px; border-radius: 16px;
        font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', Pretendard, 'Noto Sans KR', 'Malgun Gothic', sans-serif;
        font-size: 15px; line-height: 22.5px; font-weight: 600;
        box-shadow: 0 8px 24px rgba(0,0,0,.2);
        animation: mtOcrSlide 0.4s ease;
        max-width: 320px; pointer-events: none;
      ">
        <div>[${engineLabel}] "${text}" (${confidence}%)</div>
        <div style="font-size:13px; line-height:19.5px; font-weight:400; margin-top:2px; opacity:0.85;">
          ${status === 'success' ? '자동으로 입력하고 제출했어요' :
            status === 'warning' ? '확실하지 않아요. 직접 확인해 주세요' :
            status === 'error' ? '읽지 못했어요. 새로 받아서 다시 시도해요' :
            '자동으로 입력했어요'}
        </div>
      </div>
      <style>
        @keyframes mtOcrSlide {
          from { transform: translateY(120%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      </style>
    `;
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 8000);
  }

  async function reloadCaptcha() {
    if (!FlowHalt.ok()) return false;
    const prodId = getFormFieldValue('prodId');
    const scheduleNo = getFormFieldValue('scheduleNo');

    const errorMsg = document.getElementById('errorMessage');
    if (errorMsg) errorMsg.style.display = 'none';
    const inputEl = document.getElementById('label-for-captcha');
    if (inputEl) {
      inputEl.value = '';
      inputEl.style.borderColor = '#ddd';
    }

    const label = document.querySelector('label[for="label-for-captcha"]');
    if (label) label.style.display = 'block';

    if (prodId && scheduleNo) {
      try {
        const url = `/reservation/ajax/captChaImage.json?prodId=${prodId}&scheduleNo=${scheduleNo}&t=${Date.now()}`;
        const resp = await fetch(url, { credentials: 'same-origin' });
        const json = await resp.json();

        if (json.CAPTIMAGE) {
          const captchaImg = document.getElementById('captchaImg');
          const captchaEncStr = document.getElementById('captchaEncStr');
          if (captchaImg) captchaImg.src = 'data:image/png;base64,' + json.CAPTIMAGE;
          if (captchaEncStr) captchaEncStr.value = json.CAPTDATA || '';

          try { sessionStorage.setItem('chkcapt', ''); } catch (e) {}
          log('CAPTCHA 새로고침 성공 (API)');
          return true;
        }
      } catch (e) {
        warn('CAPTCHA API 새로고침 실패: ' + e.message);
      }
    }

    const { reloadBtn } = getCaptchaElements();
    if (reloadBtn) {
      reloadBtn.click();
      log('CAPTCHA 새로고침 (버튼 클릭 fallback)');
      return true;
    }
    return false;
  }

  async function waitForCaptchaImageLoad(timeout) {
    timeout = timeout || 2000;
    var start = Date.now();
    while (Date.now() - start < timeout) {
      var img = document.getElementById('captchaImg');
      if (img && img.complete && (img.naturalWidth || img.width) > 10) return true;
      await sleep(50);
    }
    return false;
  }

  async function tryAudioCaptcha() {
    if (!FlowHalt.ok()) return null;
    const prodId = getFormFieldValue('prodId');
    const scheduleNo = getFormFieldValue('scheduleNo');
    const captchaEncStr = document.getElementById('captchaEncStr');

    if (!prodId) {
      warn('음성 캡챠: prodId 없음 → 스킵');
      return null;
    }

    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    log('★ 음성 캡챠 폴백 시도');
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    try {

      const encStr = captchaEncStr ? captchaEncStr.value : '';
      const params = new URLSearchParams({
        prodId,
        scheduleNo: scheduleNo || '',
        captchaEncStr: encStr,
        _: Date.now().toString(),
      });
      const audioUrl = `/reservation/ajax/captChaAudio.htm?${params.toString()}`;
      log('음성 캡챠: URL = ' + audioUrl.substring(0, 100));
      const audioResp = await fetch(audioUrl, { credentials: 'same-origin' });

      if (!audioResp.ok) {
        warn('음성 캡챠: HTTP 오류 ' + audioResp.status);

        const audioBtn = document.querySelector('#btnAudio, .btn_audio, button[onclick*="audio"], a[onclick*="Audio"]');
        if (audioBtn) {
          log('음성 캡챠: 버튼 클릭 fallback');
          audioBtn.click();
          await sleep(1000);
        }
        return null;
      }

      const contentType = audioResp.headers.get('content-type') || '';
      const audioBlob = await audioResp.blob();
      log('음성 캡챠: 응답 수신 (' + audioBlob.size + ' bytes, type: ' + contentType + ')');

      if (contentType.includes('text/html') || audioBlob.size < 100) {
        warn('음성 캡챠: 지원되지 않는 응답 (HTML 또는 빈 응답) → 스킵');
        return null;
      }

      if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
        const recognizedText = await recognizeAudioWithSpeechAPI(audioBlob);
        if (recognizedText) {
          log('음성 캡챠: 인식 결과 = "' + recognizedText + '"');
          return recognizedText;
        }
      }

      log('음성 캡챠: 자동 인식 실패 → 오디오 재생 (수동 입력 대기)');
      const audioObjUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioObjUrl);
      audio.play().catch(() => {});

      audio.addEventListener('ended', () => URL.revokeObjectURL(audioObjUrl), { once: true });

      return null;
    } catch (e) {
      warn('음성 캡챠 오류: ' + e.message);
      return null;
    }
  }

  function recognizeAudioWithSpeechAPI(audioBlob) {
    return new Promise((resolve) => {
      try {

        log('음성 캡챠: Web Speech API는 마이크 입력 전용 → 오디오 재생 모드');
        resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function submitCaptchaAPI(text) {
    if (!FlowHalt.ok()) return null;
    const prodId = getFormFieldValue('prodId');
    const scheduleNo = getFormFieldValue('scheduleNo');
    const pocCode = getFormFieldValue('pocCode');
    const sellTypeCode = getFormFieldValue('sellTypeCode');
    const captchaEncStr = document.getElementById('captchaEncStr');

    const upperText = text.toUpperCase();

    log(`submitCaptchaAPI: text="${upperText}", prodId=${prodId}, scheduleNo=${scheduleNo}`);

    let captStr = '';
    try {
      const stored = sessionStorage.getItem('chkcapt');
      if (stored && stored !== '' && stored !== 'N') {
        captStr = stored;
      } else if (captchaEncStr) {
        captStr = captchaEncStr.value || '';
      }
    } catch (e) {
      if (captchaEncStr) captStr = captchaEncStr.value || '';
    }

    log(`submitCaptchaAPI: chkcapt="${captStr.substring(0, 30)}..."`);

    if (!prodId) {
      warn('submitCaptchaAPI: prodId 없음 → 버튼 클릭 fallback');
      const { input, submitBtn } = getCaptchaElements();
      if (input) input.value = upperText;
      if (submitBtn) submitBtn.click();
      return null;
    }

    try {
      const body = new URLSearchParams({
        userCaptStr: upperText,
        chkcapt: captStr,
        prodId,
        scheduleNo: scheduleNo || '',
        pocCode: pocCode || '',
        sellTypeCode: sellTypeCode || '',
      });

      log('submitCaptchaAPI: fetch 전송...');
      const resp = await fetch('/reservation/ajax/checkCaptcha.json', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const json = await resp.json();
      log(`submitCaptchaAPI: 응답 CODE=${json.CODE}, DATA=${json.DATA ? json.DATA.substring(0, 20) + '...' : 'N/A'}`);

      if (json.CODE === '0000') {

        const certification = document.getElementById('certification');
        if (certification) certification.style.display = 'none';

        const { input } = getCaptchaElements();
        if (input) input.value = '';

        try {
          if (json.DATA !== undefined) {
            sessionStorage.setItem('chkcapt', json.DATA);
            log(`submitCaptchaAPI: chkcapt 저장 완료`);
          }
        } catch (e) {}

        try {
          const finalCaptStr = sessionStorage.getItem('chkcapt') || '';
          await fetch('/reservation/ajax/checkCaptchaComplete.json', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ chkcapt: finalCaptStr, prodId }).toString(),
          });
          log('submitCaptchaAPI: checkCaptchaComplete 동기화 완료');
        } catch (e) {
          warn('submitCaptchaAPI: checkCaptchaComplete 실패: ' + e.message);
        }

        return { success: true, code: json.CODE };
      } else {
        log(`submitCaptchaAPI: 인증 실패 CODE=${json.CODE} MSG=${json.MESSAGE || ''}`);
        return { success: false, code: json.CODE, message: json.MESSAGE || '' };
      }
    } catch (e) {
      warn('submitCaptchaAPI: fetch 예외: ' + e.message);

      const { input, submitBtn } = getCaptchaElements();
      if (input) input.value = upperText;
      if (submitBtn) submitBtn.click();
      return null;
    }
  }

  function setCaptchaInput(text) {
    if (!FlowHalt.ok()) return false;
    const inputEl = document.getElementById('label-for-captcha');
    if (!inputEl) return false;

    const upperText = text.toUpperCase();

    inputEl.style.borderColor = '#ddd';
    const errorMsg = document.getElementById('errorMessage');
    if (errorMsg) errorMsg.style.display = 'none';

    const label = document.querySelector('label[for="label-for-captcha"]');
    if (label) label.style.display = 'none';

    try {
      const mouseOpts = { bubbles: true, cancelable: true, view: window };
      inputEl.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
      inputEl.dispatchEvent(new MouseEvent('mouseup', mouseOpts));
      inputEl.dispatchEvent(new MouseEvent('click', mouseOpts));
      inputEl.focus();
    } catch (e) {
      try { inputEl.focus(); } catch (e2) {   }
    }

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype, 'value'
    ).set;
    const applyValue = () => {
      nativeInputValueSetter.call(inputEl, upperText);
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));

      inputEl.value = upperText;
    };
    applyValue();

    if (inputEl.value !== upperText) {
      warn(`CAPTCHA 입력값이 초기화됨 ("${inputEl.value}") → 재설정`);
      applyValue();
    }

    try { inputEl.setSelectionRange(upperText.length, upperText.length); } catch (e) {   }

    log(`CAPTCHA 입력 완료: "${inputEl.value}" (focus=${document.activeElement === inputEl})`);
    return inputEl.value === upperText;
  }

  async function submitAndWaitResult(text) {
    if (!FlowHalt.ok()) return 'timeout';

    const apiResult = await submitCaptchaAPI(text);

    if (apiResult && apiResult.success) {
      log('CAPTCHA 제출 성공 (API 응답 CODE=0000)');
      return 'success';
    }

    if (apiResult && !apiResult.success) {
      log(`CAPTCHA 제출 실패 (API 응답 CODE=${apiResult.code})`);
      return 'fail';
    }

    log('API 제출 불가 → #btnComplete 클릭 fallback');
    const btnComplete = document.getElementById('btnComplete');
    if (btnComplete) {
      btnComplete.click();
    }

    return await waitForCaptchaResult();
  }

  async function waitForCaptchaResult(timeout = 3000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {

      const cert = document.getElementById('certification');
      if (!cert || !isElementVisible(cert)) {
        return 'success';
      }

      const errorMsg = document.getElementById('errorMessage');
      if (errorMsg && errorMsg.style.display !== 'none') {
        const errText = errorMsg.textContent || '';
        if (errText.includes('문자') || errText.includes('입력') || errText.trim() !== '') {
          log(`CAPTCHA 실패 메시지 감지: "${errText}"`);
          return 'fail';
        }
      }

      const inputEl = document.getElementById('label-for-captcha');
      if (inputEl && inputEl.style.borderColor === 'rgb(225, 127, 49)') {
        return 'fail';
      }

      await sleep(100);
    }
    log('CAPTCHA 결과 대기 타임아웃');
    return 'timeout';
  }

  async function performOCR() {
    if (!FlowHalt.ok()) return;
    if (Date.now() < ocrCooldownUntil) {
      log('OCR 쿨다운 중 (' + Math.ceil((ocrCooldownUntil - Date.now()) / 1000) + '초 남음) → 스킵');
      return;
    }

    if (ocrInProgress) {
      log('OCR 이미 실행 중 → 스킵');
      return;
    }

    const { settings } = await chrome.storage.local.get('settings');
    if (!settings || !settings.ocrEnabled) {
      warn('OCR 비활성 상태 (설정에서 CAPTCHA 자동인식을 켜주세요)');
      return;
    }

    const initElems = getCaptchaElements();
    log(`OCR 요소: img=${!!initElems.img}, input=${!!initElems.input}, btnComplete=${!!initElems.submitBtn}, btnReload=${!!initElems.reloadBtn}`);

    if (!initElems.img || !initElems.input) {
      warn('OCR: CAPTCHA 요소(#captchaImg 또는 #label-for-captcha) 없음 → 스킵');
      return;
    }

    const cert = document.getElementById('certification');
    if (cert && !isElementVisible(cert)) {
      log('OCR: #certification 숨김 상태 → 대기');
      return;
    }

    ocrInProgress = true;
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    log('★ CAPTCHA OCR 공략 시작 (최대 ' + MAX_OCR_RETRIES + '회)');
    log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    for (let attempt = 1; attempt <= MAX_OCR_RETRIES; attempt++) {
      try {

        const certNow = document.getElementById('certification');
        if (certNow && !isElementVisible(certNow)) {
          log('CAPTCHA 이미 해결됨 (#certification 숨김) → 종료');
          break;
        }

        log(`\n── 시도 ${attempt}/${MAX_OCR_RETRIES} ──`);

        const prevError = document.getElementById('errorMessage');
        if (prevError) prevError.style.display = 'none';
        const prevInput = document.getElementById('label-for-captcha');
        if (prevInput) prevInput.style.borderColor = '#ddd';

        const elems = getCaptchaElements();
        if (!elems.img || !elems.input) {
          warn(`시도 ${attempt}: CAPTCHA 요소 사라짐`);
          await sleep(300);
          continue;
        }

        if (!elems.img.complete) {
          log(`시도 ${attempt}: 이미지 로딩 대기...`);
          await new Promise(r => {
            elems.img.addEventListener('load', r, { once: true });
            setTimeout(r, 3000);
          });
        }

        const imgW = elems.img.naturalWidth || elems.img.width;
        const imgH = elems.img.naturalHeight || elems.img.height;

        if (imgW < 10 || imgH < 10) {
          warn(`시도 ${attempt}: 이미지 크기 비정상 (${imgW}x${imgH}) → 새로고침`);
          await reloadCaptcha();
          await waitForCaptchaImageLoad(2000);
          await sleep(150);
          continue;
        }
        await sleep(150);

        let imageData = null;
        try {
          imageData = extractCaptchaImage();
        } catch (e) {
          warn(`시도 ${attempt}: 이미지 추출 예외: ${e.message}`);
        }
        if (!imageData) {
          warn(`시도 ${attempt}: 이미지 추출 실패 → 대기 후 재시도`);
          await sleep(500);
          continue;
        }

        if (settings.audioFallbackEnabled && attempt === AUDIO_FALLBACK_THRESHOLD) {
          log(`시도 ${attempt}: 이미지 OCR ${AUDIO_FALLBACK_THRESHOLD}회 실패 → 음성 캡챠 시도`);
          const audioText = await tryAudioCaptcha();
          if (audioText) {
            const cleanAudioText = audioText.toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (cleanAudioText.length >= 3 && cleanAudioText.length <= 8) {
              log(`음성 캡챠 인식: "${cleanAudioText}"`);
              if (setCaptchaInput(cleanAudioText)) {
                showOCRIndicator(cleanAudioText, 80, 'info', 'audio');
                const audioResult = await submitAndWaitResult(cleanAudioText);
                if (audioResult === 'success') {
                  log('★★ 음성 캡챠로 돌파 성공!');
                  showOCRIndicator(cleanAudioText, 80, 'success', 'audio');
                  break;
                }
              }
            }
          }

          await reloadCaptcha();
          await waitForCaptchaImageLoad();
          await sleep(150);
        }

        log(`시도 ${attempt}: 멀티 후보 OCR 요청 중...`);
        let ocrResult = null;
        try {
          ocrResult = await chrome.runtime.sendMessage({
            action: 'request-ocr',
            imageData,
            multiCandidate: true,
          });
        } catch (e) {
          warn(`시도 ${attempt}: OCR 통신 오류: ${e.message}`);
          await sleep(500);
          continue;
        }

        let candidates = [];
        if (ocrResult && ocrResult.success && ocrResult.candidates && ocrResult.candidates.length > 0) {
          candidates = ocrResult.candidates;
        } else if (ocrResult && ocrResult.success && ocrResult.text) {

          candidates = [{ text: ocrResult.text, confidence: ocrResult.confidence || 0, strategy: 'single', engine: ocrResult.engine || 'tesseract' }];
        }

        if (candidates.length === 0) {
          warn(`시도 ${attempt}: OCR 인식 실패 (후보 0개) → 새 이미지 요청`);
          await reloadCaptcha();
          await waitForCaptchaImageLoad();
          await sleep(150);
          continue;
        }

        const validCandidates = candidates.filter(c => {
          const t = (c.text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          return t.length >= 3 && t.length <= 8;
        });

        log(`시도 ${attempt}: OCR 후보 ${validCandidates.length}개 (전체 ${candidates.length}개)`);
        if (validCandidates.length > 0) {
          log(`  Top 5: ${validCandidates.slice(0, 5).map((c, i) => `${i + 1}."${c.text}"(${Math.round(c.confidence)}%,${c.engine || c.strategy})`).join(' ')}`);
        }

        if (validCandidates.length === 0) {
          warn(`시도 ${attempt}: 유효 후보 없음 → 새 이미지 요청`);
          await reloadCaptcha();
          await waitForCaptchaImageLoad();
          await sleep(150);
          continue;
        }

        let captchaSolved = false;
        const maxTest = Math.min(validCandidates.length, 20);

        for (let ci = 0; ci < maxTest; ci++) {
          const cand = validCandidates[ci];
          const cleanText = cand.text.toUpperCase().replace(/[^A-Z0-9]/g, '');
          const candEngine = cand.engine || 'tesseract';

          log(`  후보 ${ci + 1}/${maxTest}: "${cleanText}" (${Math.round(cand.confidence)}%, ${cand.strategy || candEngine})`);

          const apiResult = await submitCaptchaAPI(cleanText);

          if (apiResult && apiResult.success) {

            setCaptchaInput(cleanText);
            log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
            log(`★★ CAPTCHA 돌파 성공! (시도 ${attempt}, 후보 ${ci + 1}/${maxTest}, "${cleanText}", ${Math.round(cand.confidence)}%, ${candEngine})`);
            log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
            showOCRIndicator(cleanText, cand.confidence, 'success', candEngine);
            captchaSolved = true;
            break;
          }

          if (ci === 0) {
            showOCRIndicator(cleanText, cand.confidence, 'info', candEngine + ' testing...');
          }

          if (ci < maxTest - 1) await sleep(30);
        }

        if (captchaSolved) break;

        const bestText = validCandidates[0].text;
        log(`시도 ${attempt}: ${maxTest}개 후보 모두 실패 → 캡챠 새로고침`);
        showOCRIndicator(bestText, validCandidates[0].confidence, 'error', 'all failed');
        await reloadCaptcha();
        await waitForCaptchaImageLoad();
        await sleep(150);

      } catch (err) {
        warn(`시도 ${attempt}: 예외 - ${err.message}`);
        await sleep(500);
      }
    }

    const certFinal = document.getElementById('certification');
    if (certFinal && isElementVisible(certFinal)) {
      warn(`CAPTCHA ${MAX_OCR_RETRIES}회 시도 실패 → 수동 입력 필요`);
      showOCRIndicator('직접 입력해 주세요', 0, 'error');
      ocrCooldownUntil = Date.now() + 5000;
      log('OCR 쿨다운 5초 설정');
    }

    ocrRetryCount = 0;
    ocrInProgress = false;
  }

  async function handleOCRFailure() {
    if (!FlowHalt.ok()) return;
    log('handleOCRFailure 호출');
    ocrRetryCount++;
    if (ocrRetryCount <= MAX_OCR_RETRIES && Date.now() >= ocrCooldownUntil) {
      ocrInProgress = false;
      await reloadCaptcha();
      await sleep(600);
      performOCR();
    } else {
      log('handleOCRFailure: 재시도 한도 초과 또는 쿨다운 → 스킵');
      ocrInProgress = false;
    }
  }

  function watchForCaptchaFailure() {

    const errorObserver = new MutationObserver((mutations) => {
      if (!FlowHalt.ok()) return;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType === 1) {
            const text = node.textContent || '';

            if (text.includes('보안문자') && (text.includes('일치') || text.includes('확인') || text.includes('다시'))) {
              log('CAPTCHA 인증 실패 감지 (에러 메시지)');

              if (!ocrInProgress && Date.now() >= ocrCooldownUntil) {
                log('OCR 미실행 중 → 새로고침 후 재시도');
                ocrRetryCount = 0;
                setTimeout(async () => {
                  const reloaded = await reloadCaptcha();
                  if (reloaded) {
                    setTimeout(performOCR, 500);
                  }
                }, 300);
              } else {
                log('OCR 실행 중 또는 쿨다운 → 에러 메시지 무시 (루프 내부에서 처리)');
              }
            }

            if (node.id === 'errorMessage' || (text.includes('문자') && text.includes('입력'))) {
              log('CAPTCHA 입력 오류 메시지 감지');
            }
          }
        }
      }
    });

    if (document.body) {
      errorObserver.observe(document.body, { childList: true, subtree: true });
    }

    function setupCertObserver() {
      const certification = document.getElementById('certification');
      if (!certification) {
        log('watchForCaptchaFailure: #certification 아직 없음 → 500ms 후 재시도');
        setTimeout(setupCertObserver, 500);
        return;
      }

      log('watchForCaptchaFailure: #certification 감시 시작');

      const certObserver = new MutationObserver(() => {
        if (!FlowHalt.ok()) return;
        const isVisible = isElementVisible(certification);
        if (isVisible && !ocrInProgress && Date.now() >= ocrCooldownUntil) {
          log('certObserver: #certification 표시됨 → OCR 트리거');
          chrome.runtime.sendMessage({
            action: 'flow-status-update',
            state: 'captcha_re_solving',
            timestamp: Date.now(),
          }).catch(() => {});
          ocrRetryCount = 0;
          setTimeout(performOCR, 300);
        }
      });

      certObserver.observe(certification, {
        attributes: true,
        attributeFilter: ['style', 'class', 'display'],
      });

      if (isElementVisible(certification) && !ocrInProgress && Date.now() >= ocrCooldownUntil) {
        log('watchForCaptchaFailure: #certification 이미 표시됨 → 즉시 OCR 트리거');
        setTimeout(performOCR, 300);
      }
    }

    setupCertObserver();
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'ping') {
      sendResponse({ status: 'alive' });
      return;
    }
    if (msg.action === 'trigger-ocr') {
      FlowHalt.stopped = false;
      ocrRetryCount = 0;
      performOCR();
      sendResponse({ status: 'ok' });
      return;
    }
    if (msg.action === 'collect-page-data') {
      collectAllPageData().then((data) => {
        sendResponse({ success: true, data });
      }).catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
      return true;
    }
    if (msg.action === 'stopSnipe') {
      FlowManager.snipeStopped = true;
      log('FlowManager: 좌석 대기 중지 요청 수신');
      sendResponse({ status: 'ok' });
      return;
    }

    if (msg.action === 'stopFlow') {
      FlowHalt.stop();
      sendResponse({ status: 'ok' });
      return;
    }
  });

  const observer = new MutationObserver((mutations) => {
    if (!FlowHalt.ok()) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === 1) {

          if (node.classList && (
            node.classList.contains('item_date') ||
            node.classList.contains('item_time') ||
            node.classList.contains('btColorGreen')
          )) {
            log(`DOM 변화 감지: ${node.className}`);
          }

          if (node.id === 'captchaImg' ||
              node.querySelector && node.querySelector('#captchaImg')) {
            log('CAPTCHA 이미지 동적 추가 감지');
            setTimeout(performOCR, 500);
          }
        }
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  async function clearMProtectData() {
    await execMainWorld('clearMProtect');
    log('MProtect 데이터 클리어 실행');
  }

  async function callAliveNotice() {
    const result = await execMainWorld('aliveNotice');
    return !!result;
  }

  const QueueMonitor = {
    polling: null,
    aliveInterval: null,

    start() {
      if (this.polling) return;
      log('QueueMonitor 시작');
      this.polling = setInterval(() => {
        if (!FlowHalt.ok()) { this.stop(); return; }
        this.checkQueuePopup();
      }, 500);
    },

    stop() {
      if (this.polling) {
        clearInterval(this.polling);
        this.polling = null;
      }
      if (this.aliveInterval) {
        clearInterval(this.aliveInterval);
        this.aliveInterval = null;
      }
      log('QueueMonitor 중지');
    },

    checkQueuePopup() {
      const popup = document.getElementById('NetFunnel_Loading_Popup');
      if (popup && popup.style.display !== 'none' && popup.offsetParent !== null) {
        return true;
      }

      const overlays = document.querySelectorAll('div[style*="z-index"]');
      for (const el of overlays) {
        const zi = parseInt(el.style.zIndex);
        if (zi >= 32000 && el.offsetParent !== null) {
          return true;
        }
      }
      return false;
    },

    async readQueueState() {
      const result = await execMainWorld('readQueueState');
      return result || { isActive: false, nwait: 0, time_left: 0, tps: 0, isPopupVisible: false };
    },

    waitForQueuePass(timeout = 120000) {
      return new Promise((resolve) => {
        const start = Date.now();
        const interval = 500;

        const check = async () => {

          const isVisible = this.checkQueuePopup();
          if (!isVisible) {

            const hasKey = document.cookie.split(';').some(c => c.trim().startsWith('NetFunnel_ID=') && c.includes('key='));
            if (hasKey || !isVisible) {
              log('대기열 통과 감지');
              resolve(true);
              return;
            }
          }

          if (Date.now() - start > timeout) {
            warn('대기열 대기 타임아웃');
            resolve(false);
            return;
          }

          const state = await this.readQueueState();
          if (state.nwait > 0) {
            chrome.runtime.sendMessage({
              action: 'flow-status-update',
              state: 'queue_waiting',
              timestamp: Date.now(),
              queueData: { nwait: state.nwait, time_left: state.time_left, tps: state.tps },
            }).catch(() => {});
          }

          setTimeout(check, interval);
        };

        setTimeout(check, 300);
      });
    },

    startAliveNotice(intervalMs = 30000) {
      if (this.aliveInterval) return;
      log('aliveNotice 주기 호출 시작 (30초 간격)');
      this.aliveInterval = setInterval(async () => {
        if (!FlowHalt.ok()) { this.stopAliveNotice(); return; }
        await callAliveNotice();
        chrome.runtime.sendMessage({
          action: 'flow-status-update',
          state: 'alive_notice',
          timestamp: Date.now(),
        }).catch(() => {});
      }, intervalMs);
    },

    stopAliveNotice() {
      if (this.aliveInterval) {
        clearInterval(this.aliveInterval);
        this.aliveInterval = null;
      }
    },
  };

  function collectQueueStatus() {
    const fields = {};
    const names = ['trafficCtrlYn', 'zamEnabled', 'zamKey', 'netfunnel_key'];
    for (const name of names) {
      const input = document.querySelector(`input[name="${name}"]`);
      if (input) fields[name] = input.value;
    }

    const nfCookie = document.cookie.split(';').find(c => c.trim().startsWith('NetFunnel_ID='));
    if (nfCookie) fields.netfunnel_cookie = nfCookie.trim().substring(0, 80);

    fields.queuePopupVisible = QueueMonitor.checkQueuePopup();
    return fields;
  }

  function getPageType() {
    const path = location.pathname;
    if (path.includes('/performance/index')) return 'performance';
    if (path.includes('/reservation/popup/')) return 'reservation';
    return 'other';
  }

  const FlowManager = {
    enabled: false,
    currentState: 'idle',
    gradeIndex: 0,
    seatCount: 1,
    pageType: 'other',

    async init() {
      const { settings } = await chrome.storage.local.get('settings');

      if (settings && settings.flowMode) {
        this.flowMode = settings.flowMode;
      } else {
        this.flowMode = (settings && settings.autoFlowEnabled) ? 'full' : 'off';
      }
      this.enabled = this.flowMode !== 'off';
      this.snipeInterval = ((settings && settings.snipeInterval) || 2) * 1000;
      this.snipeStopped = false;
      this.gradeIndex = (settings && settings.gradeIndex) || 0;
      this.seatCount = (settings && settings.seatCount) || 1;
      this.gradeMode = (settings && settings.gradeMode) || 'index';
      this.gradeKeywords = (settings && settings.gradeKeywords) || '';
      this.gradePriceOrder = (settings && settings.gradePriceOrder) || 'highest';
      this.zoneKeywords = (settings && settings.zoneKeywords) || '';

      this.zoneStrict = settings ? !!settings.zoneStrict : false;
      this.preferConsecutive = settings ? (settings.preferConsecutive !== false) : true;
      this.preferredRows = (settings && settings.preferredRows) || '';
      this.targetSeats = (settings && settings.targetSeats) || '';
      this.excludeZones = (settings && settings.excludeZones) || '';
      this.skipZoneSelection = settings ? !!settings.skipZoneSelection : false;
      this.seatPosition = (settings && settings.seatPosition) || 'balanced';
      this.edgeTrimPercent = (settings && settings.edgeTrimPercent) ?? 12;
      this.zoneRetryCount = (settings && settings.zoneRetryCount) || 3;

      this.gradeFallback = settings ? (settings.gradeFallback !== false) : true;
      this.gradeFallbackLimit = (settings && settings.gradeFallbackLimit) || 3;

      this.autoPayment = settings ? !!settings.autoPayment : false;
      this.depositBank = (settings && settings.depositBank) || '';
      this.taxDeduction = (settings && settings.taxDeduction) || 'none';
      this.phoneOption = (settings && settings.phoneOption) || 'existing';
      this.customPhone = (settings && settings.customPhone) || '';
      this.pageType = getPageType();

      if (!this.enabled) return;

      log(`FlowManager 초기화 (mode=${this.flowMode}, page=${this.pageType}, gradeMode=${this.gradeMode}, seats=${this.seatCount}, consecutive=${this.preferConsecutive}, position=${this.seatPosition}, edgeTrim=${this.edgeTrimPercent}%, zoneRetry=${this.zoneRetryCount}, targetSeats=${this.targetSeats || 'auto'}, excludeZones=${this.excludeZones || 'none'}, autoPayment=${this.autoPayment}, bank=${this.depositBank || 'none'}${this.flowMode === 'snipe' ? ', snipeInterval=' + this.snipeInterval + 'ms' : ''})`);

      if (this.pageType === 'performance') {
        this.initPerformancePage();
      } else if (this.pageType === 'reservation') {
        this.initReservationPopup();
      }
    },

    updateState(newState) {
      this.currentState = newState;
      if (!FlowHalt.ok()) return;
      chrome.runtime.sendMessage({
        action: 'flow-status-update',
        state: newState,
        timestamp: Date.now(),
      }).catch(() => {});
      log(`Flow: ${newState}`);
    },

    initPerformancePage() {
      window.addEventListener('message', (e) => {
        if (e.data && e.data.type === '__melon_timer_flow__') {
          this.updateState(e.data.state);
        }
      });
      log('FlowManager: 공연 정보 페이지 리스너 등록');
    },

    waitForPageReady(timeout = 10000) {
      return new Promise((resolve) => {
        const start = Date.now();
        const check = () => {
          const sForm = document.getElementById('sForm');
          const certification = document.getElementById('certification');
          const oneStopFrame = document.getElementById('oneStopFrame');
          const captchaImg = document.getElementById('captchaImg');

          if (sForm || certification || oneStopFrame || captchaImg) {
            log('FlowManager: 페이지 DOM 준비 완료');
            resolve(true);
            return;
          }

          if (Date.now() - start > timeout) {
            warn('FlowManager: 페이지 준비 타임아웃 → 계속 진행');
            resolve(false);
            return;
          }

          setTimeout(check, 200);
        };
        check();
      });
    },

    async initReservationPopup() {
      log('FlowManager: 예매 팝업 진입 감지');
      this.updateState('popup_loaded');

      await this.waitForPageReady(10000);

      const queueState = await QueueMonitor.readQueueState();
      if (queueState.isActive || QueueMonitor.checkQueuePopup()) {
        this.updateState('queue_waiting');
        QueueMonitor.start();
        const queuePassed = await QueueMonitor.waitForQueuePass(120000);
        QueueMonitor.stop();
        if (!queuePassed) {
          warn('FlowManager: 대기열 타임아웃');
          this.updateState('queue_waiting');
          return;
        }
        this.updateState('queue_passed');
        await sleep(200);
      } else {
        log('FlowManager: 대기열 비활성 → 스킵');
      }

      this.updateState('captcha_solving');
      const captchaDone = await this.waitForCaptchaSolved();
      if (!captchaDone) {
        warn('FlowManager: CAPTCHA 타임아웃');
        this.updateState('captcha_timeout');
        return;
      }
      this.updateState('captcha_done');
      await sleep(200);
      if (!FlowHalt.ok()) return;

      if (this.flowMode === 'entry') {
        this.updateState('entry_complete');
        this.playAlertSound();
        this.showEntryCompleteIndicator();
        log('FlowManager: 진입 완료 (entry 모드) → 수동 전환');
        return;
      }

      const usePreferredZone = this.preferredZoneKeywords().length > 0 && !this.skipZoneSelection;
      this.preferredExhausted = false;
      let seatSecured = false;

      if (this.flowMode === 'snipe' && usePreferredZone) {
        this.updateState('selecting_grade');
        const found = await this.selectGradeWithPreferredZone();
        if (found) {
          await this.executeSeatSnipe();
          return;
        }
        warn('FlowManager: 우선 구역이 있는 등급을 찾지 못함 → 등급 설정대로 진행');
      }

      if (this.flowMode !== 'snipe' && usePreferredZone) {
        log(`FlowManager: 우선 구역 [${this.preferredZoneKeywords().join(', ')}] 을 모든 등급에서 탐색`);
        const pr = await this.bookPreferredZoneAcrossGrades();

        if (pr === 'seat_done') {
          seatSecured = true;
        } else if (pr === 'manual') {
          this.updateState('manual_seat_required');
          return;
        } else if (this.zoneStrict) {
          warn('FlowManager: 우선 구역에 남은 좌석 없음 → "우선 구역만" 설정이라 여기서 멈춤');
          this.updateState('preferred_zone_unavailable');
          this.playAlertSound();
          return;
        } else {
          log('FlowManager: 우선 구역에 남은 좌석 없음 → 다른 구역으로 진행');
          this.preferredExhausted = true;
          await this.dismissConflictPopup();
        }
      }

      const triedGrades = [];
      this.noConsecutiveSeen = false;

      const forcedGrades = this.preferredExhausted ? [...(this.preferredZoneGrades || [])] : [];
      if (forcedGrades.length) {
        log(`FlowManager: 우선 구역이 있던 등급부터 다른 구역 확인 (index ${forcedGrades.join(', ')})`);
      }
      const baseTries = this.gradeFallback ? this.gradeFallbackLimit : 1;
      const maxGradeTries = seatSecured ? 0 : Math.max(baseTries, forcedGrades.length);
      let phase = seatSecured ? 'seat_done' : null;
      let lastGradeName = '';

      for (let gAttempt = 0; gAttempt < maxGradeTries; gAttempt++) {
        if (!FlowHalt.ok()) return;

        this.updateState('selecting_grade');
        const forceIdx = forcedGrades.length ? forcedGrades.shift() : -1;
        const g = await this.injectGradeSelector(triedGrades, forceIdx);

        if (!g.success) {
          if (g.exhausted) {
            warn('FlowManager: 더 시도할 하위 등급이 없습니다');
            this.updateState('grade_exhausted');
          } else if (g.allSoldOut) {
            warn('FlowManager: 모든 등급 매진');
            this.updateState('all_sold_out');
          } else {
            warn('FlowManager: 등급 선택 실패');
            this.updateState('grade_failed');
          }
          return;
        }

        if (g.selectedIndex >= 0) triedGrades.push(g.selectedIndex);
        lastGradeName = g.selectedName || ('index ' + g.selectedIndex);
        if (gAttempt > 0) {
          log(`FlowManager: 하위 등급으로 전환 → "${lastGradeName}"`);
        }
        await sleep(300);

        if (this.flowMode === 'snipe') {
          await this.executeSeatSnipe();
          return;
        }

        phase = await this.runZoneAndSeatPhase();

        if (phase === 'seat_done') break;

        if (phase === 'manual') {
          this.updateState('manual_seat_required');
          return;
        }

        if (!this.gradeFallback) {
          this.updateState(phase === 'zone_failed' ? 'zone_failed' : (this.noConsecutiveSeen ? 'no_consecutive_seats' : 'seat_failed'));
          return;
        }
        if (gAttempt < maxGradeTries - 1) {
          warn(`FlowManager: "${lastGradeName}" 등급에서 ${phase} → 다음 하위 등급 시도 `
            + `(${gAttempt + 2}/${maxGradeTries})`);
          this.updateState('grade_fallback');
          await this.dismissConflictPopup();
          await sleep(400);
        }
      }

      if (!FlowHalt.ok()) return;
      if (phase !== 'seat_done') {
        warn(`FlowManager: 등급 ${triedGrades.length}개를 모두 시도했지만 좌석 확보 실패`);
        this.updateState(phase === 'zone_failed' ? 'zone_failed' : (this.noConsecutiveSeen ? 'no_consecutive_seats' : 'seat_failed'));
        return;
      }
      await sleep(200);

      await this.dismissConflictPopup();
      this.updateState('selecting_ticket');
      const nextStepOk = await this.injectNextStepClicker();
      await sleep(300);

      if (nextStepOk) {
        const transitioned = await this.waitForStepTransition(8000);
        if (!transitioned) {

          const conflictDismissed = await this.dismissConflictPopup();
          if (conflictDismissed) {
            warn('FlowManager: 충돌 팝업으로 전환 실패 → 좌석 재선택 필요');

            this.updateState('selecting_seat');
            const reResult = await this.injectSeatSelector();
            if (reResult && reResult !== 'manual') {
              await sleep(200);
              await this.dismissConflictPopup();
              await this.injectNextStepClicker();
              await sleep(500);
            }
          } else {
            warn('FlowManager: 단계 전환 실패 → 다시 시도');
            await this.injectNextStepClicker();
            await sleep(500);
          }
        }
      }

      this.waitForPaymentStep();
    },

    parseZoneText(text) {
      let base = String(text == null ? '' : text);
      try { base = base.normalize('NFKC'); } catch (e) {}
      base = base.toUpperCase();
      const s = base
        .replace(/블록|블럭|섹션/g, '구역')
        .replace(/스탠딩/g, 'STANDING')
        .replace(/(^|[^A-Z])NO\.?\s*(?=\d)/g, '$1')
        .replace(/제\s*(?=\d)/g, '')
        .replace(/(\d)\s*번/g, '$1');

      let atoms = [];
      let gap = 2;
      const push = (t, k) => { atoms.push({ t, k, gap }); gap = 0; };
      const re = /(\s+)|(\d+)|([A-Z]+)|([가-힣]+)|[^\s\dA-Z가-힣]+/g;
      let m;
      while ((m = re.exec(s))) {
        if (m[1]) { gap = 2; continue; }
        if (m[2]) { push(m[2].replace(/^0+(?=\d)/, ''), 'D'); continue; }
        if (m[3]) { push(m[3], 'L'); continue; }
        if (!m[4]) { gap = Math.max(gap, 1); continue; }

        let h = m[4];
        const prev = atoms[atoms.length - 1];
        if (gap === 0 && prev && prev.k === 'D' && h.charAt(0) === '층') { push('층', 'H'); h = h.slice(1); }
        else if (gap === 0 && prev && h.charAt(0) === '석') { push('석', 'H'); h = h.slice(1); }
        if (h.length > 2 && h.slice(-2) === '구역') { push(h.slice(0, -2), 'H'); h = '구역'; }
        if (h) push(h, 'H');
      }

      atoms = atoms.filter((a, i) => !(a.k === 'L' && a.gap === 0 && /^(ST|ND|RD|TH)$/.test(a.t)
        && atoms[i - 1] && atoms[i - 1].k === 'D'));
      for (let i = 0; i + 1 < atoms.length; i++) {
        const a = atoms[i], b = atoms[i + 1];
        if (a.k === 'D' && b.k === 'H' && b.gap === 0 && !/^(층|석|구역|[가나다라마바사아자차카타파하])$/.test(b.t)) {
          a.t += b.t; a.k = 'H'; atoms.splice(i + 1, 1);
        }
      }

      for (let i = 0; i < atoms.length; i++) {
        const a = atoms[i], prev = atoms[i - 1];
        const afterNum = !!prev && prev.k === 'D';
        if (a.k === 'L') {
          if (/^(BLOCK|ZONE|SECTION|SEC)$/.test(a.t)) { a.t = '구역'; a.k = 'Z'; }
          else if (a.t === 'FLOOR') { if (afterNum) { a.t = '층'; a.k = 'F'; } else { a.t = '플로어'; a.k = 'H'; } }
          else if (a.t === 'F' && afterNum && a.gap === 0) { a.t = '층'; a.k = 'F'; }
        } else if (a.k === 'H') {
          if (a.t === '구역') a.k = 'Z';
          else if (a.t === '층' && afterNum) a.k = 'F';
          else if (a.t === '석' && prev && (prev.k === 'L' || prev.k === 'D')) a.k = (prev.k === 'D') ? 'C' : 'G';
        }
      }

      const used = atoms.map(() => false);
      const parts = [];
      const isId = (a) => !!a && (a.k === 'D' || (a.k === 'L' && a.t.length <= 2)
        || (a.k === 'H' && /^[가나다라마바사아자차카타파하]$/.test(a.t)));
      atoms.forEach((a, i) => {
        if (a.k === 'F') {
          used[i] = used[i - 1] = true;
          let floor = atoms[i - 1].t;
          const b = atoms[i - 2];
          if (b && !used[i - 2] && b.k === 'L' && b.t === 'B' && atoms[i - 1].gap === 0) {
            floor = 'B' + floor; used[i - 2] = true;
          }
          parts.push('F:' + floor);
        } else if (a.k === 'C') {
          used[i] = used[i - 1] = true;
        } else if (a.k === 'G' && !used[i - 1]) {
          used[i] = used[i - 1] = true;
          parts.push('G:' + atoms[i - 1].t);
        }
      });

      const takeRun = (from, step) => {
        const run = [];
        for (let j = from; j >= 0 && j < atoms.length && run.length < 3; j += step) {
          const link = step < 0 ? atoms[j + 1].gap : atoms[j].gap;
          if (used[j] || !isId(atoms[j]) || (run.length > 0 && link === 2)) break;
          run.push(j);
        }
        return step < 0 ? run.reverse() : run;
      };
      atoms.forEach((a, i) => {
        if (a.k !== 'Z' || used[i]) return;
        used[i] = true;
        let run = takeRun(i - 1, -1);
        if (!run.length) run = takeRun(i + 1, 1);
        run.forEach((j) => { used[j] = true; });
        parts.push(run.length ? 'Z:' + run.map((j) => atoms[j].t).join('·') : 'W:구역');
      });

      for (let i = 0; i < atoms.length; i++) {
        if (used[i]) continue;
        if (!isId(atoms[i])) { parts.push('W:' + atoms[i].t); continue; }
        const run = [atoms[i].t];
        while (run.length < 3 && i + 1 < atoms.length && !used[i + 1] && isId(atoms[i + 1]) && atoms[i + 1].gap < 2) {
          i++; run.push(atoms[i].t);
        }
        parts.push('I:' + run.join('·'));
      }

      const texts = atoms.map((a) => a.t);
      return {
        text: String(text == null ? '' : text).trim(),
        parts,
        key: texts.join(' '),
        flat: texts.join(''),
        raw: base.replace(/[^\dA-Z가-힣]+/g, ''),
        hasId: parts.some((p) => p[0] === 'Z' || p[0] === 'I'),
        plain: parts.every((p) => p[0] === 'W'),
      };
    },

    parseZoneKeywords(str) {
      return String(str || '').split(/[,，、]/)
        .map((s) => this.parseZoneText(s.trim()))
        .filter((k) => k.parts.length > 0);
    },

    zonePartIn(part, nameParts) {
      const kind = part.charAt(0), v = part.slice(2);
      let best = 0;
      for (const q of nameParts) {
        const qk = q.charAt(0), qv = q.slice(2);
        if (kind === 'Z' || kind === 'I') {
          if (qk !== 'Z' && qk !== 'I') continue;
          if (qv === v) return 2;
          if (qv.indexOf(v + '·') === 0) best = 1;
        } else if (kind === 'W' || kind === 'G') {
          if ((qk === 'W' || qk === 'G') && qv === v) return 2;
        } else if (qk === kind && qv === v) {
          return 2;
        }
      }
      return best;
    },

    zoneTextIncludes(hay, needle) {
      if (!needle) return false;
      const isDigit = (c) => c >= '0' && c <= '9';
      for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
        const cutHead = isDigit(needle.charAt(0)) && isDigit(hay.charAt(i - 1));
        const cutTail = isDigit(needle.charAt(needle.length - 1)) && isDigit(hay.charAt(i + needle.length));
        if (!cutHead && !cutTail) return true;
      }
      return false;
    },

    zoneKeywordScore(name, keyword) {
      const n = (name && name.parts) ? name : this.parseZoneText(name);
      const k = (keyword && keyword.parts) ? keyword : this.parseZoneText(keyword);
      if (!k.parts.length || !n.parts.length) return 0;
      if (n.key === k.key) return 3;
      let partial = false;
      const allFound = k.parts.every((p) => {
        const r = this.zonePartIn(p, n.parts);
        if (r === 1) partial = true;
        return r > 0;
      });
      if (allFound) return (k.hasId && !partial) ? 3 : 2;

      if (k.plain && k.flat.length >= 2
        && (this.zoneTextIncludes(n.flat, k.flat) || this.zoneTextIncludes(n.raw, k.raw))) return 1;
      return 0;
    },

    matchZoneKeywords(name, keywords) {
      if (!keywords || !keywords.length) return { index: -1, score: 0 };
      const n = this.parseZoneText(name);
      for (let k = 0; k < keywords.length; k++) {
        const score = this.zoneKeywordScore(n, keywords[k]);
        if (score > 0) return { index: k, score };
      }
      return { index: -1, score: 0 };
    },

    isExcludedZone(name, excludeKeywords) {
      if (!excludeKeywords || !excludeKeywords.length) return false;
      const n = this.parseZoneText(name);
      return excludeKeywords.some((k) => this.zoneKeywordScore(n, k) > 0);
    },

    zoneStageDistance(zone) {
      if (!zone) return undefined;
      return (typeof zone.stageDist === 'number') ? zone.stageDist : zone.stageY;
    },

    compareZoneOrder(a, b) {
      if (a.kw !== b.kw) return a.kw - b.kw;
      if (a.score !== b.score) return b.score - a.score;
      const da = this.zoneStageDistance(a.z), db = this.zoneStageDistance(b.z);
      if (da !== db) return da - db;
      return (b.z.remain || 0) - (a.z.remain || 0);
    },

    sortZonesByPreference(zones, keywords) {
      return zones
        .map((z) => {
          const m = this.matchZoneKeywords(z.name, keywords);
          return { z, kw: m.index < 0 ? 999 : m.index, score: m.score };
        })
        .sort((a, b) => this.compareZoneOrder(a, b))
        .map((d) => d.z);
    },

    preferredZoneKeywords() {
      return this.parseZoneKeywords(this.zoneKeywords).map((k) => k.text);
    },

    preferredZoneRank(name) {
      return this.matchZoneKeywords(name, this.parseZoneKeywords(this.zoneKeywords)).index;
    },

    async bookPreferredZoneAcrossGrades() {
      const keywords = this.parseZoneKeywords(this.zoneKeywords);
      const MAX_GRADES = 30;
      const grades = [];
      const tried = [];
      let surveyDone = false;
      let current = null;

      this.preferredZoneGrades = [];

      const rankOf = (z) => this.matchZoneKeywords(z.name, keywords).index;

      const surveyNext = async () => {
        if (surveyDone || grades.length >= MAX_GRADES) { surveyDone = true; return null; }
        this.updateState('selecting_grade');
        const g = await this.injectGradeSelector(tried);
        if (!g.success) { surveyDone = true; return null; }
        if (g.selectedIndex >= 0) tried.push(g.selectedIndex);
        await sleep(300);

        const zd = await this.waitAndCollectZones(4000);
        const zones = (zd && zd.zones) || [];
        const info = {
          index: g.selectedIndex,
          name: g.selectedName || ('index ' + g.selectedIndex),
          zones,
          ranks: zones.map(rankOf),
        };
        grades.push(info);
        current = info;

        const preferred = zones.filter((z, i) => info.ranks[i] >= 0);
        if (preferred.length && info.index >= 0) this.preferredZoneGrades.push(info.index);
        log(`우선 구역 탐색: "${info.name}" 등급 구역 ${zones.length}개 중 우선 구역 ${preferred.length}개`
          + (preferred.length ? ` (${preferred.map((z) => z.name).join(', ')})` : ''));
        return info;
      };

      const tryKeywordIn = async (info, k) => {
        let zones = info.zones;
        if (current !== info) {

          this.updateState('selecting_grade');
          const g = await this.injectGradeSelector([], info.index);
          if (!g.success) return false;
          current = info;
          await sleep(300);
          const zd = await this.waitAndCollectZones(4000);
          zones = (zd && zd.zones) || [];
        }
        const mine = zones.filter((z) => rankOf(z) === k);
        if (mine.length === 0) return false;

        this.updateState('selecting_zone');
        QueueMonitor.startAliveNotice(30000);
        try {
          return await this.scanZonesForSeats(mine);
        } finally {
          QueueMonitor.stopAliveNotice();
        }
      };

      for (let k = 0; k < keywords.length; k++) {

        for (let gi = 0; ; gi++) {
          if (!FlowHalt.ok()) return 'not_found';
          const info = grades[gi] || await surveyNext();
          if (!info) break;
          if (!info.ranks.includes(k)) continue;

          log(`우선 구역 ${k + 1}순위 "${keywords[k].text}" → "${info.name}" 등급에서 시도`);
          const r = await tryKeywordIn(info, k);
          if (r === 'seat_done') {
            this.updateState('seat_done');
            return 'seat_done';
          }
          if (r === 'manual') return 'manual';

          log(`"${info.name}" 등급의 "${keywords[k].text}" 에 남은 좌석 없음`);
          await this.dismissConflictPopup();
        }
        if (k + 1 < keywords.length) {
          log(`우선 구역 ${k + 1}순위 "${keywords[k].text}" 는 어느 등급에서도 잡지 못함 → ${k + 2}순위로`);
        }
      }
      return 'not_found';
    },

    async selectGradeWithPreferredZone() {
      const keywords = this.parseZoneKeywords(this.zoneKeywords);
      const tried = [];
      let best = null;
      let lastIndex = -1;

      for (let i = 0; i < 30; i++) {
        if (!FlowHalt.ok()) return false;
        const g = await this.injectGradeSelector(tried);
        if (!g.success) break;
        if (g.selectedIndex >= 0) tried.push(g.selectedIndex);
        lastIndex = g.selectedIndex;
        await sleep(300);
        const zd = await this.waitAndCollectZones(4000);
        const zones = (zd && zd.zones) || [];
        const ranks = zones.map((z) => this.matchZoneKeywords(z.name, keywords).index).filter((r) => r >= 0);
        if (ranks.length === 0) continue;
        const rank = Math.min(...ranks);
        if (!best || rank < best.rank) best = { index: g.selectedIndex, name: g.selectedName || String(g.selectedIndex), rank };
        if (rank === 0) break;
      }

      if (!best) return false;
      if (best.index !== lastIndex) {
        const g = await this.injectGradeSelector([], best.index);
        if (!g.success) return false;
        await sleep(300);
      }
      log(`좌석 대기: 우선 구역(${best.rank + 1}순위 "${keywords[best.rank].text}")이 있는 등급 "${best.name}" 선택`);
      return true;
    },

    async runZoneAndSeatPhase() {
      this.updateState('selecting_zone');
      QueueMonitor.startAliveNotice(30000);

      const trySeats = async () => {
        this.updateState('selecting_seat');
        let seatResult = null;
        for (let seatTry = 0; seatTry < 5; seatTry++) {
          if (seatTry > 0) {
            await this.dismissConflictPopup();
            await sleep(seatTry <= 2 ? 200 : 500);
          }
          seatResult = await this.injectSeatSelector();
          if (seatResult && seatResult !== 'manual') {
            await sleep(100);
            await this.dismissConflictPopup();
            break;
          }
          if (this.lastSeatFailure === 'no_consecutive') break;
        }
        return seatResult;
      };

      try {

        if (this.skipZoneSelection) {
          log('FlowManager: 구역 선택 건너뛰기 (skipZoneSelection=true)');
          this.updateState('zone_skipped');
          await this.waitForSeatsSmartLoad(8000);

          const seatResult = await trySeats();
          if (seatResult === 'manual') return 'manual';
          if (!seatResult) {
            warn('FlowManager: 좌석 선택 실패 (구역 스킵 모드)');
            return 'seat_failed';
          }
          this.updateState('seat_done');
          return 'seat_done';
        }

        const zonesData = await this.waitAndCollectZones(10000);
        const hasZones = zonesData && zonesData.zones && zonesData.zones.length > 0;

        if (hasZones) {

          let scanResult = false;
          for (let retry = 0; retry < this.zoneRetryCount; retry++) {
            if (retry > 0) {
              log(`FlowManager: 구역 재스캔 ${retry + 1}/${this.zoneRetryCount}`);
              await sleep(1000);
              const freshZones = await this.waitAndCollectZones(5000);
              if (freshZones && freshZones.zones && freshZones.zones.length > 0) {
                scanResult = await this.scanZonesForSeats(freshZones.zones, { skipPreferred: this.preferredExhausted });
              }
            } else {
              scanResult = await this.scanZonesForSeats(zonesData.zones, { skipPreferred: this.preferredExhausted });
            }
            if (scanResult) break;
          }

          if (scanResult === 'manual') return 'manual';
          if (scanResult !== 'seat_done') {
            warn(`FlowManager: 구역 탐색 + 좌석 선택 실패 (재시도 ${this.zoneRetryCount}회 완료)`);
            return 'seat_failed';
          }
          this.updateState('seat_done');
          return 'seat_done';
        }

        const zoneResult = await this.injectZoneSelector();
        if (zoneResult === 'skipped') {
          log('FlowManager: 구역 선택 스킵 (구역 요소 없음)');
          this.updateState('zone_skipped');
        } else if (!zoneResult) {

          warn('FlowManager: 구역 선택 실패 (구역 없음)');
          return 'zone_failed';
        } else {
          this.updateState('zone_done');
          await this.waitForSeatsSmartLoad(5000);
        }

        const seatResult = await trySeats();
        if (seatResult === 'manual') return 'manual';
        if (!seatResult) {
          warn('FlowManager: 좌석 선택 실패');
          return 'seat_failed';
        }
        this.updateState('seat_done');
        return 'seat_done';
      } finally {
        QueueMonitor.stopAliveNotice();
      }
    },

    waitForCaptchaSolved() {
      return new Promise((resolve) => {
        const timeout = 60000;
        const interval = 300;
        const start = Date.now();
        let certExisted = false;
        let ocrTriggered = false;

        const check = () => {
          const certification = document.getElementById('certification');
          const isVisible = isElementVisible(certification);

          if (isVisible) {
            certExisted = true;

            if (!ocrInProgress && !ocrTriggered) {
              ocrTriggered = true;
              log('FlowManager: CAPTCHA 보임 → OCR 트리거');
              performOCR().then(() => {

                ocrTriggered = false;
              });
            }

            if (!ocrInProgress && ocrTriggered) {

              ocrTriggered = false;
            }
          }

          if (!isVisible && certExisted) {
            log('waitForCaptchaSolved: #certification 숨겨짐 → 인증 완료');
            resolve(true);
            return;
          }

          if (!certification && !certExisted) {
            const oneStopFrame = document.getElementById('oneStopFrame');
            if (oneStopFrame) {
              log('waitForCaptchaSolved: CAPTCHA 없음 (oneStopFrame 존재) → 스킵');
              resolve(true);
              return;
            }
          }

          if (Date.now() - start > timeout) {
            warn('waitForCaptchaSolved: 타임아웃 60초');
            resolve(false);
            return;
          }
          setTimeout(check, interval);
        };

        setTimeout(check, 500);
      });
    },

    async waitAndCollectZones(timeout = 10000) {
      const start = Date.now();

      let domChanged = false;
      let observer = null;
      try {
        const iframe = document.getElementById('oneStopFrame');
        if (iframe && iframe.contentDocument) {
          observer = new MutationObserver(() => { domChanged = true; });
          observer.observe(iframe.contentDocument.body || iframe.contentDocument, {
            childList: true, subtree: true,
          });
        }
      } catch (e) {}

      while (Date.now() - start < timeout) {

        const result = await execMainWorld('collectAllZones', [false]);
        if (result && result.zones && result.zones.length > 0) {
          if (observer) observer.disconnect();
          log(`구역 리스트 수집 완료: ${result.zones.length}개 (${Date.now() - start}ms)`
            + (result.stage && result.stage.found ? ` · 무대 표시 기준 거리순 (${result.stage.source})` : ''));
          return result;
        }

        await sleep(domChanged ? 100 : 200);
        domChanged = false;
      }

      if (observer) observer.disconnect();

      const last = await execMainWorld('collectAllZones', [true]);
      if (last && last.zones && last.zones.length > 0) {
        warn(`구역 목록이 새로 그려지지 않음 → 기존 목록 사용 (${last.zones.length}개)`);
        return last;
      }

      warn(`구역 리스트 수집 타임아웃 (${timeout}ms)`);
      return null;
    },

    async scanZonesForSeats(zones, opts) {
      opts = opts || {};

      if (opts.skipPreferred && this.preferredZoneKeywords().length > 0) {
        const before = zones.length;
        zones = zones.filter((z) => this.preferredZoneRank(z.name) < 0);
        if (zones.length < before) log(`이미 확인한 우선 구역 ${before - zones.length}개 제외`);
        if (zones.length === 0) return false;
      }

      const excludeKeywords = this.parseZoneKeywords(this.excludeZones);
      if (excludeKeywords.length > 0) {
        const beforeCount = zones.length;
        zones = zones.filter((z) => !this.isExcludedZone(z.name, excludeKeywords));
        if (zones.length < beforeCount) {
          log(`제외 구역 필터: ${beforeCount} → ${zones.length}개 (키워드: ${excludeKeywords.map((k) => k.text).join(',')})`);
        }
      }

      let available = zones.filter(z => z.remain !== 0);
      const skippedCount = zones.length - available.length;
      if (skippedCount > 0) {
        log(`매진 구역 ${skippedCount}개 스킵`);
      }
      if (available.length === 0) {
        warn('모든 구역 매진 → 전체 구역 재시도 (제외 구역 포함)');
        available = zones;
      }

      available = this.sortZonesByPreference(available, this.parseZoneKeywords(this.zoneKeywords));

      log(`구역 탐색 순서 (${available.length}개): ${available.map(z => z.name + (z.remain >= 0 ? '(' + z.remain + '석)' : '') + (z.isStanding ? '[Standing]' : '')).join(' \u2192 ')}`);

      let consecutiveFailures = 0;

      for (let i = 0; i < available.length; i++) {
        if (!FlowHalt.ok()) return false;
        const zone = available[i];
        log(`구역 시도 ${i + 1}/${available.length}: "${zone.name}"`);
        this.updateState('selecting_zone');

        const selectResult = await execMainWorld('selectZoneByIndex', [zone.index]);
        if (!selectResult || !selectResult.success) {
          log(`구역 "${zone.name}" 선택 실패 → 다음`);
          consecutiveFailures++;

          if (consecutiveFailures >= 3) {
            warn('FlowManager: 3개 구역 연속 선택 실패 → 구역 리스트 갱신 필요');
          }
          continue;
        }
        consecutiveFailures = 0;

        const seatInfo = await this.waitForSeatsSmartLoad(5000);

        if (seatInfo.available > 0) {
          log(`구역 "${zone.name}" 가용 좌석 ${seatInfo.available}석 발견 → 좌석 선택 시도`);
          this.updateState('zone_done');

          this.updateState('selecting_seat');
          let seatResult = null;
          for (let seatTry = 0; seatTry < 5; seatTry++) {
            if (seatTry > 0) {
              await this.dismissConflictPopup();
              await sleep(seatTry <= 2 ? 200 : 500);
            }
            seatResult = await this.injectSeatSelector();
            if (seatResult && seatResult !== 'manual') {
              await sleep(100);
              await this.dismissConflictPopup();
              break;
            }
            if (this.lastSeatFailure === 'no_consecutive') break;
          }

          if (seatResult === 'manual') {
            log(`구역 "${zone.name}" 비지정석(Standing) → 수동 처리`);
            return 'manual';
          }
          if (seatResult) {
            log(`구역 "${zone.name}" 좌석 선택 성공!`);
            return 'seat_done';
          }

          if (this.lastSeatFailure === 'no_consecutive') {
            log(`구역 "${zone.name}" 에 붙은 자리 ${this.seatCount}석 없음 → 다음 구역 시도`);
            this.updateState('no_consecutive');
          } else {
            warn(`구역 "${zone.name}" 좌석 선택 실패 (5회) → 다음 구역 시도`);
          }
          continue;
        }

        if (seatInfo.total > 0) {
          log(`구역 "${zone.name}" 좌석 ${seatInfo.total}석 모두 매진 → 다음`);
        } else {
          log(`구역 "${zone.name}" 좌석맵 로딩 실패 (3초 내 0석) → 다음`);
        }
      }

      return false;
    },

    async waitForSeatsSmartLoad(timeout = 3000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        const info = await execMainWorld('countSeats');
        if (info && typeof info === 'object') {
          if (info.available > 0) return info;
          if (info.total > 0) return info;
        } else if (typeof info === 'number' && info > 0) {
          return { available: info, total: info };
        }
        await sleep(150);
      }
      return { available: 0, total: 0 };
    },

    async injectGradeSelector(exclude, forceIndex) {
      exclude = exclude || [];

      if (forceIndex != null && forceIndex >= 0) {
        const result = await execMainWorld('selectGrade', [forceIndex]);
        return {
          success: !!(result && result.success),
          selectedIndex: forceIndex,
          selectedName: (result && result.selectedName) || '',
          exhausted: false,
          allSoldOut: false,
          gradeCount: 0,
        };
      }

      if (this.gradeMode === 'index' && exclude.length === 0) {
        const result = await execMainWorld('selectGrade', [this.gradeIndex]);
        return {
          success: !!(result && result.success),
          selectedIndex: this.gradeIndex,
          selectedName: '',
          exhausted: false,
          allSoldOut: false,
          gradeCount: 0,
        };
      }

      const options = {
        mode: this.gradeMode,
        keywords: this.gradeKeywords.split(',').map(s => s.trim()).filter(Boolean),
        priceOrder: this.gradePriceOrder,
        fallbackIndex: this.gradeIndex,
        exclude,
      };
      const result = await execMainWorld('smartSelectGrade', [options]);

      if (result && result.success) {
        log(`등급 선택 완료: "${result.selectedName}" (index=${result.selectedIndex})`);
      } else if (result && result.exhausted) {
        warn('더 시도할 하위 등급이 없습니다');
      } else if (result && result.allSoldOut) {
        warn('모든 등급이 매진입니다');
      }

      return {
        success: !!(result && result.success),
        selectedIndex: result ? result.selectedIndex : -1,
        selectedName: result ? (result.selectedName || '') : '',
        exhausted: !!(result && result.exhausted),
        allSoldOut: !!(result && result.allSoldOut),
        gradeCount: (result && result.grades) ? result.grades.length : 0,
      };
    },

    async injectZoneSelector() {
      const options = {
        keywords: this.zoneKeywords.split(',').map(s => s.trim()).filter(Boolean),
      };
      const result = await execMainWorld('selectZone', [options]);
      if (!result) return false;
      if (result.skipped) return 'skipped';
      if (result.success) {
        log(`구역 선택 완료: "${result.selectedName}"`);
      }
      return result.success;
    },

    async injectSeatSelector() {
      const options = {
        seatCount: this.seatCount,
        preferConsecutive: this.preferConsecutive,
        seatPosition: this.seatPosition,
        preferredRows: this.preferredRows,
        targetSeats: this.targetSeats,
        edgeTrimPercent: this.edgeTrimPercent,
      };
      const result = await execMainWorld('selectSeat', [options]);
      this.lastSeatFailure = '';
      if (!result) return false;
      if (result.noConsecutive) {

        this.lastSeatFailure = result.conflictCount > 0 ? 'conflict' : 'no_consecutive';
        this.noConsecutiveSeen = true;
        log(`붙은 자리 ${this.seatCount}석 없음` + (result.conflictCount > 0 ? ` (충돌 ${result.conflictCount}회)` : '') + ' → 떨어진 자리는 잡지 않음');
        return false;
      }
      if (result.manual) return 'manual';
      if (result.standing) {
        log('비지정석(Standing) 매수 설정 완료');
      } else if (result.consecutive) {
        log(`연석 선택 성공: ${JSON.stringify(result.selectedSeats)}`);
      }

      if (result.conflictCount > 0) {
        log(`⚠️ 좌석 충돌 ${result.conflictCount}회 발생 (자동 재시도 완료)`);
      }

      if (result.success) return result;
      return false;
    },

    async dismissConflictPopup() {
      const result = await execMainWorld('dismissConflictPopup');
      if (result && result.found) {
        log(`⚠️ 충돌 팝업 감지 및 닫기: "${result.message}"`);
        return true;
      }
      return false;
    },

    async checkSeatState() {
      return await execMainWorld('checkSeatState');
    },

    async injectNextStepClicker() {
      const result = await execMainWorld('clickNextStep');
      if (result && result.success) {
        log(`다음 단계 이동: ${result.method}`);
        return true;
      }

      return !!result;
    },

    async waitForStepTransition(timeout = 8000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          const iframe = document.getElementById('oneStopFrame');
          if (iframe) {

            if (iframe.src && (iframe.src.includes('stepTicket') || iframe.src.includes('payment'))) {
              log('FlowManager: stepTicket/payment 전환 감지');
              return true;
            }

            if (iframe.contentDocument) {
              const doc = iframe.contentDocument;

              if (doc.querySelector('.ticket_type, .delivery_area, #ticketTypeForm, [class*="ticketType"]')) {
                log('FlowManager: 매수/배송 UI 감지');
                return true;
              }

              const stepField = doc.querySelector('input[name="rsrvStep"]');
              if (stepField && stepField.value && stepField.value !== 'block') {
                log('FlowManager: rsrvStep=' + stepField.value + ' 전환 감지');
                return true;
              }
            }
          }
        } catch (e) {}
        await sleep(300);
      }
      return false;
    },

    showEntryCompleteIndicator() {
      try {
        const iframe = document.getElementById('oneStopFrame');
        const container = (iframe && iframe.parentElement) ? iframe.parentElement : document.body;
        const banner = document.createElement('div');
        banner.style.cssText = 'position:fixed; top:12px; left:50%; transform:translateX(-50%); box-sizing:border-box; max-width:calc(100vw - 24px); width:max-content; padding:12px 18px 12px 34px; border-radius:16px; background:radial-gradient(circle at 18px 50%, #03b26c 4px, transparent 4.5px), #333d4b; color:#fff; font:600 15px/22.5px -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",Pretendard,"Noto Sans KR","Malgun Gothic",sans-serif; text-align:center; z-index:99999; box-shadow:0 8px 24px rgba(0,0,0,.2); pointer-events:none;';
        banner.textContent = '들어왔어요. 이제 직접 좌석을 골라 주세요';
        container.insertBefore(banner, container.firstChild);
      } catch (e) {
        warn('진입 완료 배너 표시 실패:', e);
      }
    },

    updateSnipeState(state, attempt) {
      this.currentState = state;
      chrome.runtime.sendMessage({
        action: 'flow-status-update',
        state: state,
        attempt: attempt,
        timestamp: Date.now(),
      }).catch(() => {});
      log(`Flow: ${state} (#${attempt})`);
    },

    async executeSeatSnipe() {
      this.updateState('selecting_zone');
      QueueMonitor.startAliveNotice(30000);

      const zonesData = await this.waitAndCollectZones(10000);
      const hasZones = zonesData && zonesData.zones && zonesData.zones.length > 0;

      let targetZoneIdx = -1;
      let targetZoneName = '';

      if (hasZones) {

        const excludeKws = this.parseZoneKeywords(this.excludeZones);
        const candidates = this.sortZonesByPreference(
          zonesData.zones.filter((z) => !this.isExcludedZone(z.name, excludeKws)),
          this.parseZoneKeywords(this.zoneKeywords));

        if (candidates.length > 0) {
          targetZoneIdx = candidates[0].index;
          targetZoneName = candidates[0].name;
          log(`좌석 대기: 타겟 구역 "${targetZoneName}" (idx=${targetZoneIdx})`);
        }
      } else if (this.skipZoneSelection) {
        log('좌석 대기: 구역 없음 (skipZoneSelection) → 직접 좌석맵 새로고침');
      } else {
        log('좌석 대기: 구역 리스트 없음 → 현재 좌석맵에서 대기');
      }

      if (targetZoneIdx >= 0) {
        await execMainWorld('selectZoneByIndex', [targetZoneIdx]);
        await sleep(1500);
      }

      let attempt = 0;
      while (!this.snipeStopped && FlowHalt.ok()) {
        attempt++;
        this.updateSnipeState('snipe_refreshing', attempt);

        if (attempt > 1 && targetZoneIdx >= 0) {
          await execMainWorld('selectZoneByIndex', [targetZoneIdx]);
        }

        const seatInfo = await this.waitForSeatsSmartLoad(5000);

        if (seatInfo && seatInfo.available > 0) {
          log(`좌석 대기 #${attempt}: 가용 ${seatInfo.available}석 발견!`);
          this.updateSnipeState('snipe_found', attempt);

          this.updateState('selecting_seat');
          let seatResult = null;
          for (let seatTry = 0; seatTry < 5; seatTry++) {
            if (seatTry > 0) {
              await this.dismissConflictPopup();
              await sleep(200);
            }
            seatResult = await this.injectSeatSelector();
            if (seatResult && seatResult !== 'manual') {
              await sleep(100);
              await this.dismissConflictPopup();
              break;
            }
            if (this.lastSeatFailure === 'no_consecutive') break;
          }

          if (seatResult && seatResult !== 'manual') {

            log(`좌석 대기 성공! (${attempt}회차)`);
            this.updateState('seat_done');
            QueueMonitor.stopAliveNotice();
            this.playAlertSound();

            await this.dismissConflictPopup();
            this.updateState('selecting_ticket');
            const nextStepOk = await this.injectNextStepClicker();
            await sleep(300);
            if (nextStepOk) {
              await this.waitForStepTransition(8000);
            }
            this.waitForPaymentStep();
            return;
          }

          log(`좌석 대기 #${attempt}: 좌석 선택 실패 → 재시도`);
        } else {
          if (attempt <= 5 || attempt % 10 === 0) {
            log(`좌석 대기 #${attempt}: 가용좌석 없음 (total=${seatInfo?.total || 0})`);
          }
        }

        if (attempt % 10 === 0) {
          await execMainWorld('aliveNotice');
        }

        await sleep(this.snipeInterval);
      }

      this.updateState('snipe_stopped');
      QueueMonitor.stopAliveNotice();
      log('좌석 대기 중지됨');
    },

    waitForPaymentStep() {
      const checkInterval = 500;
      const maxWait = 30000;
      const start = Date.now();

      const check = () => {
        if (Date.now() - start > maxWait) {
          this.updateState('ready_to_pay');
          this.playAlertSound();
          this.showPaymentIndicator();
          return;
        }

        let isPayment = false;
        try {
          const iframe = document.getElementById('oneStopFrame');
          if (iframe && iframe.contentDocument) {
            const doc = iframe.contentDocument;

            const stepField = doc.querySelector('input[name="rsrvStep"], input[id*="rsrvStep"]');
            if (stepField && (stepField.value === 'pay' || stepField.value === 'payment')) {
              isPayment = true;
            }

            if (doc.querySelector('.payment_area, .pay_area, #paymentForm, [class*="payment"]')) {
              isPayment = true;
            }
          }

          if (iframe && iframe.src && (iframe.src.includes('payment') || iframe.src.includes('pay'))) {
            isPayment = true;
          }
        } catch (e) {}

        if (isPayment) {

          if (this.autoPayment && this.depositBank) {
            log('FlowManager: 결제 단계 감지 → 자동결제 시작 (무통장입금)');
            this.executeAutoPayment();
            return;
          }

          this.updateState('ready_to_pay');
          this.playAlertSound();
          this.showPaymentIndicator();
          return;
        }

        setTimeout(() => check(), checkInterval);
      };
      check();
    },

    playAlertSound() {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const beep = (freq, start, dur) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.type = 'sine'; o.frequency.value = freq;
          g.gain.setValueAtTime(0.4, start);
          g.gain.exponentialRampToValueAtTime(0.01, start + dur);
          o.start(start); o.stop(start + dur);
        };
        const t = ctx.currentTime;
        beep(880, t, 0.15);
        beep(1100, t + 0.2, 0.15);
        beep(1320, t + 0.4, 0.15);
        beep(1540, t + 0.6, 0.3);
      } catch (e) {}
    },

    showPaymentIndicator() {
      const existing = document.getElementById('melon-flow-payment');
      if (existing) existing.remove();

      const div = document.createElement('div');
      div.id = 'melon-flow-payment';
      div.innerHTML = `
        <div style="
          position: fixed; top: 0; left: 0; right: 0; z-index: 999999;
          background: #3182f6;
          color: #fff; padding: 16px 24px;
          font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', Pretendard, 'Noto Sans KR', 'Malgun Gothic', sans-serif;
          font-size: 17px; line-height: 25.5px; font-weight: 600;
          text-align: center;
        ">
          결제 직전이에요. 자동 진행은 멈췄어요. 직접 결제해 주세요
        </div>
        <style>
          @keyframes mtPayPulse {
            0%,100% { opacity: 1; }
            50% { opacity: 0.8; }
          }
        </style>
      `;
      document.body.appendChild(div);
      log('FlowManager: 결제 직전 STOP - 자동화 완전 정지');
    },

    async executeAutoPayment() {
      try {

        this.updateState('selecting_payment');
        log('자동결제: 결제 페이지 로딩 대기 (1초)...');
        await sleep(1000);

        log('자동결제: 무통장입금 선택 중...');
        const payResult = await execMainWorld('selectPayment');
        if (!payResult || !payResult.success) {
          warn('자동결제: 무통장입금 선택 실패 → 수동 결제 전환');
          warn('사유: ' + (payResult ? payResult.reason : 'MAIN world 실행 실패'));
          this.updateState('ready_to_pay');
          this.playAlertSound();
          this.showPaymentIndicator();
          return;
        }
        log('자동결제: 무통장입금 선택 완료 (' + payResult.method + ')');
        await sleep(800);

        this.updateState('filling_payment');
        log('자동결제: 결제 정보 입력 중 (은행=' + this.depositBank + ', 소득공제=' + this.taxDeduction + ')');
        const fillResult = await execMainWorld('fillPayment', [{
          depositBank: this.depositBank,
          taxDeduction: this.taxDeduction,
          phoneOption: this.phoneOption,
          customPhone: this.customPhone,
        }]);
        if (fillResult) {
          log('자동결제: 입력 결과 - 은행=' + fillResult.bankSet + ', 소득공제=' + fillResult.taxSet + ', 연락처=' + fillResult.phoneSet);
          if (!fillResult.bankSet && this.depositBank) {
            warn('자동결제: ⚠️ 입금은행 선택 실패 - 수동 확인 필요');
          }
        }
        await sleep(500);

        this.updateState('confirming_payment');
        log('자동결제: 약관 동의 + 결제 진행 중...');
        const submitResult = await execMainWorld('agreeAndPay');
        if (!submitResult || !submitResult.success) {
          warn('자동결제: 결제 버튼 클릭 실패 → 수동 결제 전환');
          warn('사유: ' + (submitResult ? submitResult.reason : 'MAIN world 실행 실패'));
          this.updateState('ready_to_pay');
          this.playAlertSound();
          this.showPaymentIndicator();
          return;
        }

        log('자동결제: ✅ 무통장입금 결제 완료! (' + submitResult.method + ')');
        this.updateState('payment_submitted');
        this.playSuccessSound();
        this.showPaymentCompleteIndicator();

      } catch (e) {
        warn('자동결제 오류: ' + e.message + ' → 수동 결제 전환');
        this.updateState('ready_to_pay');
        this.playAlertSound();
        this.showPaymentIndicator();
      }
    },

    playSuccessSound() {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const beep = (freq, start, dur) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.connect(g); g.connect(ctx.destination);
          o.type = 'sine'; o.frequency.value = freq;
          g.gain.setValueAtTime(0.4, start);
          g.gain.exponentialRampToValueAtTime(0.01, start + dur);
          o.start(start); o.stop(start + dur);
        };
        const t = ctx.currentTime;

        beep(523, t, 0.12);
        beep(659, t + 0.15, 0.12);
        beep(784, t + 0.3, 0.12);
        beep(1047, t + 0.45, 0.3);
      } catch (e) {}
    },

    showPaymentCompleteIndicator() {
      const existing = document.getElementById('melon-flow-payment');
      if (existing) existing.remove();

      const div = document.createElement('div');
      div.id = 'melon-flow-payment';
      div.innerHTML = `
        <div style="
          position: fixed; top: 0; left: 0; right: 0; z-index: 999999;
          background: #333d4b;
          color: #fff; padding: 16px 24px;
          font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', Pretendard, 'Noto Sans KR', 'Malgun Gothic', sans-serif;
          font-size: 17px; line-height: 25.5px; font-weight: 600;
          text-align: center;
        ">
          무통장입금으로 결제했어요. 입금 기한 안에 입금해 주세요
        </div>
      `;
      document.body.appendChild(div);
    },
  };

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function init() {
    log('Content script 초기화 시작...');

    clearMProtectData();

    const { settings, auth } = await chrome.storage.local.get(['settings', 'auth']);
    if (!TMGate.ok(auth)) {
      warn('로그인이 필요해요. 팝업에서 로그인하면 자동 진행이 켜져요');
      return;
    }
    log(`설정: ocrEnabled=${settings?.ocrEnabled}, autoFlowEnabled=${settings?.autoFlowEnabled}, gradeMode=${settings?.gradeMode}`);

    const captchaElements = getCaptchaElements();
    const cert = document.getElementById('certification');
    log(`CAPTCHA 요소: img=${!!captchaElements.img}, input=${!!captchaElements.input}, btn=${!!captchaElements.submitBtn}, cert=${!!cert}, certVisible=${cert ? isElementVisible(cert) : 'N/A'}`);

    if (settings && settings.ocrEnabled && captchaElements.img && captchaElements.input) {
      if (cert && isElementVisible(cert)) {
        log('페이지 로드 시 CAPTCHA 이미 표시됨 → OCR 즉시 실행');
        const { img } = captchaElements;
        if (img && !img.complete) {
          img.addEventListener('load', () => setTimeout(performOCR, 300), { once: true });
        } else {
          setTimeout(performOCR, 500);
        }
      } else {
        log('CAPTCHA 요소 있지만 숨김 상태 → watchForCaptchaFailure가 감시할 예정');
      }
    } else if (settings && !settings.ocrEnabled) {
      warn('⚠️ OCR 비활성 상태! 팝업에서 "CAPTCHA 자동인식" 토글을 켜주세요');
    }

    watchForCaptchaFailure();

    await FlowManager.init();
  }

  init();

  if (window.RD) {
    window.__melonHealth = function () {
      const lms = [];
      if (document.getElementById('oneStopFrame')) lms.push({ name: '예매 iframe', sel: '#oneStopFrame' });
      if (document.getElementById('captchaImg')) lms.push({ name: '보안문자 이미지', sel: '#captchaImg' });
      if (document.getElementById('sForm')) lms.push({ name: '상품 폼', sel: '#sForm' });
      if (!lms.length) lms.push({ name: '상품 폼', sel: '#sForm', optional: true });
      const res = RD.watch('멜론', lms, {});
      console.log('[멜론] 화면 점검:', res.ok ? '정상' : '빠진 것 → ' + res.missing.join(', '));
      return res;
    };
  }

  log('Content script v3.4 로드됨 (멀티 엔진 OCR + 음성 캡챠 폴백 + 좌석 품질 랭킹 + 구역 재시도)');
})();
