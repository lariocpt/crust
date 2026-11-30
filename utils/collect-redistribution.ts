import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { catalog } from "./redistribution/catalog";
import { collect, readCollection } from "./redistribution/collect";
import { reconcile } from "./redistribution/reconcile";

const materials = resolve(import.meta.dir, "../packages/crust-loaded/redistribution/bun-1.4.4/materials");
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export async function main(argv: string[]): Promise<void> {
  const [command, directory, baseline, ...extra] = argv;
  if (!directory || extra.length || !["collect", "reconcile"].includes(command) ||
      (command === "reconcile" && baseline)) {
    throw new Error(
      "usage: bun utils/collect-redistribution.ts collect <new-directory> [baseline-directory] | reconcile <collection-directory>",
    );
  }
  if (command === "reconcile") {
    const report = reconcile(await readCollection(directory));
    console.log(json(report));
    if (report.errors.length) process.exitCode = 1;
    return;
  }
  const previous = baseline ? await readCollection(baseline) : undefined;
  // Exclusive directory creation prevents overwriting a reviewed or previous collection.
  await mkdir(directory, { recursive: false });
  const result = await collect(catalog, materials, { baseline: previous?.report });
  await mkdir(join(directory, "objects"));
  for (const [hash, bytes] of result.objects) {
    await writeFile(join(directory, "objects", hash), bytes, { flag: "wx" });
  }
  await writeFile(join(directory, "collection.json"), json(result.report), { flag: "wx" });
  const reconciliation = reconcile(result);
  await writeFile(join(directory, "reconciliation.json"), json(reconciliation), { flag: "wx" });
  console.log(json({
    status: "draft-unapproved", directory: resolve(directory),
    observations: result.report.observations.length,
    errors: reconciliation.errors,
    candidateSummary: reconciliation.summary,
    warning: "Not release approval, complete dependency closure, source delivery, or runtime inclusion evidence.",
  }));
  if (reconciliation.errors.length) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
