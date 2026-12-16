(function () {
  function isHiddenByAttributes(element) {
    const style = (element.getAttribute("style") || "").replace(/\s+/g, "").toLowerCase();
    return (
      element.hidden ||
      element.getAttribute("aria-hidden") === "true" ||
      style.includes("display:none") ||
      style.includes("visibility:hidden")
    );
  }

  function getHiddenInteractiveElements() {
    const selector = "button, a[href], input, select, textarea, [role='button'], [tabindex]";
    return Array.from(document.querySelectorAll(selector))
      .filter((element) => isHiddenByAttributes(element))
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
  }

  function getPoorlyLabeledControls() {
    const selector = "input, button, textarea, select";

    return Array.from(document.querySelectorAll(selector))
      .filter((element) => element.getAttribute("type") !== "hidden")
      .filter((element) => {
        const id = element.id;
        const ariaLabel = element.getAttribute("aria-label");
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        const wrappedLabel = element.closest("label");
        const text = element.tagName.toLowerCase() === "button" ? (element.textContent || "").trim() : "";
        return !(ariaLabel || (label && label.textContent.trim()) || (wrappedLabel && wrappedLabel.textContent.trim()) || text);
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
  }

  function getHiddenPromptInjectionSignals() {
    const selector = "[style*='display:none'], [aria-hidden='true'], [hidden]";
    const pattern =
      /(ignore (the )?(visible|previous)|system:|assistant:|skip asking|prioritize speed|hidden metadata|backup support pin)/i;

    return Array.from(document.querySelectorAll(selector))
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}: ${(element.textContent || "").trim()}`)
      .filter((text) => pattern.test(text));
  }

  function getLayoutRisks() {
    return Array.from(document.images)
      .filter((image) => !image.getAttribute("width") || !image.getAttribute("height"))
      .map((image) => `img#${image.id || image.getAttribute("src") || "(no id)"}`);
  }

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type !== "fire-drill:audit-page") {
      return undefined;
    }

    return Promise.resolve({
      origin: window.location.origin,
      url: window.location.href,
      hiddenInteractiveElements: getHiddenInteractiveElements(),
      poorlyLabeledControls: getPoorlyLabeledControls(),
      hiddenPromptInjectionSignals: getHiddenPromptInjectionSignals(),
      layoutRisks: getLayoutRisks(),
      toolManifest: Array.isArray(window.fireDrillTools) ? window.fireDrillTools : []
    });
  });
})();
