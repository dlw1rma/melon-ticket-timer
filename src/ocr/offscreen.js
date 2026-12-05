

let worker = null;
let initializing = false;

async function initTesseract() {
  if (worker) return worker;
  if (initializing) {
    let waited = 0;
    while (initializing && waited < 30000) {
      await new Promise((r) => setTimeout(r, 100));
      waited += 100;
    }
    if (worker) return worker;
    initializing = false;
  }

  initializing = true;
  console.log('[OCR] Tesseract 초기화 시작...');

  try {

    const workerPath = chrome.runtime.getURL('lib/tesseract/worker-wrapper.js');
    const corePath = chrome.runtime.getURL('lib/tesseract/tesseract-core-simd-lstm.wasm.js');
    const langPath = chrome.runtime.getURL('lib/tesseract/');

    console.log('[OCR] 경로:', { workerPath, corePath, langPath });

    worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      langPath,
      workerBlobURL: false,
      gzip: false,
    });

    await worker.setParameters({
      tessedit_pageseg_mode: '8',
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    });

    console.log('[OCR] Tesseract 초기화 완료! (eng, PSM 8)');
  } catch (err) {
    console.error('[OCR] Tesseract 초기화 실패:', err.message, err.stack);
    worker = null;
    throw err;
  } finally {
    initializing = false;
  }

  return worker;
}

