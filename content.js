(function (window, document) {
  "use strict";

  const DEFAULT_SETTINGS = {
    enable_RegExp: true,
    enable_transDesc: true,
    enable_missedTerms: false,
    missedTerms: {}
  };

  const CONFIG = {
    LANG: "zh-CN",
    DEV: false,
    DESC_SELECTORS: {
      repository: ".f4.tmp-my-3"
    },
    OBSERVER_CONFIG: {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ["value", "placeholder", "aria-label", "data-confirm"]
    },
    TRANS_ENGINES: {
      iflyrec: {
        name: "讯飞听见",
        url: "https://fanyi.iflyrec.com/text-translate"
      }
    },
    STYLES: `
      :root {
        --ghc-primary-color: #1b95e0;
        --ghc-bg-color: #f8f9fa;
        --ghc-border-color: #e1e4e8;
        --ghc-button-bg: #f6f8fa;
      }

      .translate-button {
        color: var(--ghc-primary-color);
        font-size: small;
        cursor: pointer;
        margin-top: 5px;
        display: inline-block;
      }

      .translate-button[aria-disabled="true"] {
        cursor: wait;
        opacity: 0.7;
      }

      .translation-result {
        margin-top: 10px;
        padding: 8px;
        border: 1px solid var(--ghc-border-color);
        background-color: var(--ghc-button-bg);
        border-radius: 6px;
      }

      .translation-credit {
        font-size: small;
        color: var(--ghc-primary-color);
      }

      .translation-content {
        margin-top: 5px;
        white-space: pre-wrap;
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --ghc-primary-color: #58a6ff;
          --ghc-bg-color: #0d1117;
          --ghc-border-color: #30363d;
          --ghc-button-bg: #21262d;
        }
      }
    `
  };

  const State = {
    featureSet: {
      enable_RegExp: DEFAULT_SETTINGS.enable_RegExp,
      enable_transDesc: DEFAULT_SETTINGS.enable_transDesc,
      enable_missedTerms: DEFAULT_SETTINGS.enable_missedTerms
    },
    pageConfig: null,
    currentURL: window.location.href,
    transEngine: "iflyrec",
    mutationObserver: null,
    urlPollTimer: null,
    initDone: false
  };

  function storageGet(defaults) {
    return new Promise((resolve) => {
      chrome.storage.local.get(defaults, resolve);
    });
  }

  function storageSet(values) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set(values, () => {
        const runtimeError = chrome.runtime.lastError;

        if (runtimeError) {
          reject(new Error(runtimeError.message));
          return;
        }

        resolve();
      });
    });
  }

  function checkI18NLoaded() {
    if (typeof I18N === "undefined") {
      throw new Error("[GitHub 中文化] 词库文件 locals.js 未加载");
    }
  }

  function safe(fn, label) {
    return function (...args) {
      try {
        return fn.apply(this, args);
      } catch (error) {
        console.error(`[GitHub 中文化] ${label} 出错:`, error);
      }
    };
  }

  async function init() {
    checkI18NLoaded();
    await loadSettings();
    setupStorageListener();
    setupReactGlobalNavTranslation();
    initLangEnv();
    injectStyles();
    setupInitTrans();
    setupUrlChangeListener();
    setupTurboEvents();
    State.initDone = true;
  }

  async function loadSettings() {
    const values = await storageGet(DEFAULT_SETTINGS);

    State.featureSet.enable_RegExp = Boolean(values.enable_RegExp);
    State.featureSet.enable_transDesc = Boolean(values.enable_transDesc);
    State.featureSet.enable_missedTerms = Boolean(values.enable_missedTerms);
    MissedTermsManager.data = values.missedTerms || {};
  }

  function setupStorageListener() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") {
        return;
      }

      let shouldRetranslate = false;

      Object.keys(State.featureSet).forEach((key) => {
        if (changes[key]) {
          State.featureSet[key] = Boolean(changes[key].newValue);
          shouldRetranslate = true;
        }
      });

      if (changes.missedTerms) {
        MissedTermsManager.data = changes.missedTerms.newValue || {};
      }

      if (changes.enable_transDesc && !changes.enable_transDesc.newValue) {
        document.querySelectorAll(".translate-button").forEach((button) => button.remove());
      }

      if (shouldRetranslate && State.pageConfig && document.body) {
        runPageTranslations();
      }
    });
  }

  function initLangEnv() {
    document.documentElement.lang = CONFIG.LANG;

    const langObserver = new MutationObserver(() => {
      if (document.documentElement.lang === "en") {
        document.documentElement.lang = CONFIG.LANG;
      }
    });

    langObserver.observe(document.documentElement, { attributeFilter: ["lang"] });
  }

  function injectStyles() {
    const style = document.createElement("style");
    style.textContent = CONFIG.STYLES;
    (document.head || document.documentElement).append(style);
  }

  function setupInitTrans() {
    function doInitTrans() {
      updatePageConfig("首次载入");
      runPageTranslations();
      setupMutationObserver();
    }

    if (document.readyState === "interactive" || document.readyState === "complete") {
      doInitTrans();
    } else {
      window.addEventListener("DOMContentLoaded", doInitTrans, { once: true });
    }
  }

  function setupUrlChangeListener() {
    window.addEventListener("popstate", handleUrlChange);
    window.addEventListener("hashchange", handleUrlChange);
    State.urlPollTimer = window.setInterval(handleUrlChange, 500);
  }

  function handleUrlChange() {
    const currentURL = window.location.href;

    if (currentURL === State.currentURL) {
      return;
    }

    State.currentURL = currentURL;
    updatePageConfig("URL变化");

    if (State.mutationObserver) {
      State.mutationObserver.disconnect();
    }

    runPageTranslations();
    setupMutationObserver();
  }

  function setupTurboEvents() {
    document.addEventListener("turbo:load", handleTurboLoad);
    document.addEventListener("turbo:render", handleTurboLoad);
  }

  function handleTurboLoad() {
    handleUrlChange();

    if (!State.pageConfig) {
      updatePageConfig("Turbo加载");
    }

    runPageTranslations();
  }

  function runPageTranslations() {
    if (!State.pageConfig || !document.body) {
      return;
    }

    transTitle();
    transBySelector();
    safe(traverseNode, "页面遍历")(document.body);

    const pageType = State.pageConfig.currentPageType;
    if (State.featureSet.enable_transDesc && CONFIG.DESC_SELECTORS[pageType]) {
      transDesc(CONFIG.DESC_SELECTORS[pageType]);
    }
  }

  function updatePageConfig(trigger) {
    const newType = detectPageType();

    if (!newType) {
      State.pageConfig = null;
    } else if (newType !== State.pageConfig?.currentPageType) {
      State.pageConfig = buildPageConfig(newType);
    } else {
      State.pageConfig.currentPath = window.location.pathname;
    }

    if (CONFIG.DEV) {
      console.log(`[GitHub 中文化] ${trigger}触发, 页面类型为 ${State.pageConfig?.currentPageType || "无"}`);
    }
  }

  function buildPageConfig(pageType) {
    return {
      currentPageType: pageType,
      currentPath: window.location.pathname,
      titleStaticDict: I18N[CONFIG.LANG][pageType]?.title?.static || {},
      titleRegexpRules: I18N[CONFIG.LANG][pageType]?.title?.regexp || [],
      staticDict: {
        ...I18N[CONFIG.LANG].public.static,
        ...(I18N[CONFIG.LANG][pageType]?.static || {})
      },
      regexpRules: [
        ...(I18N[CONFIG.LANG][pageType]?.regexp || []),
        ...(I18N[CONFIG.LANG].public.regexp || [])
      ],
      ignoreMutationSelectors: [
        ...(I18N.conf.ignoreMutationSelectorPage["*"] || []),
        ...(I18N.conf.ignoreMutationSelectorPage[pageType] || [])
      ].join(", "),
      ignoreSelectors: [
        ...(I18N.conf.ignoreSelectorPage["*"] || []),
        ...(I18N.conf.ignoreSelectorPage[pageType] || [])
      ].join(", "),
      characterData: (I18N.conf.characterDataPage || []).includes(pageType),
      transSelectors: [
        ...(I18N[CONFIG.LANG].public.selector || []),
        ...(I18N[CONFIG.LANG][pageType]?.selector || [])
      ]
    };
  }

  function detectPageType() {
    const url = new URL(window.location.href);
    const { hostname, pathname } = url;

    if (hostname !== "github.com") {
      return false;
    }

    const isLogin = document.body?.classList.contains("logged-in") || false;
    const metaLocation = document.head?.querySelector('meta[name="analytics-location"]')?.content || "";
    const isSession = document.body?.classList.contains("session-authentication") || false;
    const isHomepage = pathname === "/";
    const isProfile = document.body?.classList.contains("page-profile") || metaLocation === "/<user-name>";
    const isRepository = /\/<user-name>\/<repo-name>/.test(metaLocation);
    const isOrganization = /\/<org-login>/.test(metaLocation) || /^\/(?:orgs|organizations)/.test(pathname);

    let pageType;

    switch (true) {
      case isSession:
        pageType = "session-authentication";
        break;
      case isProfile: {
        const tabParam = new URLSearchParams(url.search).get("tab");
        pageType = pathname.includes("/stars")
          ? "page-profile/stars"
          : tabParam
            ? `page-profile/${tabParam}`
            : "page-profile";
        break;
      }
      case isHomepage:
        pageType = isLogin ? "dashboard" : "homepage";
        break;
      case isRepository: {
        const repoMatch = pathname.match(I18N.conf.rePagePathRepo);
        pageType = repoMatch ? `repository/${repoMatch[1]}` : "repository";
        break;
      }
      case isOrganization: {
        const orgMatch = pathname.match(I18N.conf.rePagePathOrg);
        pageType = orgMatch ? `orgs/${orgMatch[1] || orgMatch.slice(-1)[0]}` : "orgs";
        break;
      }
      default: {
        const pathMatch = pathname.match(I18N.conf.rePagePath);
        pageType = pathMatch ? (pathMatch[1] || pathMatch.slice(-1)[0]) : false;
      }
    }

    if (pageType === false || !I18N[CONFIG.LANG]?.[pageType]) {
      if (CONFIG.DEV) {
        console.warn("[GitHub 中文化] 未识别页面类型", { href: window.location.href, pageType });
      }
      return false;
    }

    return pageType;
  }

  function isReactGlobalNavPortalNode(node) {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    const portalRoot = element?.closest?.("#__primerPortalRoot__");

    if (!portalRoot) {
      return false;
    }

    const portal = element.closest?.('[data-component="Portal"]')
      || element.querySelector?.('[data-component="Portal"]')
      || portalRoot;

    if (portal.matches?.("#search-suggestions-dialog") || portal.querySelector?.("#search-suggestions-dialog")) {
      return true;
    }

    const referenceAttributes = ["aria-labelledby", "aria-describedby", "aria-controls", "aria-owns"];
    const referenceElements = [
      portal,
      ...(portal.querySelectorAll?.(referenceAttributes.map((attribute) => `[${attribute}]`).join(", ")) || [])
    ];

    for (const referenceElement of referenceElements) {
      for (const attribute of referenceAttributes) {
        const ids = referenceElement.getAttribute?.(attribute)?.split(/\s+/) || [];

        if (ids.some((id) => document.getElementById(id)?.closest?.("header.GlobalNav"))) {
          return true;
        }
      }
    }

    const portalIds = new Set([
      portal.id,
      ...Array.from(portal.querySelectorAll?.("[id]") || [], (item) => item.id)
    ].filter(Boolean));

    if (portalIds.size) {
      const headerReferences = document.querySelectorAll(
        "header.GlobalNav [aria-describedby], header.GlobalNav [aria-controls], header.GlobalNav [aria-owns]"
      );

      for (const headerReference of headerReferences) {
        for (const attribute of ["aria-describedby", "aria-controls", "aria-owns"]) {
          const ids = headerReference.getAttribute(attribute)?.split(/\s+/) || [];

          if (ids.some((id) => portalIds.has(id))) {
            return true;
          }
        }
      }
    }

    const hasControlledSurface = portal.matches?.('[role="menu"], [role="dialog"], [role="tooltip"]')
      || portal.querySelector?.('[role="menu"], [role="dialog"], [role="tooltip"]');

    return Boolean(hasControlledSurface && document.activeElement?.closest?.("header.GlobalNav, qbsearch-input"));
  }

  function setupReactGlobalNavTranslation() {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return;
    }

    const labels = I18N.conf.reactGlobalNavLabels || {};
    const dataContentLabelSelector = 'header.GlobalNav [data-component="text"][data-content]';
    const portalSurfaceSelector = '#__primerPortalRoot__ [role="menu"], #__primerPortalRoot__ [role="dialog"], #__primerPortalRoot__ [role="tooltip"]';
    const searchSurfaceSelector = "qbsearch-input";
    const searchModuleSelector = 'header.GlobalNav [class*="Search-module__"]';
    const unsafeTextSelector = [
      "textarea",
      '[contenteditable="true"]',
      "code",
      "pre",
      "kbd",
      "svg",
      "img",
      "canvas",
      "video"
    ].join(", ");
    const searchSelector = `${searchModuleSelector}, ${searchSurfaceSelector}, #__primerPortalRoot__ [role="dialog"]`;
    const translatableAttributeNames = ["title", "aria-label", "data-visible-text", "placeholder"];
    const reactGlobalNavIdleMs = 700;
    const reactGlobalNavRetryMs = 400;

    let timer = null;
    let headerObserver = null;
    let lastReactGlobalNavMutationAt = Date.now();
    let lastReactGlobalNavPortalMutationAt = Date.now();
    const observedSurfaces = new WeakSet();

    function isReactGlobalNavSearchActive() {
      const active = document.activeElement;
      return Boolean(active?.closest?.(searchSelector) || document.querySelector('#__primerPortalRoot__ [role="dialog"]'));
    }

    function isReactGlobalNavSurfaceIdle(surfaceType = "header") {
      const lastMutationAt = surfaceType === "portal"
        ? lastReactGlobalNavPortalMutationAt
        : lastReactGlobalNavMutationAt;

      return Date.now() - lastMutationAt >= reactGlobalNavIdleMs;
    }

    function canTranslateReactGlobalNavHeader() {
      return document.readyState === "complete"
        && isReactGlobalNavSurfaceIdle("header")
        && !isReactGlobalNavSearchActive();
    }

    function findStaticGlobalNavLabel(source) {
      const locale = I18N["zh-CN"] || I18N.zh;

      if (!locale) {
        return null;
      }

      for (const section of Object.values(locale)) {
        const label = section?.static?.[source];

        if (typeof label === "string" && label && label !== source) {
          return label;
        }
      }

      return null;
    }

    function findRegexpGlobalNavLabel(source) {
      const locale = I18N["zh-CN"] || I18N.zh;

      if (!locale) {
        return null;
      }

      for (const section of Object.values(locale)) {
        for (const [pattern, replacement] of section?.regexp || []) {
          const match = source.match(pattern);

          if (!match || match.index !== 0 || match[0] !== source) {
            continue;
          }

          const label = source.replace(pattern, replacement);

          if (label !== source) {
            return label;
          }
        }
      }

      return null;
    }

    function resolveReactGlobalNavLabel(source) {
      return labels[source] || findStaticGlobalNavLabel(source) || findRegexpGlobalNavLabel(source);
    }

    function normalizeReactGlobalNavText(text) {
      return text?.replace(/\s+/g, " ").trim();
    }

    function translateReactGlobalNavText(text) {
      const source = normalizeReactGlobalNavText(text);
      return source ? resolveReactGlobalNavLabel(source) : null;
    }

    function translateReactGlobalNavElement(element, source) {
      const label = translateReactGlobalNavText(source ?? element.textContent);

      if (label && element.textContent !== label) {
        element.textContent = label;
      }
    }

    function shouldSkipReactGlobalNavNode(node) {
      const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;

      if (!element) {
        return true;
      }

      if (element.closest?.(unsafeTextSelector)) {
        return true;
      }

      if (element.closest?.(searchModuleSelector)) {
        return true;
      }

      if (element.closest?.(searchSurfaceSelector)) {
        return true;
      }

      return false;
    }

    function translateReactGlobalNavAttributes(element) {
      translatableAttributeNames.forEach((attributeName) => {
        const value = element.getAttribute?.(attributeName);
        const label = translateReactGlobalNavText(value);

        if (label && value !== label) {
          element.setAttribute(attributeName, label);
        }
      });
    }

    function translateReactGlobalNavTextNode(node) {
      const label = translateReactGlobalNavText(node.data);

      if (label) {
        node.data = node.data.replace(node.data.trim(), label);
      }
    }

    function translateReactGlobalNavSurface(surface) {
      if (!surface || shouldSkipReactGlobalNavNode(surface)) {
        return;
      }

      if (surface.nodeType === Node.ELEMENT_NODE) {
        translateReactGlobalNavAttributes(surface);
      }

      const walker = document.createTreeWalker(
        surface,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        {
          acceptNode(node) {
            return shouldSkipReactGlobalNavNode(node)
              ? NodeFilter.FILTER_REJECT
              : NodeFilter.FILTER_ACCEPT;
          }
        }
      );

      let node;

      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          translateReactGlobalNavAttributes(node);
        } else if (node.nodeType === Node.TEXT_NODE) {
          translateReactGlobalNavTextNode(node);
        }
      }
    }

    function translateReactGlobalNavHeader() {
      const header = document.querySelector("header.GlobalNav");

      if (!header) {
        return true;
      }

      if (!canTranslateReactGlobalNavHeader()) {
        return false;
      }

      document.querySelectorAll(dataContentLabelSelector).forEach((element) => {
        if (!shouldSkipReactGlobalNavNode(element)) {
          translateReactGlobalNavElement(element, element.getAttribute("data-content"));
        }
      });

      translateReactGlobalNavSurface(header);
      return true;
    }

    function isReactGlobalNavSearchPortal(surface) {
      return surface.matches?.('[role="dialog"]')
        || Boolean(surface.querySelector?.('#search-suggestions-dialog, qbsearch-input, [role="dialog"]'));
    }

    function translateReactGlobalNavPortals() {
      const surfaces = Array.from(document.querySelectorAll(portalSurfaceSelector)).filter(isReactGlobalNavPortalNode);

      if (!surfaces.length) {
        return true;
      }

      let searchPortalPending = false;

      surfaces.forEach((surface) => {
        if (isReactGlobalNavSearchPortal(surface) && !isReactGlobalNavSurfaceIdle("portal")) {
          searchPortalPending = true;
          return;
        }

        translateReactGlobalNavSurface(surface);
      });

      return !searchPortalPending;
    }

    function translateReactGlobalNavLabels(options = { requireSettledHeader: true }) {
      observeReactGlobalNav();
      const headerTranslated = translateReactGlobalNavHeader();
      const portalsTranslated = translateReactGlobalNavPortals();

      if ((options.requireSettledHeader && !headerTranslated) || !portalsTranslated) {
        scheduleReactGlobalNavTranslation(reactGlobalNavRetryMs, options);
      }
    }

    function scheduleReactGlobalNavTranslation(delay = 800, options = {}) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => translateReactGlobalNavLabels(options), delay);
    }

    function scheduleReactGlobalNavSeries() {
      [800, 1600, 3000].forEach((delay) => {
        window.setTimeout(translateReactGlobalNavLabels, delay);
      });
    }

    function recordReactGlobalNavMutation(surface) {
      if (surface?.id === "__primerPortalRoot__" || surface?.closest?.("#__primerPortalRoot__")) {
        lastReactGlobalNavPortalMutationAt = Date.now();
        return;
      }

      lastReactGlobalNavMutationAt = Date.now();
    }

    function observeReactGlobalNav() {
      if (!headerObserver) {
        headerObserver = new MutationObserver((mutations) => {
          mutations.forEach((mutation) => recordReactGlobalNavMutation(mutation.target));
          translateReactGlobalNavPortals();
          scheduleReactGlobalNavTranslation(reactGlobalNavRetryMs, { requireSettledHeader: true });
        });
      }

      [
        document.querySelector("header.GlobalNav"),
        document.querySelector("#__primerPortalRoot__")
      ].forEach((surface) => {
        if (!surface || observedSurfaces.has(surface)) {
          return;
        }

        observedSurfaces.add(surface);
        recordReactGlobalNavMutation(surface);
        headerObserver.observe(surface, {
          childList: true,
          subtree: true,
          characterData: true
        });
      });
    }

    function startReactGlobalNavTranslation() {
      observeReactGlobalNav();
      scheduleReactGlobalNavSeries();
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startReactGlobalNavTranslation, { once: true });
    } else {
      startReactGlobalNavTranslation();
    }

    window.addEventListener("turbo:load", scheduleReactGlobalNavSeries);
    window.addEventListener("urlchange", scheduleReactGlobalNavSeries);

    ["click", "focusin", "focusout", "pointerover"].forEach((eventName) => {
      document.addEventListener(
        eventName,
        () => scheduleReactGlobalNavTranslation(reactGlobalNavRetryMs, { requireSettledHeader: true }),
        true
      );
    });
  }

  function setupMutationObserver() {
    let previousURL = window.location.href;

    if (State.mutationObserver) {
      State.mutationObserver.disconnect();
    }

    if (!document.body) {
      return;
    }

    State.mutationObserver = new MutationObserver(
      safe((mutations) => {
        const currentURL = window.location.href;

        if (currentURL !== previousURL) {
          previousURL = currentURL;
          State.currentURL = currentURL;
          updatePageConfig("URL变化 (MutationObserver)");
        }

        if (State.pageConfig) {
          processMutations(mutations);
        }
      }, "MutationObserver")
    );

    State.mutationObserver.observe(document.body, CONFIG.OBSERVER_CONFIG);
  }

  function shouldIgnoreMutationNode(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;

    if (!element) {
      return true;
    }

    const ignoredSelectors = State.pageConfig?.ignoreMutationSelectors;

    if (ignoredSelectors && element.closest?.(ignoredSelectors)) {
      return true;
    }

    return isReactGlobalNavPortalNode(element);
  }

  function processMutations(mutations) {
    const nodesToProcess = new Set();

    mutations.forEach(({ target, addedNodes, type }) => {
      if (type === "childList" && addedNodes.length > 0) {
        addedNodes.forEach((node) => {
          if (!shouldIgnoreMutationNode(node)) {
            nodesToProcess.add(node);
          }
        });
      } else if (type === "attributes") {
        if (!shouldIgnoreMutationNode(target)) {
          nodesToProcess.add(target);
        }
      } else if (type === "characterData" && State.pageConfig.characterData) {
        if (!shouldIgnoreMutationNode(target)) {
          nodesToProcess.add(target);
        }
      }
    });

    const topNodes = new Set();

    nodesToProcess.forEach((node) => {
      let ancestor = node.parentElement;

      while (ancestor) {
        if (nodesToProcess.has(ancestor)) {
          return;
        }

        ancestor = ancestor.parentElement;
      }

      topNodes.add(node);
    });

    topNodes.forEach((node) => traverseNode(node));
  }

  function traverseNode(rootNode) {
    const start = performance.now();

    if (rootNode.nodeType === Node.TEXT_NODE) {
      handleTextNode(rootNode);
      return;
    }

    const treeWalker = document.createTreeWalker(
      rootNode,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (
            node.nodeType === Node.ELEMENT_NODE
            && State.pageConfig.ignoreSelectors
            && node.matches(State.pageConfig.ignoreSelectors)
          ) {
            return NodeFilter.FILTER_REJECT;
          }

          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let currentNode;

    while ((currentNode = treeWalker.nextNode())) {
      if (currentNode.nodeType === Node.ELEMENT_NODE) {
        handleElementNode(currentNode);
      } else if (currentNode.nodeType === Node.TEXT_NODE) {
        handleTextNode(currentNode);
      }
    }

    const duration = performance.now() - start;

    if (duration > 10 && CONFIG.DEV) {
      console.log(`[GitHub 中文化] 节点遍历耗时: ${duration.toFixed(2)}ms`);
    }
  }

  function handleTextNode(node) {
    if (node.length > 500) {
      return;
    }

    transElementAttrs(node, "data");
  }

  function handleElementNode(node) {
    const tag = node.tagName;

    if (tag === "RELATIVE-TIME") {
      if (node.shadowRoot) {
        transTimeElement(node.shadowRoot);
      }

      return;
    }

    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (["button", "submit", "reset"].includes(node.type)) {
        transElementAttrs(node.dataset, "confirm");
        transElementAttrs(node, "value");
      } else {
        transElementAttrs(node, "placeholder");
      }

      return;
    }

    if (tag === "OPTGROUP") {
      transElementAttrs(node, "label");
      return;
    }

    if (tag === "BUTTON") {
      transElementAttrs(node, ["title", "cancelConfirmText"]);
      transElementAttrs(node.dataset, [
        "confirm",
        "confirmText",
        "confirmCancelText",
        "disableWith",
        "visibleText"
      ]);
    }

    if (tag === "A" || tag === "SPAN") {
      transElementAttrs(node, "title");
      transElementAttrs(node.dataset, "visibleText");
    }

    if (/tooltipped/.test(node.className)) {
      transElementAttrs(node, "ariaLabel");
    }
  }

  function transTitle() {
    const text = document.title;
    let result = State.pageConfig.titleStaticDict[text] || "";

    if (!result) {
      for (const [pattern, replacement] of State.pageConfig.titleRegexpRules) {
        result = text.replace(pattern, replacement);

        if (result !== text) {
          break;
        }
      }
    }

    if (result) {
      document.title = result;
    }
  }

  function transTimeElement(element) {
    const text = element.textContent;

    if (!text) {
      return;
    }

    const result = text.replace(/^on/, "");

    if (result !== text) {
      element.textContent = result;
    }
  }

  function transElementAttr(target, attrName) {
    const text = target?.[attrName];

    if (!text) {
      return;
    }

    const result = transText(text);

    if (result) {
      target[attrName] = result;
    }
  }

  function transElementAttrs(target, attrs) {
    const attrList = Array.isArray(attrs) ? attrs : [attrs];
    attrList.forEach((attrName) => transElementAttr(target, attrName));
  }

  function transBySelector() {
    State.pageConfig.transSelectors?.forEach(([selector, result]) => {
      const element = document.querySelector(selector);

      if (element) {
        element.textContent = result;
      }
    });
  }

  function transText(text) {
    if (
      /^[\s0-9]*$/.test(text)
      || /^[\u4e00-\u9fa5]+$/.test(text)
      || !/[a-zA-Z,.]/.test(text)
    ) {
      return false;
    }

    const trimmedText = text.trim();
    const cleanedText = trimmedText.replace(/\xa0|[\s]+/g, " ");
    const result = fetchTransResult(cleanedText);

    if (result && result !== cleanedText) {
      return text.replace(trimmedText, result);
    }

    return false;
  }

  function fetchTransResult(text) {
    if (!State.pageConfig) {
      return false;
    }

    const staticResult = State.pageConfig.staticDict[text];

    if (typeof staticResult === "string") {
      MissedTermsManager.cleanup(text, State.pageConfig.currentPath);
      return staticResult;
    }

    if (State.featureSet.enable_RegExp) {
      for (const [pattern, replacement] of State.pageConfig.regexpRules) {
        const result = text.replace(pattern, replacement);

        if (result !== text) {
          MissedTermsManager.cleanup(text, State.pageConfig.currentPath);
          return result;
        }
      }
    }

    if (State.featureSet.enable_missedTerms) {
      MissedTermsManager.record(text, State.pageConfig.currentPath);
    }

    return false;
  }

  function transDesc(selector) {
    const element = document.querySelector(selector);

    if (!element) {
      return;
    }

    const nextSibling = element.nextElementSibling;

    if (nextSibling?.classList?.contains("translate-button")) {
      return;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.classList.add("translate-button");
    button.textContent = "翻译";
    element.after(button);
    button.addEventListener("click", () => handleTransClick(button, element));
  }

  function handleTransClick(button, element) {
    if (button.getAttribute("aria-disabled") === "true") {
      return;
    }

    const descText = element.textContent.trim();

    if (!descText) {
      return;
    }

    button.setAttribute("aria-disabled", "true");
    button.textContent = "翻译中...";

    requestRemoteTrans(descText)
      .then((result) => {
        showTransResult(element, button, result);
      })
      .catch((error) => {
        console.error("[GitHub 中文化] 翻译失败:", error);
        button.removeAttribute("aria-disabled");
        button.textContent = "重试翻译";
      });
  }

  function showTransResult(element, button, result) {
    const { name, url } = CONFIG.TRANS_ENGINES[State.transEngine];
    const resultContainer = document.createElement("div");
    const credit = document.createElement("span");
    const link = document.createElement("a");
    const content = document.createElement("div");

    resultContainer.className = "translation-result";
    credit.className = "translation-credit";
    link.href = url;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = name;
    credit.append("由 ", link, " 翻译");
    content.className = "translation-content";
    content.textContent = result;
    resultContainer.append(credit, document.createElement("br"), content);

    button.remove();
    element.after(resultContainer);
  }

  function requestRemoteTrans(text) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        {
          type: "remoteTranslate",
          engine: State.transEngine,
          text
        },
        (response) => {
          const runtimeError = chrome.runtime.lastError;

          if (runtimeError) {
            reject(new Error(runtimeError.message));
            return;
          }

          if (response?.ok) {
            resolve(response.result);
            return;
          }

          reject(new Error(response?.error || "翻译请求失败"));
        }
      );
    });
  }

  const MissedTermsManager = {
    data: {},

    record(text, path) {
      if (!path) {
        return false;
      }

      if (!this.data[path]) {
        this.data[path] = {};
      }

      if (!(text in this.data[path])) {
        this.data[path][text] = "";
        this.save();
        return true;
      }

      return false;
    },

    cleanup(text, path) {
      if (!path) {
        return false;
      }

      if (this.data[path] && text in this.data[path]) {
        delete this.data[path][text];

        if (Object.keys(this.data[path]).length === 0) {
          delete this.data[path];
        }

        this.save();
        return true;
      }

      return false;
    },

    save() {
      storageSet({ missedTerms: this.data }).catch((error) => {
        console.error("[GitHub 中文化] 保存未命中词条失败:", error);
      });
    }
  };

  init().catch((error) => {
    console.error("[GitHub 中文化] 初始化失败:", error);
  });
})(window, document);
