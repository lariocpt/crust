import { lstat, readFile } from "node:fs/promises";
import { validateDelivery } from "./source-kit/delivery";
import { validateRecord } from "./source-kit/records";
import { type RecordKind, schemas } from "./source-kit/schemas";

export async function main(argv: string[]): Promise<void> {
  const [command, path, ...extra] = argv;
  if (!path || extra.length || !["schema", "record", "delivery"].includes(command)) {
    throw new Error(
      "usage: bun utils/validate-source-kit.ts schema <record-kind> | record <json-file> | delivery <directory>",
    );
  }
  if (command === "schema") {
    if (!Object.hasOwn(schemas, path)) throw new Error(`unknown record kind: ${path}`);
    console.log(JSON.stringify(schemas[path as RecordKind], null, 2));
  } else if (command === "record") {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error("invalid/oversized record file");
    const record = validateRecord(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)));
    console.log(`record structure and semantics valid: ${record.kind}; delivery bytes/review authenticity not checked`);
  } else {
    const result = await validateDelivery(path);
    console.log(
      `local delivery bytes and bindings valid: ${JSON.stringify(result)}; ` +
      "review authenticity, legal sufficiency, rebuild execution and recipient access not verified",
    );
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
