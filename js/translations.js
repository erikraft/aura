(function () {
  const languageLabels = {
    br: {
      locale: "pt-BR",
      name: "Português",
      short: "PT",
      auto: "Automático",
      portfolio: "Portfólio Tech",
      disclaimer: "AURA é um experimento sonoro matemático original de ErikrafT.",
      footer: ["Explore AURA", "Jurídico", "ErikrafT"]
    },
    en: {
      locale: "en",
      name: "English",
      short: "EN",
      auto: "Automatic",
      portfolio: "Tech Portfolio",
      disclaimer: "AURA is an original mathematical sound experiment by ErikrafT.",
      footer: ["Explore AURA", "Legal", "ErikrafT"]
    }
  };
  const dictionaryCache = new Map();
  const textSelector = "h1,h2,h3,h4,p,button,a,label,li,small,summary,dt,dd,legend,th,td,caption,textarea,option,strong,.minecraft-server-kicker, .aura-scroll-hint span, .aura-player-head > span:first-child, .section-label";
  const translationExcludedSelector = ".lang-switcher,.nav-tech-link,.footer-column,.ek-cookie-banner,.ek-cookie-overlay,.ek-cookie-settings-link,[data-no-i18n]";
  let displayedLocale = null;

  function isTranslationExcluded(element) {
    return Boolean(element.closest(translationExcludedSelector));
  }

  function getPagePath() {
 let p=location.pathname.replace(/^\/(?:en|br)(?=\/)/,"");
 if(!p||p==="/")return "/index.html";
 p=p.replace(/index\.html$/i,"").replace(/\.html$/i,"/");
 if(!p.endsWith("/"))p+="/";
 return p;
}

  function annotateDocument(doc) {
    if (doc.body?.classList.contains("page-timeline")) return;

    const textIndexes = new Map();
    doc.querySelectorAll(textSelector).forEach((element) => {
      if (!element.textContent.trim() || element.closest("script,style,svg") || isTranslationExcluded(element)) return;
      // Never translate a label as a whole when it owns form controls.
      // Replacing label.innerHTML would recreate its select and detach listeners.
      if (element.matches("label") && element.querySelector("input,select,textarea,button")) return;
      if (element.hasAttribute("data-i18n")) return;
      if (element.parentElement?.closest(textSelector)) return;

      const tag = element.tagName.toLowerCase();
      const index = textIndexes.get(tag) || 0;
      textIndexes.set(tag, index + 1);
      element.dataset.i18n = `${tag}-${index}`;
    });

    ["aria-label", "placeholder", "title", "alt"].forEach((attribute) => {
      const indexes = new Map();
      doc.querySelectorAll(`[${attribute}]`).forEach((element) => {
        if (element.closest("script,style,svg") || isTranslationExcluded(element)) return;
        const tag = element.tagName.toLowerCase();
        const index = indexes.get(tag) || 0;
        indexes.set(tag, index + 1);
        const dataAttribute = {
          "aria-label": "i18nAria",
          placeholder: "i18nPlaceholder",
          title: "i18nTitle",
          alt: "i18nAlt"
        }[attribute];
        const explicitKeyAttribute = `data-${dataAttribute.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
        if (element.hasAttribute(explicitKeyAttribute)) return;
        element.dataset[dataAttribute] = `${attribute}-${tag}-${index}`;
      });
    });
  }

  async function getDictionary(locale) {
    const pageKey = `${locale}:${getPagePath()}`;
    if (dictionaryCache.has(pageKey)) return dictionaryCache.get(pageKey);

    const request = (async () => {
      const translatedPath = `/${locale}${getPagePath()}`;
      const response = await fetch(translatedPath, { credentials: "same-origin" });
      if (!response.ok) {
        throw new Error(`Could not load ${locale} translations for ${getPagePath()} (${response.status}).`);
      }

      const source = new DOMParser().parseFromString(await response.text(), "text/html");
      annotateDocument(source);
      const dictionary = {
        text: new Map(),
        aria: new Map(),
        placeholder: new Map(),
        title: new Map(),
        alt: new Map(),
        pageTitle: source.title,
        description: source.querySelector('meta[name="description"]')?.content
      };

      source.querySelectorAll("[data-i18n]").forEach((element) => {
        dictionary.text.set(element.dataset.i18n, element.innerHTML);
      });
      source.querySelectorAll("[data-i18n-aria]").forEach((element) => {
        dictionary.aria.set(element.dataset.i18nAria, element.getAttribute("aria-label"));
      });
      source.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
        dictionary.placeholder.set(element.dataset.i18nPlaceholder, element.getAttribute("placeholder"));
      });
      source.querySelectorAll("[data-i18n-title]").forEach((element) => {
        dictionary.title.set(element.dataset.i18nTitle, element.getAttribute("title"));
      });
      source.querySelectorAll("[data-i18n-alt]").forEach((element) => {
        dictionary.alt.set(element.dataset.i18nAlt, element.getAttribute("alt"));
      });
      return dictionary;
    })();

    dictionaryCache.set(pageKey, request);
    try {
      return await request;
    } catch (error) {
      dictionaryCache.delete(pageKey);
      throw error;
    }
  }

  function getCurrentLocale() {
    const path = window.location.pathname.toLowerCase();
    if (path.startsWith("/en/") || path === "/en") return "en";
    if (path.startsWith("/br/") || path === "/br") return "br";
    return document.documentElement.lang.toLowerCase().startsWith("en") ? "en" : "br";
  }

  async function resolvePreference(preference) {
 if(preference==="en")return "en";
 if(preference==="br"||preference==="pt"||preference==="pt-br")return "br";
 return (navigator.language||"").toLowerCase().startsWith("pt")?"br":"en";
}

  function setSelectedOption(locale, preference) {
    const labels = languageLabels[locale];
    document.querySelectorAll(".lang-switcher").forEach((switcher) => {
      const trigger = switcher.querySelector(".lang-trigger");
      if (!trigger) return;

      const selectedLanguage = preference === "auto" ? null : locale;
      const flag = selectedLanguage === "br" ? "/assets/img/brazil_flag.svg" : selectedLanguage === "en" ? "/assets/img/english_language_flag.svg" : null;
      trigger.replaceChildren();
      if (flag) {
        const image = document.createElement("img");
        image.src = flag;
        image.alt = "";
        image.className = "lang-flag-img";
        trigger.append(image);
      }
      const label = document.createElement("span");
      label.textContent = selectedLanguage ? languageLabels[selectedLanguage].short : labels.auto;
      trigger.append(label);
      trigger.setAttribute("aria-label", selectedLanguage ? languageLabels[selectedLanguage].name : labels.auto);

      switcher.querySelectorAll("[data-lang]").forEach((option) => {
        const active = option.dataset.lang === (selectedLanguage || "auto");
        option.classList.toggle("active", active);
        option.setAttribute("aria-selected", String(active));
        if (option.dataset.lang === "auto") {
          const optionText = option.querySelector("span");
          if (optionText) optionText.textContent = labels.auto;
        }
      });
    });
  }

  function buildLanguageDropdowns() {
    document.querySelectorAll(".lang-switcher").forEach((switcher, index) => {
      if (switcher.querySelector(".lang-trigger")) return;

      const options = [...switcher.querySelectorAll("[data-lang]")];
      if (!options.length) return;

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "lang-trigger";
      trigger.setAttribute("aria-haspopup", "listbox");
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-controls", `language-options-${index}`);

      const menu = document.createElement("div");
      menu.className = "lang-menu";
      menu.id = `language-options-${index}`;
      menu.setAttribute("role", "listbox");
      menu.hidden = true;

      options.forEach((option) => {
        const language = option.dataset.lang;
        const label = language === "br" ? "Português" : language === "en" ? "English" : "Automático";
        const locale = language === "br" ? "br" : language === "en" ? "en" : "auto";
        const flag = language === "br" ? "/assets/img/brazil_flag.svg" : language === "en" ? "/assets/img/english_language_flag.svg" : null;
        option.className = "lang-option";
        option.setAttribute("role", "option");
        option.replaceChildren();
        if (flag) {
          const image = document.createElement("img");
          image.src = flag;
          image.alt = "";
          image.className = "lang-flag-img";
          option.append(image);
        } else {
          const globe = document.createElement("i");
          globe.className = "fa-solid fa-earth-americas";
          globe.setAttribute("aria-hidden", "true");
          option.append(globe);
        }
        const text = document.createElement("span");
        text.textContent = label;
        option.append(text);
        option.dataset.language = locale;
        menu.append(option);
      });

      switcher.replaceChildren(trigger, menu);
      trigger.addEventListener("click", () => {
        const isOpen = trigger.getAttribute("aria-expanded") === "true";
        trigger.setAttribute("aria-expanded", String(!isOpen));
        menu.hidden = isOpen;
      });
      switcher.addEventListener("click", (event) => {
        const option = event.target.closest("[data-lang]");
        if (!option) return;
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
      });
      document.addEventListener("click", (event) => {
        if (!switcher.contains(event.target)) {
          menu.hidden = true;
          trigger.setAttribute("aria-expanded", "false");
        }
      });
      switcher.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          menu.hidden = true;
          trigger.setAttribute("aria-expanded", "false");
          trigger.focus();
        }
      });
    });
  }

  function addPortfolioNavigation(locale) {
    const nav = document.querySelector(".site-nav");
    if (!nav || nav.querySelector(".nav-tech-link")) return;
    const link = document.createElement("a");
    link.className = "nav-tech-link";
    link.href = "https://portfolio.erikraft.com/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = languageLabels[locale].portfolio;
    const cta = nav.querySelector(".nav-cta");
    nav.insertBefore(link, cta || nav.querySelector(".lang-switcher"));
  }

  function addFooterColumns(locale) {
 const shell=document.querySelector(".site-footer .footer-shell");if(!shell)return;
 const homePath=location.pathname==="/"||location.pathname==="/index.html"||location.pathname==="/br/"||location.pathname==="/en/";const prefix=locale==="en"?"/en/":"/br/";const homeLink=homePath?"":prefix;
 const groups=[[[locale==="en"?"Listen":"Ouvir",homeLink+"#experiencia"],[locale==="en"?"Equations":"Equações",homeLink+"#equacoes"],[locale==="en"?"About":"Sobre",homeLink+"#sobre"],[locale==="en"?"How the sound is generated":"Como o som é gerado",prefix+"como-o-som-e-gerado/"]],[[locale==="en"?"Privacy Policy":"Política de Privacidade",prefix+"privacy/"],[locale==="en"?"Terms of Use":"Termos de Uso",prefix+"terms/"]],[["Website","https://www.erikraft.com/"],["GitHub","https://github.com/erikraft/aura"],["YouTube","https://www.youtube.com/@ErikrafT"]]];
 groups.forEach((items,i)=>{let nav=shell.querySelectorAll(".footer-column")[i];if(!nav){nav=document.createElement("nav");nav.className="footer-column";shell.append(nav);}nav.setAttribute("aria-label",languageLabels[locale].footer[i]);let h=nav.querySelector("h2");if(!h){h=document.createElement("h2");nav.append(h);}h.textContent=languageLabels[locale].footer[i];nav.querySelectorAll("a").forEach((a,j)=>{const item=items[j];if(!item)return;a.textContent=item[0];a.href=item[1];if(item[1].startsWith("https://")){a.target="_blank";a.rel="noopener noreferrer";}else{a.removeAttribute("target");a.removeAttribute("rel");}});items.slice(nav.querySelectorAll("a").length).forEach(([label,href])=>{const a=document.createElement("a");a.href=href;a.textContent=label;if(href.startsWith("https://")){a.target="_blank";a.rel="noopener noreferrer";}nav.append(a);});});
}

  function updateSharedLabels(locale) {
    const text = languageLabels[locale];
    const portfolio = document.querySelector(".nav-tech-link");
    if (portfolio) portfolio.textContent = text.portfolio;

    const columns = document.querySelectorAll(".footer-column");
    columns.forEach((column, index) => {
      const heading = column.querySelector("h2");
      if (heading) heading.textContent = text.footer[index];
    });
    document.querySelectorAll(".footer-disclaimer").forEach((disclaimer) => {
      disclaimer.textContent = text.disclaimer;
    });
    addFooterColumns(locale);
  }

  let selectionGeneration=0;
  async function applyLanguage(locale, preference = locale) {
    const generation=++selectionGeneration;
    annotateDocument(document);
    const currentElements = [...document.querySelectorAll("[data-i18n]")].filter((element) => !isTranslationExcluded(element));

    if (locale !== displayedLocale) {
      const localeAttribute = `data-i18n-${locale}`;
      const hasCompleteInlineTranslations = currentElements.length > 0
        && [...currentElements].every((element) => element.hasAttribute(localeAttribute));
      const dictionary = hasCompleteInlineTranslations ? null : await getDictionary(locale);
      if(generation!==selectionGeneration)return;
      currentElements.forEach((element) => {
        const translation = element.getAttribute(localeAttribute) ?? dictionary?.text.get(element.dataset.i18n);
        if (translation !== undefined) element.innerHTML = translation;
      });
      const attributeGroups = [
        ["i18nAria", "aria-label", dictionary?.aria],
        ["i18nPlaceholder", "placeholder", dictionary?.placeholder],
        ["i18nTitle", "title", dictionary?.title],
        ["i18nAlt", "alt", dictionary?.alt]
      ];
      attributeGroups.forEach(([dataKey, attribute, translations]) => {
        document.querySelectorAll(`[data-${dataKey.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`).forEach((element) => {
          if (isTranslationExcluded(element)) return;
          const translation = translations?.get(element.dataset[dataKey]);
          if (translation !== undefined && translation !== null) element.setAttribute(attribute, translation);
        });
      });
      document.querySelectorAll("[data-i18n-src-br], [data-i18n-src-en]").forEach((element) => {
        if (isTranslationExcluded(element)) return;
        const source = element.getAttribute(`data-i18n-src-${locale}`);
        if (source) element.setAttribute("src", source);
      });
      document.querySelectorAll("[data-i18n-href-br], [data-i18n-href-en]").forEach((element) => {
        if (isTranslationExcluded(element)) return;
        const href = element.getAttribute(`data-i18n-href-${locale}`);
        if (href) element.setAttribute("href", href);
      });
      const root = document.documentElement;
      const titleAttribute = locale === "en" ? "titleEn" : "titleBr";
      if (root.dataset[titleAttribute]) document.title = root.dataset[titleAttribute];
      else if (dictionary?.pageTitle) document.title = dictionary.pageTitle;
      const description = document.querySelector('meta[name="description"]');
      const descriptionAttribute = locale === "en" ? "descriptionEn" : "descriptionBr";
      if (description && description.dataset[descriptionAttribute]) {
        description.content = description.dataset[descriptionAttribute];
      } else if (description && dictionary?.description) {
        description.content = dictionary.description;
      }
      displayedLocale = locale;
    }
    if(generation!==selectionGeneration)return;
    document.documentElement.lang = languageLabels[locale].locale;
    window.ErikrafTCookieConsent?.refreshLanguage?.();
    buildLanguageDropdowns();
    addPortfolioNavigation(locale);
    updateSharedLabels(locale);
    if (typeof window.refreshMinecraftServerLanguage === "function") {
      window.refreshMinecraftServerLanguage();
    }
    if (typeof window.refreshMinecraftCommandsLanguage === "function") {
      window.refreshMinecraftCommandsLanguage();
    }
    setSelectedOption(locale, preference);
    if (typeof window.refreshAllCounters === "function") window.refreshAllCounters();
    if (typeof window.refreshTimelineLanguage === "function") window.refreshTimelineLanguage();
    const playerButton=document.querySelector("#audio-play");if(playerButton){const playing=!!window.AuraAudio?.playing;const icon=playerButton.querySelector("#audio-play-icon");const label=playerButton.querySelector("span");if(icon)icon.className=playing?"fa-solid fa-pause":"fa-solid fa-play";if(label)label.textContent=playing?(locale==="en"?"Pause":"Pausar"):(locale==="en"?"Play":"Reproduzir");playerButton.setAttribute("aria-label",playing?(locale==="en"?"Pause audio":"Pausar áudio"):(locale==="en"?"Play audio":"Reproduzir áudio"));}const audioStatus=document.querySelector("#audio-status");if(audioStatus){const playing=!!window.AuraAudio?.playing;audioStatus.textContent=playing?(locale==="en"?"● PLAYING":"● REPRODUZINDO"):(locale==="en"?"● READY":"● PRONTO");}
  }

  async function initialize() {
    displayedLocale = getCurrentLocale();
    document.cookie = "erikraft_lang=; path=/; max-age=0; SameSite=Lax";
    buildLanguageDropdowns();
    let preference = null;
    try {
      preference = window.localStorage.getItem("erikraft_lang");
      if(!preference){const legacy=window.localStorage.getItem("aura-language");if(["pt","en","auto"].includes(legacy)){preference=legacy==="pt"?"br":legacy;window.localStorage.setItem("erikraft_lang",preference);}}
    } catch (error) {
      console.error("Could not read the saved language preference.", error);
    }

    const locale = preference ? await resolvePreference(preference) : getCurrentLocale();
    addPortfolioNavigation(locale);
    addFooterColumns(locale);
    setSelectedOption(locale, preference || locale);

    document.querySelectorAll(".lang-switcher [data-lang]").forEach((option) => {
      option.addEventListener("click", async (event) => {
        event.preventDefault();
        const selected = option.dataset.lang;
        const target = await resolvePreference(selected);
        const generation=++selectionGeneration;
        document.cookie = "erikraft_lang=; path=/; max-age=0; SameSite=Lax";
        try {
          window.localStorage.setItem("erikraft_lang", selected);
        } catch (error) {
          console.error("Could not save the language preference.", error);
        }
        try {
          if(generation===selectionGeneration)await applyLanguage(target, selected);
        } catch (error) {
          console.error("Could not apply the selected language without navigating.", error);
        }
      });
    });

    if (locale !== getCurrentLocale()) {
      try {
        await applyLanguage(locale, preference || locale);
      } catch (error) {
        console.error("Could not apply the saved language preference.", error);
      }
    } else {
      annotateDocument(document);
    }
  }

  window.ErikrafTTranslations = { languageLabels, initialize, applyLanguage };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
