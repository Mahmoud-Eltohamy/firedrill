const runButton = document.getElementById("run-audit");
const results = document.getElementById("results");
const summary = document.getElementById("summary");
const passedCount = document.getElementById("passed-count");
const failedCount = document.getElementById("failed-count");
const checks = document.getElementById("checks");

function renderSummary(payload) {
  const auditSummary = payload.summary;

  if (!auditSummary) {
    summary.hidden = true;
    checks.innerHTML = "";
    return;
  }

  summary.hidden = false;
  passedCount.textContent = String(auditSummary.passed);
  failedCount.textContent = String(auditSummary.failed);
  checks.innerHTML = auditSummary.checks
    .map(
      (check) => `
        <div class="check">
          <div class="${check.passed ? "pass" : "fail"}">${check.passed ? "PASS" : "FAIL"} - ${check.label}</div>
          <div>${check.detail}</div>
        </div>
      `,
    )
    .join("");
}

runButton.addEventListener("click", async () => {
  results.textContent = "Running...";
  summary.hidden = true;
  checks.innerHTML = "";

  try {
    const payload = await browser.runtime.sendMessage({
      type: "fire-drill:run-extension-audit"
    });

    renderSummary(payload);
    results.textContent = JSON.stringify(payload, null, 2);
  } catch (error) {
    results.textContent = `Audit failed: ${String(error)}`;
  }
});