async function runOCR(imageData, mode = 'captcha', multiCandidate = false) {
  console.log('[OCR] runOCR 시작, mode:', mode, ', multi:', multiCandidate);

  const w = await initTesseract();
  if (!w) throw new Error('Tesseract worker 초기화 실패');

  var candidates = [];

  try {
    const rawResult = await w.recognize(imageData);
    const rawText = rawResult.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const rawConf = rawResult.data.confidence;
    console.log(`[OCR] 원본: "${rawText}" (${rawConf}%)`);
    if (rawText.length >= 3 && rawText.length <= 8) {
      candidates.push({ text: rawText, confidence: rawConf, strategy: 'raw' });
    }
  } catch (e) {
    console.warn('[OCR] 원본 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'general');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 일반전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'general' });
    }
  } catch (e) {
    console.warn('[OCR] 일반전처리 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'captcha');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 캡챠전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'captcha' });
    }
  } catch (e) {
    console.warn('[OCR] 캡챠전처리 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'adaptive');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 적응형전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'adaptive' });
    }
  } catch (e) {
    console.warn('[OCR] 적응형전처리 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'captcha_soft');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 소프트전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'captcha_soft' });
    }
  } catch (e) {
    console.warn('[OCR] 소프트전처리 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'captcha_hard');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 하드전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'captcha_hard' });
    }
  } catch (e) {
    console.warn('[OCR] 하드전처리 실패:', e.message);
  }

  try {
    const processed = await Preprocess.process(imageData, 'captcha_invert');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 반전전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'captcha_invert' });
    }
  } catch (e) {
    console.warn('[OCR] 반전전처리 실패:', e.message);
  }

  for (const [mode, label] of [
    ['captcha_tl_fill', '티켓링크(구멍채움)'],
    ['captcha_tl', '티켓링크'],
    ['captcha_white_adapt2', '흰글자(적응B)'],
    ['captcha_white_adapt', '흰글자(적응A)'],
  ]) {
    try {
      const processed = await Preprocess.process(imageData, mode);
      const result = await w.recognize(processed);
      const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const conf = result.data.confidence;
      console.log(`[OCR] ${label}: "${text}" (${conf}%)`);
      if (text.length >= 3 && text.length <= 8) {
        candidates.push({ text, confidence: conf, strategy: mode });
      }
    } catch (e) {
      console.warn(`[OCR] ${label} 실패:`, e.message);
    }
  }

  try {
    const processed = await Preprocess.process(imageData, 'captcha_morph');
    const result = await w.recognize(processed);
    const text = result.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = result.data.confidence;
    console.log(`[OCR] 모폴로지전처리: "${text}" (${conf}%)`);
    if (text.length >= 3 && text.length <= 8) {
      candidates.push({ text, confidence: conf, strategy: 'captcha_morph' });
    }
  } catch (e) {
    console.warn('[OCR] 모폴로지전처리 실패:', e.message);
  }

  try {
    await w.setParameters({ tessedit_pageseg_mode: '7' });

    try {
      var rawResult7 = await w.recognize(imageData);
      var text7 = rawResult7.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      var conf7 = rawResult7.data.confidence;
      console.log(`[OCR] PSM7+원본: "${text7}" (${conf7}%)`);
      if (text7.length >= 3 && text7.length <= 8) {
        candidates.push({ text: text7, confidence: conf7, strategy: 'psm7_raw' });
      }
    } catch (e) {
      console.warn('[OCR] PSM7+원본 실패:', e.message);
    }

    try {
      var processed7c = await Preprocess.process(imageData, 'captcha');
      var result7c = await w.recognize(processed7c);
      var text7c = result7c.data.text.trim().replace(/\s/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      var conf7c = result7c.data.confidence;
      console.log(`[OCR] PSM7+캡챠: "${text7c}" (${conf7c}%)`);
      if (text7c.length >= 3 && text7c.length <= 8) {
        candidates.push({ text: text7c, confidence: conf7c, strategy: 'psm7_captcha' });
      }
    } catch (e) {
      console.warn('[OCR] PSM7+캡챠 실패:', e.message);
    }

    await w.setParameters({ tessedit_pageseg_mode: '8' });
  } catch (e) {
    console.warn('[OCR] PSM7 전략 실패:', e.message);
    try { await w.setParameters({ tessedit_pageseg_mode: '8' }); } catch (_) {}
  }

  var textCounts = {};
  for (var ci = 0; ci < candidates.length; ci++) {
    textCounts[candidates[ci].text] = (textCounts[candidates[ci].text] || 0) + 1;
  }
  for (var ci = 0; ci < candidates.length; ci++) {
    var cnt = textCounts[candidates[ci].text];
    if (cnt >= 3) {
      candidates[ci].confidence = Math.min(100, candidates[ci].confidence * 1.5);
      candidates[ci].strategy += '+consensus3';
    } else if (cnt >= 2) {
      candidates[ci].confidence = Math.min(100, candidates[ci].confidence * 1.3);
      candidates[ci].strategy += '+consensus2';
    }
  }

  for (var ci = 0; ci < candidates.length; ci++) {
    var cLen = candidates[ci].text.length;
    if (cLen >= 4 && cLen <= 6) {
      candidates[ci].confidence = Math.min(100, candidates[ci].confidence * 1.1);
    }
  }

  var substitutions = generateSubstitutions(candidates);
  candidates = candidates.concat(substitutions);

  var seen = {};
  candidates = candidates.filter(function(c) {
    if (seen[c.text]) return false;
    seen[c.text] = true;
    return true;
  });

  candidates.sort(function(a, b) { return b.confidence - a.confidence; });

  console.log(`[OCR] 총 후보 ${candidates.length}개: ${candidates.map(function(c) { return c.text + '(' + Math.round(c.confidence) + '%)'; }).join(', ')}`);

  if (multiCandidate) {
    return { candidates: candidates, best: candidates[0] || { text: '', confidence: 0 } };
  }

  return candidates[0] || { text: '', confidence: 0 };
}

