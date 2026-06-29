const TRANSLATION_ENGINES = {
  iflyrec: {
    name: "讯飞听见",
    urlApi: "https://fanyi.iflyrec.com/TJHZTranslationService/v2/textAutoTranslation",
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    getRequestData: (text) => ({
      from: 2,
      to: 1,
      type: 1,
      contents: [{ text }]
    }),
    responseIdentifier: "biz[0]?.sectionResult[0]?.dst"
  }
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "remoteTranslate") {
    return false;
  }

  translateText(message)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));

  return true;
});

async function translateText(message) {
  const engine = TRANSLATION_ENGINES[message.engine || "iflyrec"];
  const text = typeof message.text === "string" ? message.text.trim() : "";

  if (!engine) {
    throw new Error("未知翻译引擎");
  }

  if (!text) {
    throw new Error("翻译文本为空");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(engine.urlApi, {
      method: engine.method,
      headers: engine.headers,
      body: JSON.stringify(engine.getRequestData(text)),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`翻译接口返回 ${response.status}`);
    }

    const data = await response.json();
    const result = getNestedProperty(data, engine.responseIdentifier);

    if (!result) {
      throw new Error("翻译结果无效");
    }

    return result;
  } finally {
    clearTimeout(timeoutId);
  }
}

function getNestedProperty(obj, path) {
  const cleanPath = path.replace(/\?\./g, ".");

  return cleanPath.split(".").reduce((acc, part) => {
    if (!acc) {
      return undefined;
    }

    const match = part.match(/^(\w+)(?:\[(\d+)\])?$/);
    if (!match) {
      return undefined;
    }

    const key = match[1];
    const index = match[2];

    return index !== undefined ? acc[key]?.[index] : acc[key];
  }, obj);
}
