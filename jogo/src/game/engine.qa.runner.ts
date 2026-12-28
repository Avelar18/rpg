import { runEngineQaSuite } from "./engine.qa";

const report = runEngineQaSuite();
console.log(JSON.stringify(report, null, 2));
if (!report.passed) {
  throw new Error(`Engine QA failed: ${report.failures}/${report.total} checks`);
}
