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
        const text = (element.textContent || "").trim();
        return !(ariaLabel || (label && label.textContent.trim()) || text);
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id || "(no id)"}`);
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
      toolManifest: Array.isArray(window.fireDrillTools) ? window.fireDrillTools : []
    });
  });
})();
