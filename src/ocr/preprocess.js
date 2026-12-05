

const Preprocess = (() => {

  async function process(imageData, mode = 'captcha') {
    const src = imageData.startsWith('data:')
      ? imageData
      : `data:image/png;base64,${imageData}`;

    const img = await loadImage(src);

    if (mode === 'general') {
      return processGeneral(img);
    }
    if (mode === 'captcha_soft') {
      return processCaptchaVariant(img, 31, 5, 1.2, 3, 1);
    }
    if (mode === 'captcha_hard') {
      return processCaptchaVariant(img, 15, 15, 2.0, 3, 3);
    }
    if (mode === 'adaptive') {
      return processCaptchaAdaptive(img);
    }
    if (mode === 'captcha_invert') {
      return processCaptchaInvert(img);
    }

    if (mode === 'captcha_white') {
      return processCaptchaWhiteText(img, 90, 150);
    }
    if (mode === 'captcha_white_loose') {
      return processCaptchaWhiteText(img, 130, 120);
    }
    if (mode === 'captcha_white_tight') {
      return processCaptchaWhiteText(img, 60, 185);
    }

    if (mode === 'captcha_white_adapt') {
      return processCaptchaWhiteAdaptive(img, 41, 12, 110);
    }
    if (mode === 'captcha_white_adapt2') {
      return processCaptchaWhiteAdaptive(img, 71, 6, 140);
    }

    if (mode === 'captcha_tl') {
      return processTicketlink(img, false);
    }
    if (mode === 'captcha_tl_fill') {
      return processTicketlink(img, true);
    }
    if (mode === 'captcha_morph') {
      return processCaptchaMorph(img);
    }
    return processCaptcha(img);
  }

  function processCaptcha(img) {
    const SCALE = 3;
    const PADDING = 20;

    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);

    enhanceContrast(px);

    px = unsharpMask(px, sw, sh, 1.5);

    adaptiveThreshold(px, sw, sh, 21, 10);

    px = removeNoise(px, sw, sh, 3, 2);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);

    return addPadding(canvas, sw, sh, PADDING);
  }

  function processCaptchaVariant(img, blockSize, C, sharpAmount, noiseWin, noiseThresh) {
    const SCALE = 3;
    const PADDING = 20;

    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);
    enhanceContrast(px);
    px = unsharpMask(px, sw, sh, sharpAmount);
    adaptiveThreshold(px, sw, sh, blockSize, C);
    px = removeNoise(px, sw, sh, noiseWin, noiseThresh);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function processCaptchaAdaptive(img) {
    const SCALE = 3;
    const PADDING = 20;

    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);

    var stats = analyzeHistogram(px);
    console.log('[Preprocess] 히스토그램 분석:', JSON.stringify(stats));

    enhanceContrast(px);

    var blockSize, C, sharpAmount, noiseThresh;

    if (stats.stddev < 40) {

      blockSize = 35;
      C = 5;
      sharpAmount = 2.0;
      noiseThresh = 1;
      console.log('[Preprocess] 저대비 감지 → 부드러운 설정 (block=35, C=5)');
    } else if (stats.stddev > 80) {

      blockSize = 15;
      C = 12;
      sharpAmount = 1.2;
      noiseThresh = 3;
      console.log('[Preprocess] 고대비 감지 → 공격적 설정 (block=15, C=12)');
    } else if (stats.mean > 180) {

      blockSize = 25;
      C = 8;
      sharpAmount = 1.5;
      noiseThresh = 2;
      console.log('[Preprocess] 밝은 배경 감지 → 중간 설정 (block=25, C=8)');
    } else if (stats.mean < 100) {

      blockSize = 21;
      C = 15;
      sharpAmount = 1.8;
      noiseThresh = 2;
      console.log('[Preprocess] 어두운 배경 감지 → C 강화 설정 (block=21, C=15)');
    } else {

      blockSize = 21;
      C = 10;
      sharpAmount = 1.5;
      noiseThresh = 2;
      console.log('[Preprocess] 보통 대비 → 기본 설정 (block=21, C=10)');
    }

    px = unsharpMask(px, sw, sh, sharpAmount);
    adaptiveThreshold(px, sw, sh, blockSize, C);
    px = removeNoise(px, sw, sh, 3, noiseThresh);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function analyzeHistogram(px) {
    var total = px.length >> 2;
    var sum = 0;
    for (var i = 0; i < px.length; i += 4) {
      sum += px[i];
    }
    var mean = sum / total;

    var variance = 0;
    for (var i = 0; i < px.length; i += 4) {
      var diff = px[i] - mean;
      variance += diff * diff;
    }
    var stddev = Math.sqrt(variance / total);

    return { mean: Math.round(mean), stddev: Math.round(stddev * 10) / 10 };
  }

  function processCaptchaInvert(img) {
    const SCALE = 3;
    const PADDING = 20;
    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);

    invertPixels(px);
    enhanceContrast(px);
    px = unsharpMask(px, sw, sh, 1.5);
    adaptiveThreshold(px, sw, sh, 21, 10);
    px = removeNoise(px, sw, sh, 3, 2);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function processCaptchaWhiteText(img, satMax, valMin) {
    const SCALE = 3;
    const PADDING = 20;
    satMax = satMax == null ? 90 : satMax;
    valMin = valMin == null ? 150 : valMin;

    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    const data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const sat = max - min;

      const isText = sat <= satMax && max >= valMin;
      const v = isText ? 0 : 255;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }

    px = removeNoise(px, sw, sh, 3, 3);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function processCaptchaWhiteAdaptive(img, blockSize, C, satMax) {
    const SCALE = 3;
    const PADDING = 20;
    blockSize = blockSize || 41;
    C = C == null ? 12 : C;
    satMax = satMax == null ? 110 : satMax;

    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    const data = ctx.getImageData(0, 0, sw, sh);
    const px = data.data;

    const val = new Uint8ClampedArray(sw * sh);
    const sat = new Uint8ClampedArray(sw * sh);
    for (let p = 0, i = 0; i < px.length; i += 4, p++) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      val[p] = max;
      sat[p] = max - min;
    }

    const integral = new Float64Array((sw + 1) * (sh + 1));
    for (let y = 0; y < sh; y++) {
      let rowSum = 0;
      for (let x = 0; x < sw; x++) {
        rowSum += val[y * sw + x];
        integral[(y + 1) * (sw + 1) + (x + 1)] = integral[y * (sw + 1) + (x + 1)] + rowSum;
      }
    }
    const half = blockSize >> 1;
    const meanAt = (x, y) => {
      const x0 = Math.max(0, x - half), y0 = Math.max(0, y - half);
      const x1 = Math.min(sw - 1, x + half), y1 = Math.min(sh - 1, y + half);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const s = integral[(y1 + 1) * (sw + 1) + (x1 + 1)]
        - integral[y0 * (sw + 1) + (x1 + 1)]
        - integral[(y1 + 1) * (sw + 1) + x0]
        + integral[y0 * (sw + 1) + x0];
      return s / area;
    };

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const p = y * sw + x;
        const isText = sat[p] <= satMax && val[p] > meanAt(x, y) + C;
        const v = isText ? 0 : 255;
        const i = p * 4;
        px[i] = px[i + 1] = px[i + 2] = v;
        px[i + 3] = 255;
      }
    }

    const cleaned = removeNoise(px, sw, sh, 3, 3);
    ctx.putImageData(new ImageData(cleaned, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function processTicketlink(img, fillHoles) {
    const SCALE = 3;
    const PADDING = 20;
    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    const data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    const val = new Uint8ClampedArray(sw * sh);
    const sat = new Uint8ClampedArray(sw * sh);
    for (let p = 0, i = 0; i < px.length; i += 4, p++) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      val[p] = max;
      sat[p] = max - min;
    }

    const integral = new Float64Array((sw + 1) * (sh + 1));
    for (let y = 0; y < sh; y++) {
      let rowSum = 0;
      for (let x = 0; x < sw; x++) {
        rowSum += val[y * sw + x];
        integral[(y + 1) * (sw + 1) + (x + 1)] = integral[y * (sw + 1) + (x + 1)] + rowSum;
      }
    }
    const half = 71 >> 1;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const p = y * sw + x;
        const x0 = Math.max(0, x - half), y0 = Math.max(0, y - half);
        const x1 = Math.min(sw - 1, x + half), y1 = Math.min(sh - 1, y + half);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const s = integral[(y1 + 1) * (sw + 1) + (x1 + 1)]
          - integral[y0 * (sw + 1) + (x1 + 1)]
          - integral[(y1 + 1) * (sw + 1) + x0]
          + integral[y0 * (sw + 1) + x0];
        const mean = s / area;
        const isText = sat[p] <= 140 && val[p] > mean + 6;
        const v = isText ? 0 : 255;
        const i = p * 4;
        px[i] = px[i + 1] = px[i + 2] = v;
        px[i + 3] = 255;
      }
    }

    px = removeNoise(px, sw, sh, 3, 3);

    px = removeLineArtifacts(px, sw, sh);

    if (fillHoles) px = fillEnclosedHoles(px, sw, sh);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function removeLineArtifacts(px, w, h) {
    const label = new Int32Array(w * h).fill(-1);
    const comps = [];
    const stack = new Int32Array(w * h);

    for (let start = 0; start < w * h; start++) {
      if (label[start] !== -1) continue;
      if (px[start * 4] >= 128) continue;

      const id = comps.length;
      let sp = 0;
      stack[sp++] = start;
      label[start] = id;

      let minX = w, maxX = -1, minY = h, maxY = -1, count = 0;
      const pixels = [];

      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w, y = (p / w) | 0;
        pixels.push(p);
        count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const np = ny * w + nx;
            if (label[np] !== -1) continue;
            if (px[np * 4] >= 128) continue;
            label[np] = id;
            stack[sp++] = np;
          }
        }
      }

      comps.push({
        id, count, pixels,
        bw: maxX - minX + 1,
        bh: maxY - minY + 1,
      });
    }

    if (comps.length === 0) return px;

    const heights = comps.map((c) => c.bh).sort((a, b) => b - a);
    const refH = heights[Math.min(2, heights.length - 1)];

    for (const c of comps) {
      const fill = c.count / (c.bw * c.bh);
      const aspect = c.bw / Math.max(c.bh, 1);

      let drop = false;

      if (c.count < (refH * refH) * 0.03) drop = true;

      if (c.bh < refH * 0.35) drop = true;

      if (aspect > 4 && fill < 0.25) drop = true;

      if (fill < 0.12 && c.count < (refH * refH) * 0.35) drop = true;

      if (drop) {
        for (const p of c.pixels) {
          const i = p * 4;
          px[i] = px[i + 1] = px[i + 2] = 255;
        }
      }
    }

    return px;
  }

  function fillEnclosedHoles(px, w, h) {
    const outside = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0;

    const pushIfBg = (p) => {
      if (outside[p]) return;
      if (px[p * 4] < 128) return;
      outside[p] = 1;
      stack[sp++] = p;
    };
    for (let x = 0; x < w; x++) { pushIfBg(x); pushIfBg((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { pushIfBg(y * w); pushIfBg(y * w + (w - 1)); }

    while (sp > 0) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      if (x > 0) pushIfBg(p - 1);
      if (x < w - 1) pushIfBg(p + 1);
      if (y > 0) pushIfBg(p - w);
      if (y < h - 1) pushIfBg(p + w);
    }

    for (let p = 0; p < w * h; p++) {
      if (!outside[p] && px[p * 4] >= 128) {
        const i = p * 4;
        px[i] = px[i + 1] = px[i + 2] = 0;
      }
    }
    return px;
  }

  function processCaptchaMorph(img) {
    const SCALE = 3;
    const PADDING = 20;
    const sw = img.width * SCALE;
    const sh = img.height * SCALE;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);
    enhanceContrast(px);
    px = unsharpMask(px, sw, sh, 1.5);
    adaptiveThreshold(px, sw, sh, 21, 10);

    px = morphClose(px, sw, sh);
    px = removeNoise(px, sw, sh, 3, 2);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);
    return addPadding(canvas, sw, sh, PADDING);
  }

  function invertPixels(px) {
    for (let i = 0; i < px.length; i += 4) {
      px[i] = 255 - px[i];
      px[i + 1] = 255 - px[i + 1];
      px[i + 2] = 255 - px[i + 2];
    }
  }

  function morphClose(px, w, h) {

    const dilated = new Uint8ClampedArray(px);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        if (px[idx] === 0) continue;
        if (px[((y - 1) * w + x) * 4] === 0 || px[((y + 1) * w + x) * 4] === 0 ||
            px[(y * w + x - 1) * 4] === 0 || px[(y * w + x + 1) * 4] === 0) {
          dilated[idx] = 0; dilated[idx + 1] = 0; dilated[idx + 2] = 0;
        }
      }
    }

    const result = new Uint8ClampedArray(dilated);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        if (dilated[idx] !== 0) continue;
        if (dilated[((y - 1) * w + x) * 4] !== 0 || dilated[((y + 1) * w + x) * 4] !== 0 ||
            dilated[(y * w + x - 1) * 4] !== 0 || dilated[(y * w + x + 1) * 4] !== 0) {
          result[idx] = 255; result[idx + 1] = 255; result[idx + 2] = 255;
        }
      }
    }
    return result;
  }

  function processGeneral(img) {
    const PADDING = 30;

    const minDim = Math.min(img.width, img.height);
    const scale = minDim < 150 ? 3 : minDim < 300 ? 2 : 1;

    const sw = img.width * scale;
    const sh = img.height * scale;

    const canvas = getCanvas(sw, sh);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, sw, sh);

    let data = ctx.getImageData(0, 0, sw, sh);
    let px = data.data;

    toGrayscale(px);

    enhanceContrast(px);

    px = unsharpMask(px, sw, sh, 1.0);

    ctx.putImageData(new ImageData(px, sw, sh), 0, 0);

    return addPadding(canvas, sw, sh, PADDING);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function getCanvas(w, h) {
    const canvas = document.getElementById('preprocessCanvas') || document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  function toGrayscale(px) {
    for (let i = 0; i < px.length; i += 4) {
      const g = Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
      px[i] = g;
      px[i + 1] = g;
      px[i + 2] = g;
    }
  }

  function enhanceContrast(px) {
    const hist = new Uint32Array(256);
    const total = px.length >> 2;
    for (let i = 0; i < px.length; i += 4) hist[px[i]]++;

    const clip = Math.floor(total * 0.01);
    let lo = 0, hi = 255, cum = 0;

    for (let i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum >= clip) { lo = i; break; }
    }
    cum = 0;
    for (let i = 255; i >= 0; i--) {
      cum += hist[i];
      if (cum >= clip) { hi = i; break; }
    }

    const range = hi - lo;
    if (range < 10) return;

    for (let i = 0; i < px.length; i += 4) {
      const v = Math.min(255, Math.max(0, Math.round(((px[i] - lo) / range) * 255)));
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
  }

  function unsharpMask(px, w, h, amount) {
    const out = new Uint8ClampedArray(px);
    const kernel = [1, 2, 1, 2, 4, 2, 1, 2, 1];

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let sum = 0, ki = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            sum += px[((y + dy) * w + (x + dx)) * 4] * kernel[ki++];
          }
        }
        const blurred = sum >> 4;
        const idx = (y * w + x) * 4;
        const v = Math.min(255, Math.max(0, Math.round(px[idx] + amount * (px[idx] - blurred))));
        out[idx] = v;
        out[idx + 1] = v;
        out[idx + 2] = v;
        out[idx + 3] = px[idx + 3];
      }
    }
    return out;
  }

  function adaptiveThreshold(px, w, h, blockSize, C) {
    const half = blockSize >> 1;
    const stride = w + 1;

    const integ = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      for (let x = 0; x < w; x++) {
        rowSum += px[(y * w + x) * 4];
        integ[(y + 1) * stride + (x + 1)] = integ[y * stride + (x + 1)] + rowSum;
      }
    }

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const y1 = Math.max(0, y - half);
        const x1 = Math.max(0, x - half);
        const y2 = Math.min(h - 1, y + half);
        const x2 = Math.min(w - 1, x + half);

        const area = (y2 - y1 + 1) * (x2 - x1 + 1);
        const sum = integ[(y2 + 1) * stride + (x2 + 1)]
                  - integ[y1 * stride + (x2 + 1)]
                  - integ[(y2 + 1) * stride + x1]
                  + integ[y1 * stride + x1];

        const mean = sum / area;
        const idx = (y * w + x) * 4;
        const val = px[idx] > (mean - C) ? 255 : 0;
        px[idx] = val;
        px[idx + 1] = val;
        px[idx + 2] = val;
      }
    }
  }

  function removeNoise(px, w, h, windowSize, threshold) {
    const out = new Uint8ClampedArray(px);
    const half = windowSize >> 1;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (px[idx] !== 0) continue;

        let dark = 0;
        for (let dy = -half; dy <= half; dy++) {
          for (let dx = -half; dx <= half; dx++) {
            const ny = y + dy, nx = x + dx;
            if (ny >= 0 && ny < h && nx >= 0 && nx < w) {
              if (px[(ny * w + nx) * 4] === 0) dark++;
            }
          }
        }
        if (dark < threshold) {
          out[idx] = 255;
          out[idx + 1] = 255;
          out[idx + 2] = 255;
        }
      }
    }
    return out;
  }

  function addPadding(canvas, w, h, pad) {
    const pw = w + pad * 2;
    const ph = h + pad * 2;
    const padCanvas = document.createElement('canvas');
    padCanvas.width = pw;
    padCanvas.height = ph;
    const ctx = padCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pw, ph);
    ctx.drawImage(canvas, pad, pad);
    return padCanvas.toDataURL('image/png');
  }

  return { process };
})();
