import { writeFileSync } from "node:fs";

// Avoid publishing raw production URLs, network data and DOM snapshots in CI.
export default class Summary {
  cases = [];
  onTestEnd(test, result) {
    this.cases.push({
      title: test.title,
      status: result.status,
      durationMs: result.duration,
    });
  }
  onEnd(result) {
    writeFileSync(
      "render-summary.json",
      JSON.stringify({ status: result.status, cases: this.cases }, null, 2),
    );
  }
}
