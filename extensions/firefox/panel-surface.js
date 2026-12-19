// The same markup backs the toolbar popup, the DevTools panel, and the browser
// sidebar. The host picks a layout with a `?surface=` query parameter; the
// default is the toolbar popup. CSS keys off `:root[data-surface]`, so this must
// run before the panel renders.
(function () {
  const params = new URLSearchParams(location.search);
  const surface = params.get("surface") || "popup";
  document.documentElement.dataset.surface = surface;
  globalThis.FireDrillSurface = surface;
})();
