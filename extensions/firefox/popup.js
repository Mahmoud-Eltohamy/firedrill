const runButton = document.getElementById("run-audit");
const results = document.getElementById("results");

runButton.addEventListener("click", async () => {
  results.textContent = "Running...";

  try {
    const payload = await browser.runtime.sendMessage({
      type: "fire-drill:run-extension-audit"
    });

    results.textContent = JSON.stringify(payload, null, 2);
  } catch (error) {
    results.textContent = `Audit failed: ${String(error)}`;
  }
});
