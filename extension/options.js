const keyInput = document.getElementById("apiKey");
const fileInput = document.getElementById("keyFile");
const statusNode = document.getElementById("status");
const yesInput = document.getElementById("yesThreshold");
const noInput = document.getElementById("noThreshold");
const languageInput = document.getElementById("language");
let currentStatus = null;
const consent = document.getElementById("geminiConsent");
consent.addEventListener("change", async () => {
  if (consent.checked) return;
  await chrome.storage.local.set({ geminiConsent: false });
  setStatus("已停止 Gemini 分析。重新勾选后请保存设置。", "warning");
});

document.getElementById("clearHistory").addEventListener("click", async () => {
  const keys = Object.keys(await chrome.storage.local.get(null));
  await chrome.storage.local.remove(keys.filter(key => key === "requirements" || key.startsWith("amazonFitResults_tab_")));
  setStatus("本机的筛选要求和结果已清除，请重新打开侧栏。", "success");
});

languageInput.addEventListener("change", async () => {
  const language = languageInput.value === "en" ? "en" : "zh";
  await chrome.storage.local.set({ language });
  setUiLanguage(language);
  setStatus("界面语言已保存。", "success");
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    const text = (await file.text()).replace(/^\uFEFF/, "").trim();
    if (!text) throw new Error(translateUiText("文件内容为空。"));
    keyInput.value = text;
    setStatus("密钥文件已读取。点击“保存设置”完成保存。", "success");
  } catch (error) {
    setStatus(error?.message || "无法读取密钥文件。", "error");
  }
});

document.getElementById("save").addEventListener("click", async () => {
  const stored = await chrome.storage.local.get("apiKey");
  const apiKey = keyInput.value.trim() || stored.apiKey;
  const yesThreshold = Number(yesInput.value);
  const noThreshold = Number(noInput.value);
  if (!consent.checked) {
    setStatus("请先阅读并勾选 Gemini 数据使用说明。", "warning");
    consent.focus();
    return;
  }
  if (!apiKey) {
    setStatus("请导入或粘贴 Gemini API 密钥。", "error");
    return;
  }
  if (noThreshold >= yesThreshold) {
    setStatus("“不太符合”阈值需要低于“高度符合”阈值。", "error");
    return;
  }

  await chrome.storage.local.set({ apiKey, yesThreshold, noThreshold, geminiConsent: true });
  keyInput.value = "";
  setStatus("设置已保存在此 Edge 用户的扩展本地存储中。", "success");
});

document.getElementById("clear").addEventListener("click", async () => {
  consent.checked = false;
  fileInput.value = "";
  await chrome.storage.local.remove(["apiKey", "geminiConsent"]);
  keyInput.value = "";
  setStatus("本机保存的密钥已清除。", "success");
});

initialize();

async function initialize() {
  await uiLanguageReady;
  const {
    apiKey, geminiConsent,
    yesThreshold = 0.72,
    noThreshold = 0.28,
    language = "zh"
  } = await chrome.storage.local.get(["apiKey", "geminiConsent", "yesThreshold", "noThreshold", "language"]);
  consent.checked = geminiConsent === true;
  yesInput.value = String(yesThreshold);
  noInput.value = String(noThreshold);
  languageInput.value = language === "en" ? "en" : "zh";
  setStatus(
    apiKey ? "已保存本机密钥。" : "尚未设置密钥。",
    apiKey ? "success" : "warning"
  );
}

onUiLanguageChange((language) => {
  languageInput.value = language === "en" ? "en" : "zh";
  if (currentStatus) setStatus(currentStatus.text, currentStatus.kind);
});

function setStatus(text, kind) {
  currentStatus = { text, kind };
  statusNode.textContent = translateUiText(text);
  statusNode.className = `status status--${kind}`;
}
