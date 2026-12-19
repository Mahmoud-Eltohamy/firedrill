// Firefox DevTools integration. The devtools page itself can only reach the
// devtools APIs, so it registers a full panel that loads the shared panel
// markup as a regular extension page, plus a compact Inspector sidebar pane.
browser.devtools.panels.create("Fire Drill", "", "popup.html?surface=panel");

browser.devtools.panels.elements.createSidebarPane("Fire Drill").then((pane) => {
  pane.setPage("inspector.html");
});
