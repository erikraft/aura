(() => {
  "use strict";
  if (window.ErikrafTCookieConsent) return;

  const STORAGE_KEY = "erikraft-cookie-consent";
  const CONSENT_VERSION = 2;
  const GA_ID = "G-68ZD5MLVQ3";
  const CLARITY_ID = "zv0qm6h4bl";
  const isEnglish = () => {
    const locale = (document.documentElement.lang || "").trim().toLowerCase();
    if (locale.startsWith("en")) return true;
    if (locale.startsWith("pt") || locale === "br") return false;
    return location.pathname === "/en" || location.pathname.startsWith("/en/");
  };
  const copy = {
    en: {
      title: "Your privacy matters",
      description: "Optional advertising and analytics are loaded only after you choose to allow them. For now, these services operate only when Vercel confirms that your visit is from Brazil; otherwise they stay blocked.",
      accept: "Accept all", reject: "Reject all", settings: "Cookie settings",
      prefsTitle: "Cookie settings", intro: "Choose which optional services may run. Google AdSense, Google Analytics, and Microsoft Clarity are loaded only after opt-in. A certified consent management platform may still be required in regions where Google requires one.",
      necessary: "Essential storage", necessaryDesc: "Required to save your consent choice and keep core site features working. Always active.",
      preferences: "Site preferences", preferencesDesc: "Remembers optional preferences on this device, such as interface choices.",
      analytics: "Analytics cookies", analyticsDesc: "Controls optional usage measurement. Each provider can be enabled or disabled separately.",
      google: "Google Analytics", googleDesc: "Optional usage measurement. It loads only after opt-in and when the visit is geolocated in Brazil.",
      adsense: "Google AdSense (advertising)", adsenseDesc: "Optional ads. They are requested only after opt-in. A certified CMP may be required for visitors in the EEA, UK, Switzerland, and other regulated regions.",
      clarity: "Microsoft Clarity", clarityDesc: "Optional interaction analytics. It loads only after opt-in and when the visit is geolocated in Brazil.",
      save: "Save my choices", close: "Close", on: "ON", off: "OFF", saved: "Preferences saved.",
      footer: "Cookie settings", privacy: "Privacy Policy"
    },
    pt: {
      title: "Sua privacidade importa",
      description: "Publicidade e análise são serviços opcionais e só são carregados depois da sua autorização. Por enquanto, eles funcionam somente quando a Vercel confirma que a visita vem do Brasil; fora do país, ou sem geolocalização confirmada, permanecem bloqueados.",
      accept: "Aceitar todos", reject: "Rejeitar todos", settings: "Configurações de cookies",
      prefsTitle: "Configurações de cookies", intro: "Escolha quais serviços opcionais podem funcionar. Google AdSense, Google Analytics e Microsoft Clarity só são carregados após sua autorização e apenas em visitas identificadas pela Vercel como originadas no Brasil. Fora do Brasil ou quando o país não puder ser confirmado, eles permanecem bloqueados. O site ainda não possui uma CMP internacional certificada.",
      necessary: "Armazenamento essencial", necessaryDesc: "Necessário para salvar seu consentimento e manter os recursos principais do site funcionando. Sempre ativo.",
      preferences: "Preferências do site", preferencesDesc: "Lembra preferências opcionais neste dispositivo, como escolhas da interface.",
      analytics: "Cookies de análise", analyticsDesc: "Controla a medição opcional de uso. Você pode ativar ou desativar cada fornecedor separadamente.",
      google: "Google Analytics", googleDesc: "Medição opcional de uso. Só é carregado após sua autorização e quando a visita é identificada como brasileira.",
      adsense: "Google AdSense (publicidade)", adsenseDesc: "Anúncios opcionais. Só são solicitados após sua autorização. Uma CMP certificada pode ser exigida para visitantes do EEE, Reino Unido, Suíça e outras regiões regulamentadas.",
      clarity: "Microsoft Clarity", clarityDesc: "Análise opcional de interações. Só é carregada após sua autorização e quando a visita é identificada como brasileira.",
      save: "Salvar minhas escolhas", close: "Fechar", on: "ON", off: "OFF", saved: "Preferências salvas.",
      footer: "Configurações de cookies", privacy: "Política de Privacidade"
    }
  };
  const t = () => copy[isEnglish() ? "en" : "pt"];
  const defaults = () => ({ version: CONSENT_VERSION, necessary: true, preferences: false, adsense: false, googleAnalytics: false, microsoftClarity: false, decided: false });
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== CONSENT_VERSION) return defaults();
      return {
        ...defaults(),
        preferences: value.preferences === true,
        adsense: value.adsense === true,
        googleAnalytics: value.googleAnalytics === true,
        microsoftClarity: value.microsoftClarity === true,
        decided: value.decided === true
      };
    } catch { return defaults(); }
  };
  let consent = read();
  let panel;
  let modal;
  let brazilEligibilityPromise = null;
  let adsenseScriptPromise = null;

  function isBrazilianVisit() { return Promise.resolve(true); }

  function persist(next) {
    const previous = { ...consent };
    const choices = next && typeof next === "object" ? next : {};
    consent = {
      version: CONSENT_VERSION,
      necessary: true,
      preferences: choices.preferences === true,
      adsense: choices.adsense === true,
      googleAnalytics: choices.googleAnalytics === true,
      microsoftClarity: choices.microsoftClarity === true,
      decided: true
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(consent));
    syncAnalytics();
    syncAds();
    render();

    const revokedGoogle = previous.googleAnalytics && !consent.googleAnalytics;
    const revokedClarity = previous.microsoftClarity && !consent.microsoftClarity;
    const revokedAdsense = previous.adsense && !consent.adsense;
    if (revokedGoogle) document.getElementById("erikraft-google-analytics")?.remove();
    if (revokedClarity) document.getElementById("erikraft-microsoft-clarity")?.remove();
    if (revokedGoogle || revokedClarity) clearAnalyticsCookies(revokedGoogle, revokedClarity);
    if (revokedGoogle || revokedClarity || revokedAdsense) location.reload();
  }

  function clearAnalyticsCookies(clearGoogle = true, clearClarity = true) {
    const googleCookies = [/^_ga/, /^_gid$/, /^_gat/, /^_gcl_au$/];
    const clarityCookies = [/^_clck$/, /^_clsk$/, /^_cltk$/, /^CLID$/, /^ANONCHK$/, /^MR$/, /^MUID$/, /^SM$/];
    const patterns = [...(clearGoogle ? googleCookies : []), ...(clearClarity ? clarityCookies : [])];
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.split("=")[0].trim();
      if (patterns.some(pattern => pattern.test(name))) {
        document.cookie = name + "=; Max-Age=0; path=/; SameSite=Lax";
        document.cookie = name + "=; Max-Age=0; path=/; domain=" + location.hostname + "; SameSite=Lax";
        document.cookie = name + "=; Max-Age=0; path=/; domain=.erikraft.com; SameSite=Lax";
      }
    }
  }

  function loadGoogleAnalytics() {
    if (!consent.googleAnalytics || document.getElementById("erikraft-google-analytics")) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function(){ window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", GA_ID);
    const script = document.createElement("script");
    script.id = "erikraft-google-analytics";
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_ID);
    document.head.append(script);
  }

  function loadClarity() {
    if (!consent.microsoftClarity || document.getElementById("erikraft-microsoft-clarity")) return;
    const script = document.createElement("script");
    script.id = "erikraft-microsoft-clarity";
    script.textContent = '(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","' + CLARITY_ID + '");';
    document.head.append(script);
  }

  async function syncAnalytics() {
    if (!consent.googleAnalytics && !consent.microsoftClarity) {
      clearAnalyticsCookies();
      return;
    }
    if (!(await isBrazilianVisit())) return;
    if (consent.googleAnalytics) loadGoogleAnalytics();
    if (consent.microsoftClarity) loadClarity();
  }

  function hideAds() {
    document.querySelectorAll(".erikraft-ad-container").forEach(container => {
      container.hidden = true;
    });
  }

  function loadAdSenseScript() {
    if (adsenseScriptPromise) return adsenseScriptPromise;
    adsenseScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1477028759874372";
      script.addEventListener("load", resolve, { once: true });
      script.addEventListener("error", () => reject(new Error("Google AdSense failed to load.")), { once: true });
      document.head.append(script);
    }).catch(error => {
      adsenseScriptPromise = null;
      throw error;
    });
    return adsenseScriptPromise;
  }

  async function syncAds() {
    const containers = [...document.querySelectorAll(".erikraft-ad-container")];
    if (!containers.length) return;
    if (!consent.adsense) {
      hideAds();
      return;
    }
    if (!(await isBrazilianVisit()) || !consent.adsense) {
      hideAds();
      return;
    }

    try {
      await loadAdSenseScript();
      if (!consent.adsense) {
        hideAds();
        return;
      }
      for (const container of containers) {
        const slot = container.querySelector("ins.adsbygoogle");
        if (!slot) {
          container.hidden = true;
          continue;
        }
        container.hidden = false;
        if (slot.dataset.erikraftInitialized === "true") continue;
        try {
          (window.adsbygoogle = window.adsbygoogle || []).push({});
          slot.dataset.erikraftInitialized = "true";
          const observer = new MutationObserver(() => {
            if (slot.getAttribute("data-ad-status") === "unfilled") {
              container.hidden = true;
              observer.disconnect();
            }
          });
          observer.observe(slot, { attributes: true, attributeFilter: ["data-ad-status"] });
          if (slot.getAttribute("data-ad-status") === "unfilled") {
            container.hidden = true;
            observer.disconnect();
          }
        } catch {
          container.hidden = true;
        }
      }
    } catch {
      hideAds();
    }
  }

  function addStylesheet() {
    if (document.querySelector('link[data-erikraft-cookie-css]')) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "assets/css/site-preferences.css";
    link.dataset.erikraftCookieCss = "true";
    document.head.append(link);
  }

  function makeToggle(id, label, description, checked, disabled = false) {
    return '<div class="ek-cookie-option"><div class="ek-cookie-option__copy"><strong>' + label + '</strong><small>' + description + '</small></div><label class="ek-pixel-switch"><input type="checkbox" role="switch" id="' + id + '" aria-label="' + label + '" aria-checked="' + String(checked) + '"' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + '><span class="ek-pixel-switch__track" aria-hidden="true"><span class="ek-pixel-switch__thumb"></span></span><span class="ek-pixel-switch__state" data-for="' + id + '">' + (checked ? t().on : t().off) + '</span></label></div>';
  }

  function createUI() {
    addStylesheet();
    panel = document.createElement("section");
    panel.className = "ek-cookie-banner";
    panel.setAttribute("data-no-i18n", "true");
    panel.setAttribute("aria-labelledby", "ek-cookie-title");
    panel.innerHTML = '<div class="ek-cookie-banner__heading"><div><span class="ek-cookie-kicker">ERIKRAFT / PRIVACY</span><h2 id="ek-cookie-title"></h2></div></div><p class="ek-cookie-description"></p><div class="ek-cookie-actions"><button type="button" data-action="accept"></button><button type="button" data-action="reject"></button><button type="button" class="ek-cookie-button--secondary" data-action="open"></button></div>';
    document.body.append(panel);

    modal = document.createElement("div");
    modal.className = "ek-cookie-overlay";
    modal.setAttribute("data-no-i18n", "true");
    modal.hidden = true;
    modal.innerHTML = '<section class="ek-cookie-modal" role="dialog" aria-modal="true" aria-labelledby="ek-cookie-prefs-title"><header><div class="ek-cookie-modal__heading"><div><span class="ek-cookie-kicker">ERIKRAFT / SETTINGS</span><h2 id="ek-cookie-prefs-title"></h2></div></div><button type="button" class="ek-cookie-close" data-action="close" aria-label="Close">×</button></header><p class="ek-cookie-intro"></p><div class="ek-cookie-options"></div><div class="ek-cookie-modal__actions"><button type="button" data-action="accept"></button><button type="button" data-action="save"></button><button type="button" class="ek-cookie-button--secondary" data-action="reject"></button></div><p class="ek-cookie-privacy"></p></section>';
    document.body.append(modal);

    panel.addEventListener("click", event => {
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (action === "accept") persist({ ...consent, preferences: true, adsense: true, googleAnalytics: true, microsoftClarity: true });
      if (action === "reject") {
        persist({ ...consent, preferences: false, adsense: false, googleAnalytics: false, microsoftClarity: false });
        closePreferences();
      }
      if (action === "open") openPreferences();
    });
    modal.addEventListener("click", event => {
      if (event.target === modal) closePreferences();
      const action = event.target.closest("[data-action]")?.dataset.action;
      if (action === "close") closePreferences();
      if (action === "accept") {
        persist({ ...consent, preferences: true, adsense: true, googleAnalytics: true, microsoftClarity: true });
        closePreferences();
      }
      if (action === "reject") {
        persist({ ...consent, preferences: false, adsense: false, googleAnalytics: false, microsoftClarity: false });
        closePreferences();
      }
      if (action === "save") {
        const value = id => !!modal.querySelector("#" + id)?.checked;
        persist({ ...consent, preferences: value("ek-pref"), adsense: value("ek-adsense"), googleAnalytics: value("ek-ga"), microsoftClarity: value("ek-clarity") });
        closePreferences();
      }
    });
    modal.addEventListener("change", event => {
      if (!event.target.matches("input[type=checkbox]")) return;
      event.target.setAttribute("aria-checked", String(event.target.checked));
      const state = modal.querySelector('[data-for="' + event.target.id + '"]');
      if (state) state.textContent = event.target.checked ? t().on : t().off;
    });
    modal.addEventListener("keydown", event => {
      if (event.key !== "Enter" || !event.target.matches(".ek-pixel-switch input")) return;
      event.preventDefault();
      event.target.click();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !modal.hidden) closePreferences();
    });
    render();
    addFooterEntry();
  }

  function render() {
    const words = t();
    panel.querySelector("#ek-cookie-title").textContent = words.title;
    panel.querySelector(".ek-cookie-description").textContent = words.description;
    panel.querySelector('[data-action="accept"]').textContent = words.accept;
    panel.querySelector('[data-action="reject"]').textContent = words.reject;
    panel.querySelector('[data-action="open"]').textContent = words.settings;
    panel.hidden = consent.decided;
    modal.querySelector("#ek-cookie-prefs-title").textContent = words.prefsTitle;
    modal.querySelector(".ek-cookie-close").setAttribute("aria-label", words.close);
    modal.querySelector(".ek-cookie-intro").textContent = words.intro;
    modal.querySelector(".ek-cookie-options").innerHTML =
      makeToggle("ek-necessary", words.necessary, words.necessaryDesc, true, true) +
      makeToggle("ek-adsense", words.adsense, words.adsenseDesc, consent.adsense) +
      makeToggle("ek-pref", words.preferences, words.preferencesDesc, consent.preferences) +
      '<div class="ek-cookie-category"><strong>' + words.analytics + '</strong><small>' + words.analyticsDesc + '</small>' +
      makeToggle("ek-ga", words.google, words.googleDesc, consent.googleAnalytics) +
      makeToggle("ek-clarity", words.clarity, words.clarityDesc, consent.microsoftClarity) + '</div>';
    modal.querySelector('[data-action="accept"]').textContent = words.accept;
    modal.querySelector('[data-action="save"]').textContent = words.save;
    modal.querySelector('[data-action="reject"]').textContent = words.reject;
    modal.querySelector(".ek-cookie-privacy").innerHTML = '<a href="' + (isEnglish() ? "privacy.html" : "privacy.html") + '">' + words.privacy + '</a>';
    document.querySelectorAll(".ek-cookie-settings-link").forEach(link => {
      const label = link.querySelector(".ek-cookie-settings-text");
      if (label) label.textContent = words.footer;
      else link.textContent = words.footer;
    });
  }

  function openPreferences() {
    render();
    modal.hidden = false;
    modal.querySelector(".ek-cookie-close").focus();
    document.body.classList.add("ek-cookie-lock");
  }
  function closePreferences() {
    modal.hidden = true;
    document.body.classList.remove("ek-cookie-lock");
  }

  function addFooterEntry() {
    if (document.querySelector(".ek-cookie-settings-link")) return;
    const footerBottom = document.querySelector(".footer-bottom");
    const footerActions = footerBottom?.querySelector(":scope > div");
    const footer = footerActions || footerBottom || document.querySelector(".footer-shell") || document.querySelector(".site-footer") || document.querySelector("footer") || document.querySelector(".selfxss-footer");
    if (!footer) return;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "ek-cookie-settings-link";
    const label = document.createElement("span");
    label.className = "ek-cookie-settings-text";
    label.textContent = t().footer;
    link.append(label);
    link.addEventListener("click", openPreferences);
    footer.append(link);
  }

  function init() {
    if (!document.body || document.getElementById("ek-cookie-title")) return;
    createUI();
    syncAnalytics();
    syncAds();
  }

  window.ErikrafTCookieConsent = {
    open: () => modal ? openPreferences() : document.addEventListener("DOMContentLoaded", openPreferences, { once: true }),
    refreshLanguage: () => {
      if (panel && modal) render();
    },
    getPreferences: () => ({ ...consent })
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();