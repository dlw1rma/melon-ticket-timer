const SettingsShare = (() => {
  const PREFIX = 'TM1.';
  const VERSION = 1;
  const MAX_CODE = 12000;
  const MAX_JSON = 65536;
  const MAX_TEXT = 300;
  const MAX_TITLE = 40;

  const spec = (text) => Object.fromEntries(text.split(/\s+/).filter(Boolean).map((pair) => pair.split(':')));

  const SITES = {
    melon: {
      name: '멜론티켓',
      key: 'settings',
      hosts: ['ticket.melon.com', 'tkglobal.melon.com'],
      grade: 'gradeKeywords',
      zone: 'zoneKeywords',
      fields: spec(`
        targetUrl:u targetDate:d targetTime:t dateIndex:n timeIndex:n refreshOffset:n autoInject:b injectDelay:n
        flowMode:s gradeMode:s gradeKeywords:s gradePriceOrder:s gradeIndex:n zoneKeywords:s zoneStrict:b
        seatCount:n preferConsecutive:b preferredRows:s targetSeats:s excludeZones:s skipZoneSelection:b
        seatPosition:s edgeTrimPercent:n zoneRetryCount:n gradeFallback:b gradeFallbackLimit:n snipeInterval:n
      `),
    },
    ticketlink: {
      name: '티켓링크',
      key: 'tlSettings',
      hosts: ['www.ticketlink.co.kr', 'm.ticketlink.co.kr'],
      grade: 'gradeKeywords',
      zone: 'zoneKeywords',
      fields: spec(`
        targetUrl:u targetDate:d targetTime:t seatCount:n manualScheduleId:s dateIndex:n roundIndex:n
        flowMode:s entryMode:s fireDelayMs:n autoEnter:b refreshInterval:n openPollInterval:n
        gradeMode:s gradeKeywords:s gradeIndex:n gradePriceOrder:s seatMode:s zoneKeywords:s zoneStrict:b
        excludeZones:s preferConsecutive:b seatPosition:s gradeFallback:b gradeFallbackLimit:n zoneRetryCount:n
        seatWait:b seatWaitInterval:n edgeTrimPercent:n preferredRows:s targetSeats:s queueTimeoutMin:n
      `),
    },
    nol: {
      name: 'NOL 티켓',
      key: 'nolSettings',
      hosts: ['nol.yanolja.com', 'tickets.interpark.com', 'poticket.interpark.com'],
      grade: 'seatGrades',
      zone: 'seatZones',
      fields: spec(`
        targetUrl:u targetDate:d targetTime:t entryMode:s leadSec:n fireDelayMs:n useRound:b dateIndex:n roundIndex:n
        autoNotice:b seatAssist:s seatCount:n seatAdjacent:b seatGrades:s seatZones:s seatExcludeZones:s
        seatPosition:s seatPosV:n seatGradeMode:s seatGradeOrder:s seatZoneOrder:s seatZoneV:n seatZonesOnly:b
        seatSideZones:s seatFrontRows:n seatAutoZoom:b seatKeepTrying:b seatAutoComplete:b seatEdgeTrim:n
        seatGradeLimit:n seatRows:s seatTargets:s
      `),
    },
  };

  class ShareError extends Error {
    constructor(message) {
      super(message);
      this.shareMessage = true;
    }
  }

  const cleanText = (value, max) => String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

  function cleanValue(site, type, value) {
    if (type === 'b') return typeof value === 'boolean' ? value : undefined;
    if (type === 'n') return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 100000 ? value : undefined;
    if (typeof value !== 'string') return undefined;
    if (type === 'd') return value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
    if (type === 't') return value === '' || /^\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(value) ? value : undefined;
    if (type === 'u') {
      const url = value.trim();
      if (url === '') return '';
      if (url.length > 500) return undefined;
      try {
        const u = new URL(url);
        return u.protocol === 'https:' && SITES[site].hosts.includes(u.hostname) ? u.href : undefined;
      } catch (e) {
        return undefined;
      }
    }
    return cleanText(value, MAX_TEXT);
  }

  function pick(site, settings, optionOk) {
    const cfg = SITES[site];
    const out = {};
    if (!cfg || !settings || typeof settings !== 'object') return out;
    Object.keys(cfg.fields).forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(settings, key)) return;
      const v = cleanValue(site, cfg.fields[key], settings[key]);
      if (v === undefined) return;
      if (optionOk && (cfg.fields[key] === 's' || cfg.fields[key] === 'n') && !optionOk(site, key, v)) return;
      out[key] = v;
    });
    return out;
  }

  function toBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(text) {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function squeeze(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unsqueeze(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_JSON) {
        reader.cancel().catch(() => {});
        throw new ShareError('코드가 너무 커요');
      }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    parts.forEach((part) => { out.set(part, at); at += part.length; });
    return out;
  }

  async function encode(site, title, settings) {
    if (!SITES[site]) throw new ShareError('알 수 없는 예매처예요');
    const data = pick(site, settings);
    if (!Object.keys(data).length) throw new ShareError('보낼 세팅이 없어요');
    const body = { v: VERSION, s: site, t: cleanText(title || '', MAX_TITLE), d: data, at: Date.now() };
    const packed = await squeeze(new TextEncoder().encode(JSON.stringify(body)));
    return PREFIX + toBase64Url(packed);
  }

  function findCode(text) {
    const at = String(text || '').indexOf(PREFIX);
    if (at < 0) return null;
    const rest = String(text).slice(at + PREFIX.length).replace(/\s+/g, '');
    const m = rest.match(/^[A-Za-z0-9_-]+/);
    return m ? m[0] : null;
  }

  async function decode(text, optionOk) {
    const code = findCode(text);
    if (!code) throw new ShareError('공유 코드를 못 찾았어요');
    if (code.length > MAX_CODE) throw new ShareError('코드가 너무 커요');
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(await unsqueeze(fromBase64Url(code))));
    } catch (e) {
      if (e && e.shareMessage) throw e;
      throw new ShareError('코드가 깨졌어요. 처음부터 다시 복사해 주세요');
    }
    if (!body || typeof body !== 'object') throw new ShareError('코드가 깨졌어요. 처음부터 다시 복사해 주세요');
    if (typeof body.v === 'number' && body.v > VERSION) throw new ShareError('새 버전에서 만든 코드예요. 업데이트 후 다시 해 주세요');
    if (body.v !== VERSION || !Object.prototype.hasOwnProperty.call(SITES, body.s)) throw new ShareError('이 매크로의 공유 코드가 아니에요');
    const data = pick(body.s, body.d, optionOk);
    if (!Object.keys(data).length) throw new ShareError('세팅이 비어 있어요');
    return {
      site: body.s,
      title: typeof body.t === 'string' ? cleanText(body.t, MAX_TITLE) : '',
      data,
      at: typeof body.at === 'number' && Number.isFinite(body.at) ? body.at : 0,
    };
  }

  function merge(current, data) {
    return Object.assign({}, current && typeof current === 'object' ? current : {}, data);
  }

  const short = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

  function summary(site, data) {
    const cfg = SITES[site];
    const lines = [];
    let when = cfg.name;
    if (/^\d{4}-\d{2}-\d{2}$/.test(data.targetDate || '')) {
      const [, mo, da] = data.targetDate.split('-');
      when += ` · ${parseInt(mo, 10)}월 ${parseInt(da, 10)}일`;
      if (data.targetTime) when += ' ' + data.targetTime.slice(0, data.targetTime.endsWith(':00') ? 5 : 8);
    }
    lines.push(when);
    const seat = [];
    if (typeof data.seatCount === 'number') seat.push(`${data.seatCount}매`);
    const grade = typeof data[cfg.grade] === 'string' ? data[cfg.grade].trim() : '';
    const zone = typeof data[cfg.zone] === 'string' ? data[cfg.zone].trim() : '';
    if (grade) seat.push('등급 ' + short(grade, 18));
    if (zone) seat.push('구역 ' + short(zone, 18));
    if (seat.length) lines.push(seat.join(' · '));
    if (!data.targetUrl) lines.push('공연 주소는 비어 있어요');
    return lines;
  }

  function shareText(title, code) {
    return `[티켓 매크로 세팅] ${cleanText(title || '', MAX_TITLE)}\n${code}`;
  }

  return {
    PREFIX,
    SITES,
    siteName: (site) => (SITES[site] ? SITES[site].name : ''),
    storageKey: (site) => (SITES[site] ? SITES[site].key : null),
    pick,
    encode,
    decode,
    merge,
    summary,
    shareText,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SettingsShare;
