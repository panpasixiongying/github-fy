const DEFAULT_SETTINGS = {
  enable_RegExp: true,
  enable_transDesc: true,
  enable_missedTerms: false,
  missedTerms: {}
};

const settingIds = ["enable_RegExp", "enable_transDesc", "enable_missedTerms"];

document.addEventListener("DOMContentLoaded", init);

async function init() {
  const values = await storageGet(DEFAULT_SETTINGS);

  settingIds.forEach((id) => {
    const input = document.getElementById(id);
    input.checked = Boolean(values[id]);
    input.addEventListener("change", () => {
      storageSet({ [id]: input.checked });
    });
  });

  updateStats(values.missedTerms || {});

  document.getElementById("exportTerms").addEventListener("click", exportTerms);
  document.getElementById("clearTerms").addEventListener("click", clearTerms);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") {
      return;
    }

    settingIds.forEach((id) => {
      if (changes[id]) {
        document.getElementById(id).checked = Boolean(changes[id].newValue);
      }
    });

    if (changes.missedTerms) {
      updateStats(changes.missedTerms.newValue || {});
    }
  });
}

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

function updateStats(data) {
  const paths = Object.keys(data);
  const totalTerms = paths.reduce((sum, path) => sum + Object.keys(data[path] || {}).length, 0);
  const stats = document.getElementById("stats");
  const exportButton = document.getElementById("exportTerms");
  const clearButton = document.getElementById("clearTerms");

  stats.textContent = `${paths.length} 个页面，${totalTerms} 条词`;
  exportButton.disabled = totalTerms === 0;
  clearButton.disabled = totalTerms === 0;
}

async function exportTerms() {
  const { missedTerms } = await storageGet({ missedTerms: {} });
  const paths = Object.keys(missedTerms || {});
  const totalTerms = paths.reduce((sum, path) => sum + Object.keys(missedTerms[path] || {}).length, 0);
  const payload = {
    metadata: {
      exportedAt: new Date().toISOString(),
      version: "1.0",
      totalPaths: paths.length,
      totalTerms
    },
    data: missedTerms || {}
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = `GitHub_未命中词条_${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function clearTerms() {
  if (!confirm("确定要清空所有未命中词条吗？")) {
    return;
  }

  await storageSet({ missedTerms: {} });
}
