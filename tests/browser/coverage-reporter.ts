import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";
import {
  CoverageReport,
  type V8CoverageEntry,
} from "monocart-coverage-reports";

const thresholds = ["statements", "branches", "functions", "lines"] as const;
export default class BrowserCoverage implements Reporter {
  private suites = new Map<string, V8CoverageEntry[]>();
  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name;
    const coverage = result.attachments.find(
      ({ name }) => name === "browser-coverage",
    );
    if (!project || !coverage?.body || result.status !== "passed") return;
    const entries = this.suites.get(project) ?? [];
    entries.push(...JSON.parse(coverage.body.toString()));
    this.suites.set(project, entries);
  }
  async onEnd(result: FullResult) {
    if (result.status === "passed" && !this.suites.size)
      return { status: "failed" } as const;
    let failed = false;
    for (const [project, entries] of this.suites) {
      const report = new CoverageReport({
        name: `${project} coverage`,
        outputDir: join("coverage", project),
        reports: ["html", "json-summary", "text"],
        sourceFilter: (source: string) =>
          /(?:^|\/)(?:app\/(?:dashboard(?:-readings)?\.tsx|measurement-page\.tsx|history\/[^/]+\.tsx|site-header\.tsx|first-visit-tour\.tsx|data-sources\.tsx|settings\/[^/]+\.tsx|weather-forecast\.tsx|plate-forecast\.tsx|snow-removal-recommendation\.tsx|load-cell-settings\.tsx|use-load-cell-calibration-form\.ts|roof-[^/]+\.tsx?)|lib\/(?:dashboard|history|use-dashboard|realtime|weather|plate-(?:forecast|arrival)|snow-removal-recommendation|snow-depth|load-cell-calibration(?:-storage)?|roof-[^/]+)\.ts)$/.test(
            source.replace(/\\/g, "/"),
          ),
        sourceMapResolver: async (url) =>
          JSON.parse(
            await readFile(join("out", new URL(url).pathname), "utf8"),
          ),
      });
      await report.add(entries);
      const summary = (await report.generate())?.summary;
      for (const metric of thresholds) {
        const value = summary?.[metric];
        if (!value?.total || Number(value.pct) < 80) {
          console.error(
            `${project} ${metric}: ${value?.pct ?? "missing"}% (minimum 80%)`,
          );
          failed = true;
        }
      }
    }
    if (failed) return { status: "failed" } as const;
  }
}
