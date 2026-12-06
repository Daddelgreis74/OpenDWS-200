(function (root, factory) {
  const api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OpenDwsI18n = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  const SUPPORTED = ['en', 'de', 'fr'];
  const locales = {};

  function registerLocale(lang, dict) {
    if (SUPPORTED.includes(lang) && dict && typeof dict === 'object') {
      locales[lang] = dict;
    }
  }

  if (root && root.OPENDWS_LOCALES) {
    for (const lang of SUPPORTED) {
      if (root.OPENDWS_LOCALES[lang]) {
        registerLocale(lang, root.OPENDWS_LOCALES[lang]);
      }
    }
  }

  let currentLang = 'en';

  function resolveLanguage(saved, systemLocale) {
    const s = String(saved || '').trim().toLowerCase().slice(0, 2);
    if (SUPPORTED.includes(s)) return s;
    const sys = String(systemLocale || '').trim().toLowerCase().slice(0, 2);
    if (SUPPORTED.includes(sys)) return sys;
    return 'en';
  }

  function setLang(lang) {
    const clean = String(lang || '').trim().toLowerCase().slice(0, 2);
    if (!SUPPORTED.includes(clean)) return false;
    currentLang = clean;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = currentLang;
    }
    return true;
  }

  function getLang() {
    return currentLang;
  }

  function t(key, params) {
    const dict = locales[currentLang] || locales.en || {};
    let text = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : (locales.en && Object.prototype.hasOwnProperty.call(locales.en, key) ? locales.en[key] : key);
    if (params && typeof params === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (_, name) => (
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : `{${name}}`
      ));
    }
    return String(text);
  }

  function applyTranslations(docRoot) {
    const scope = docRoot || (typeof document !== 'undefined' ? document : null);
    if (!scope) return;
    scope.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-html]').forEach((node) => {
      node.innerHTML = t(node.getAttribute('data-i18n-html'));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((node) => {
      node.title = t(node.getAttribute('data-i18n-title'));
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
      node.placeholder = t(node.getAttribute('data-i18n-placeholder'));
    });
  }

  return {
    SUPPORTED,
    registerLocale,
    resolveLanguage,
    setLang,
    getLang,
    t,
    applyTranslations,
  };
});
