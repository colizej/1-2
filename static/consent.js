/* Согласие на аналитику.
   Яндекс.Метрика и Google Analytics загружаются только после явного «Принять».
   Решение хранится в localStorage под ключом odindva_consent ('yes' | 'no');
   пока его нет — внизу страницы висит баннер. Подключается на всех страницах
   сайта одной строкой: <script src="static/consent.js" defer></script>.
   Поменять решение: window.odindvaConsent.reset() (кнопка есть в privacy.html). */
(function () {
  var KEY   = 'odindva_consent';
  var YM_ID = 108311751;
  var GA_ID = 'G-1D6J41RLMG';
  var loaded = false;

  function read() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function write(v) {
    try { localStorage.setItem(KEY, v); } catch (e) {}
  }

  function loadCounters() {
    if (loaded) return;
    loaded = true;

    // Yandex.Metrika
    (function (m, e, t, r, i, k, a) {
      m[i] = m[i] || function () { (m[i].a = m[i].a || []).push(arguments); };
      m[i].l = 1 * new Date();
      for (var j = 0; j < document.scripts.length; j++) { if (document.scripts[j].src === r) { return; } }
      k = e.createElement(t); a = e.getElementsByTagName(t)[0]; k.async = 1; k.src = r; a.parentNode.insertBefore(k, a);
    })(window, document, 'script', 'https://mc.yandex.ru/metrika/tag.js?id=' + YM_ID, 'ym');
    window.ym(YM_ID, 'init', {
      ssr: true, webvisor: true, clickmap: true, ecommerce: 'dataLayer',
      referrer: document.referrer, url: location.href,
      accurateTrackBounce: true, trackLinks: true,
    });

    // Google Analytics 4
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }

  var banner = null;

  function removeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function accept()  { write('yes'); removeBanner(); loadCounters(); }
  function decline() { write('no');  removeBanner(); }

  function showBanner() {
    if (banner) return;
    if (!document.getElementById('odindva-consent-style')) {
      var st = document.createElement('style');
      st.id = 'odindva-consent-style';
      st.textContent =
        '#odindva-consent{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);' +
        'transform:translateX(-50%);width:calc(100% - 24px);max-width:456px;z-index:10000;' +
        'background:#13131a;color:#f0f0f8;border:1px solid #ffffff1f;border-radius:16px;' +
        'padding:14px 16px;box-shadow:0 8px 32px rgba(0,0,0,.5);' +
        'font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}' +
        '#odindva-consent p{margin:0 0 10px;color:rgba(240,240,248,.85)}' +
        '#odindva-consent a{color:#9a90ff;text-decoration:underline;text-underline-offset:2px}' +
        '#odindva-consent .row{display:flex;gap:8px;justify-content:flex-end}' +
        '#odindva-consent button{border-radius:10px;padding:8px 14px;font:inherit;font-weight:700;cursor:pointer;' +
        'border:1px solid #ffffff1f;background:#1c1c27;color:#888899}' +
        '#odindva-consent button.yes{background:#6a5cf0;border-color:#6a5cf0;color:#fff}' + // 4,77:1 с белым (было 3,77)
        '#odindva-consent button:focus-visible{outline:2px solid #7c6fff;outline-offset:2px}';
      document.head.appendChild(st);
    }
    banner = document.createElement('div');
    banner.id = 'odindva-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Согласие на аналитику');
    banner.innerHTML =
      '<p>Можно включить Яндекс.Метрику и Google Analytics, чтобы мы видели, как пользуются таймером? ' +
      'Тренировки и история остаются только на вашем устройстве. ' +
      '<a href="/privacy.html">Подробнее</a></p>' +
      '<div class="row"><button type="button" class="no">Отклонить</button>' +
      '<button type="button" class="yes">Принять</button></div>';
    banner.querySelector('.yes').addEventListener('click', accept);
    banner.querySelector('.no').addEventListener('click', decline);
    document.body.appendChild(banner);
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) {}
    showBanner();
  }

  window.odindvaConsent = { accept: accept, decline: decline, reset: reset, status: read };

  var v = read();
  if (v === 'yes') {
    loadCounters();
  } else if (v !== 'no') {
    if (document.body) showBanner();
    else document.addEventListener('DOMContentLoaded', showBanner);
  }
})();