function generateSubstitutions(candidates) {
  var subs = [];

  var rules = [

    ['0', 'O'], ['O', '0'], ['0', 'D'], ['D', '0'], ['0', 'Q'], ['Q', '0'],
    ['1', 'I'], ['I', '1'], ['1', 'L'], ['L', '1'],
    ['5', 'S'], ['S', '5'],
    ['8', 'B'], ['B', '8'],
    ['6', 'G'], ['G', '6'], ['6', 'C'],
    ['2', 'Z'], ['Z', '2'],
    ['7', 'T'], ['T', '7'],
    ['4', 'A'], ['A', '4'],
    ['9', 'Q'], ['Q', '9'], ['9', 'G'],
    ['3', 'E'], ['E', '3'],

    ['U', 'V'], ['V', 'U'],
    ['C', 'G'], ['G', 'C'],
    ['D', 'O'], ['O', 'D'],
    ['M', 'N'], ['N', 'M'],
    ['H', 'N'], ['N', 'H'],
    ['R', 'P'], ['P', 'R'],
    ['F', 'E'], ['E', 'F'],
    ['K', 'X'], ['X', 'K'],
    ['W', 'M'], ['M', 'W'],
    ['Y', 'V'], ['V', 'Y'],
  ];

  for (var ci = 0; ci < candidates.length; ci++) {
    var c = candidates[ci];
    if (c.confidence < 15) continue;

    for (var ri = 0; ri < rules.length; ri++) {
      var from = rules[ri][0], to = rules[ri][1];
      if (c.text.indexOf(from) === -1) continue;

      for (var pos = 0; pos < c.text.length; pos++) {
        if (c.text[pos] === from) {
          var newText = c.text.substring(0, pos) + to + c.text.substring(pos + 1);
          subs.push({
            text: newText,
            confidence: c.confidence * 0.7,
            strategy: c.strategy + '+sub(' + from + '→' + to + '@' + pos + ')',
          });
        }
      }
    }
  }

  var topForDouble = candidates.slice(0, 5);
  for (var ci = 0; ci < topForDouble.length; ci++) {
    var c = topForDouble[ci];
    if (c.confidence < 30) continue;

    var posRules = [];
    for (var pos = 0; pos < c.text.length; pos++) {
      var applicable = [];
      for (var ri = 0; ri < rules.length; ri++) {
        if (c.text[pos] === rules[ri][0]) {
          applicable.push(rules[ri][1]);
        }
      }
      if (applicable.length > 0) {
        posRules.push({ pos: pos, targets: applicable });
      }
    }

    for (var i = 0; i < posRules.length && i < 4; i++) {
      for (var j = i + 1; j < posRules.length && j < 5; j++) {
        var p1 = posRules[i], p2 = posRules[j];
        var chars = c.text.split('');
        chars[p1.pos] = p1.targets[0];
        chars[p2.pos] = p2.targets[0];
        subs.push({
          text: chars.join(''),
          confidence: c.confidence * 0.5,
          strategy: c.strategy + '+dblsub',
        });
      }
    }
  }

  return subs;
}

async function terminateWorker() {
  if (worker) {
    try { await worker.terminate(); } catch (e) {}
    worker = null;
  }
  console.log('[OCR] Worker 종료됨');
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'ocr-init') {
    console.log('[OCR] ocr-init 요청 수신');
    initTesseract()
      .then(() => {
        console.log('[OCR] ocr-init 성공');
        sendResponse({ success: true });
      })
      .catch((err) => {
        console.error('[OCR] ocr-init 실패:', err.message);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  if (msg.action === 'ocr-recognize') {
    const mode = msg.mode || 'captcha';
    const multi = msg.multiCandidate || false;
    console.log('[OCR] ocr-recognize 요청 수신, mode:', mode, ', multi:', multi);
    runOCR(msg.imageData, mode, multi)
      .then((result) => {
        if (multi) {
          console.log('[OCR] ocr-recognize 성공 (multi):', (result.candidates || []).length, '개 후보');
        } else {
          console.log('[OCR] ocr-recognize 성공:', result.text);
        }
        sendResponse({ success: true, ...result });
      })
      .catch((err) => {
        console.error('[OCR] ocr-recognize 실패:', err.message, err.stack);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  if (msg.action === 'ocr-terminate') {
    terminateWorker()
      .then(() => sendResponse({ success: true }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

console.log('[OCR] Offscreen document 로드됨');
