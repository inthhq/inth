// Prints a Markdown summary of CookieBench envelopes: each fixture's median
// (and p75) per metric and scenario, then each CMP's paired difference from
// the baseline in the same envelope. Envelopes from different machines can
// only be compared through those baseline differences.
//
//   node scripts/summarize.ts artifacts/sandbox/<stamp>/*.json
import { execFileSync } from "node:child_process";
import path from "node:path";

const cli = path.resolve(import.meta.dirname, "../packages/cli/src/index.ts");
const files = process.argv.slice(2);
if (!files.length) {
  throw new Error("Pass one or more result envelopes.");
}

interface Summary {
  median: number | null;
  p75: number | null;
}
interface Group {
  fixtureId: string;
  scenarioId: string;
  baseline: boolean;
  metrics: Record<string, Summary>;
  correctness: { attempts: number; verified: number };
}
interface Comparison {
  candidateFixtureId: string;
  scenarioId: string;
  eligible: boolean;
  eligibilityReasons: string[];
  paired: {
    conclusion: string;
    count: number;
    medianDifference: number | null;
    confidenceInterval: { low: number; high: number } | null;
  };
}

const cookiebench = (args: string[]): unknown => {
  try {
    return JSON.parse(
      execFileSync("node", [cli, ...args], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      })
    );
  } catch (error) {
    // `compare` exits 2 for an ineligible comparison but still prints it.
    const { stdout } = error as { stdout?: string };
    if (stdout) {
      return JSON.parse(stdout);
    }
    throw error;
  }
};

// The metrics worth a first look, in reading order.
const shown = [
  "banner.visible",
  "consent.resolution",
  "action.dismissal-started",
  "action.dismissed",
  "action.consent-effective",
  "page.ttfb",
  "page.fcp",
  "page.lcp",
  "page.cls",
  "initial.long-task-blocking",
  "initial.requests",
  "initial.transfer",
  "initial.decoded-body",
];
const paired = [
  "page.fcp",
  "page.lcp",
  "initial.transfer",
  "initial.long-task-blocking",
];

const format = (value: number | null, metric: string) => {
  if (value === null) {
    return "–";
  }
  if (metric.endsWith("transfer") || metric.endsWith("body")) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  if (metric === "page.cls") {
    return value.toFixed(3);
  }
  if (metric.endsWith("requests")) {
    return String(value);
  }
  return `${value.toFixed(0)} ms`;
};

const write = (text: string) => process.stdout.write(text);

for (const file of files) {
  const report = cookiebench(["report", "--file", file]) as { groups: Group[] };
  write(`\n## ${path.basename(file)}\n`);
  const scenarios = [
    ...new Set(report.groups.map((group) => group.scenarioId)),
  ];
  for (const scenario of scenarios) {
    const groups = report.groups
      .filter((group) => group.scenarioId === scenario)
      .toSorted((a, b) => Number(b.baseline) - Number(a.baseline));
    const metrics = shown.filter((metric) =>
      groups.some((group) => (group.metrics[metric]?.median ?? null) !== null)
    );
    write(`\n### ${scenario}: median (p75)\n\n`);
    write(
      `| Metric | ${groups.map((group) => group.fixtureId).join(" | ")} |\n`
    );
    write(`|---|${groups.map(() => "--:").join("|")}|\n`);
    for (const metric of metrics) {
      const cells = groups.map((group) => {
        const summary = group.metrics[metric];
        return summary && summary.median !== null
          ? `${format(summary.median, metric)} (${format(summary.p75, metric)})`
          : "–";
      });
      write(`| ${metric} | ${cells.join(" | ")} |\n`);
    }
    write(
      `| verified samples | ${groups.map((group) => `${group.correctness.verified}/${group.correctness.attempts}`).join(" | ")} |\n`
    );
  }
  const rows: string[] = [];
  for (const metric of paired) {
    const analysis = cookiebench([
      "compare",
      "--baseline",
      file,
      "--candidate",
      file,
      "--metric",
      metric,
    ]) as { comparisons: Comparison[] };
    // CookieBench pairs CMPs with the baseline on fresh-visitor loads only.
    for (const comparison of analysis.comparisons.filter(
      (item) => item.eligible || item.paired.count > 0
    )) {
      const pair = comparison.paired;
      const interval = pair.confidenceInterval
        ? ` [${format(pair.confidenceInterval.low, metric)}, ${format(pair.confidenceInterval.high, metric)}]`
        : "";
      const conclusion = comparison.eligible
        ? pair.conclusion
        : `ineligible: ${comparison.eligibilityReasons.join("; ")}`;
      rows.push(
        `| ${comparison.scenarioId} | ${comparison.candidateFixtureId} | ${metric} | ${format(pair.medianDifference, metric)}${interval} | ${pair.count} | ${conclusion} |`
      );
    }
  }
  if (rows.length) {
    write("\n### Paired difference from the baseline\n\n");
    write(
      "| Scenario | Fixture | Metric | Median difference [interval] | Pairs | Conclusion |\n|---|---|---|--:|--:|---|\n"
    );
    write(`${rows.join("\n")}\n`);
  }
}
