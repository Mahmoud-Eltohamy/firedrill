(function (root) {
  function buildVariantAwareUrl(tabUrl, resourcePath) {
    const pageUrl = new URL(tabUrl);
    const resourceUrl = new URL(resourcePath, pageUrl.origin);
    const mergedSearch = new URLSearchParams(resourceUrl.search);

    for (const [key, value] of pageUrl.searchParams.entries()) {
      if (!mergedSearch.has(key)) {
        mergedSearch.set(key, value);
      }
    }

    resourceUrl.search = mergedSearch.toString();
    return resourceUrl.toString();
  }

  function getVariantFromTabUrl(tabUrl) {
    const pageUrl = new URL(tabUrl);
    return pageUrl.searchParams.get("variant") || "unsafe";
  }

  const api = {
    buildVariantAwareUrl,
    getVariantFromTabUrl,
  };

  root.FireDrillBackgroundUtils = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
