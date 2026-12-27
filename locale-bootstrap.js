/* Startup language preference is independent of the palette document. */
(() => {
  const key = "tessera.language.v1";
  let preference = "system";
  try { const saved = localStorage.getItem(key); if (["system","ja","en"].includes(saved)) preference = saved; } catch {}
  const system = (navigator.language || "en").toLowerCase().startsWith("ja") ? "ja" : "en";
  const locale = preference === "system" ? system : preference;
  document.documentElement.lang = locale;
  const select = document.getElementById("languageSelect");
  const pending = document.getElementById("languagePending");
  select.value = preference;
  // Translate only the initial authored UI; never translate document names, imported text or colors.
  const translations = window.TESSERA_EN;
  window.tesseraNativeError = error => locale === "en" && Object.hasOwn(translations, String(error)) ? translations[String(error)] : String(error);
  if (locale === "en") {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest("script,style,textarea")) continue;
      const raw = node.nodeValue, key = raw.trim();
      if (Object.hasOwn(translations, key)) node.nodeValue = raw.replace(key, () => translations[key]);
    }
    for (const el of document.querySelectorAll("[title],[aria-label],[placeholder]")) {
      for (const attr of ["title","aria-label","placeholder"]) {
        const value = el.getAttribute(attr);
        if (value !== null && Object.hasOwn(translations, value)) el.setAttribute(attr, translations[value]);
      }
    }
  }
  select.addEventListener("change", () => {
    try { localStorage.setItem(key, select.value); } catch { select.value = preference; return; }
    const next = select.value === "system" ? system : select.value;
    pending.hidden = next === locale;
  });
  // Parser-inserted, same-origin classic scripts preserve the existing initialization order.
  const prefix = locale === "en" ? "en/" : "";
  for (const src of ["liner-css/color-picker.js","app.js","sheet-sync.js","selection-sync.js","editor-api.js","texture-relief.js","texture-exemplar.js","texture-learned.js","texture-generator.js"])
    document.write('<script src="' + prefix + src + '"><' + '/script>');
})();