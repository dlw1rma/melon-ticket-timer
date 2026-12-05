// Worker wrapper: chrome-extension:// URL에서 fetch 실패 우회
// Chrome MV3 Worker 컨텍스트에서 fetch()가 chrome-extension:// URL을 처리 못하는 문제 해결
// XHR은 동일 origin(chrome-extension://) 내에서 정상 동작
(function () {
  var origFetch = self.fetch;
  self.fetch = function (url, opts) {
    if (typeof url === 'string' && url.startsWith('chrome-extension://')) {
      return new Promise(function (resolve, reject) {
        try {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', url, true);
          xhr.responseType = 'arraybuffer';
          xhr.onload = function () {
            if (xhr.status === 200 || xhr.status === 0) {
              var contentType = 'application/octet-stream';
              if (url.indexOf('.wasm') !== -1 && url.indexOf('.js') === -1) {
                contentType = 'application/wasm';
              } else if (url.indexOf('.js') !== -1) {
                contentType = 'application/javascript';
              }
              resolve(
                new Response(xhr.response, {
                  status: 200,
                  headers: { 'Content-Type': contentType },
                })
              );
            } else {
              reject(new TypeError('Worker fetch failed (status ' + xhr.status + '): ' + url));
            }
          };
          xhr.onerror = function () {
            // XHR 실패 시 원본 fetch 폴백
            origFetch(url, opts)
              .then(resolve)
              .catch(function (fetchErr) {
                reject(new TypeError('Failed to fetch (XHR+fetch both failed): ' + url));
              });
          };
          xhr.send();
        } catch (xhrErr) {
          // XHR 자체 생성 실패 시 원본 fetch 폴백
          origFetch(url, opts).then(resolve).catch(reject);
        }
      });
    }
    return origFetch.call(self, url, opts);
  };
})();

// 원본 Tesseract Worker 로드
importScripts('worker.min.js');
