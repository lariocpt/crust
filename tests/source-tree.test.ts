import { describe, expect, test } from "bun:test";
import { TreeValidator, treeLimits } from "../utils/source-tree";

const record = (path: string) => Buffer.from(`100644 blob ${"a".repeat(40)}\t${path}\0`);

describe("streaming source tree validation", () => {
  test("handles every byte boundary including split UTF-8 and NUL", () => {
    const validator = new TreeValidator();
    const entries = [];
    for (const byte of record("dir/café.txt")) {
      entries.push(...validator.push(Buffer.from([byte])));
    }
    expect(validator.finish()).toBe(1);
    expect(entries[0]?.path).toBe("dir/café.txt");
  });

  test("accepts exact metadata, record and member boundaries", () => {
    const input = record("file");
    const validator = new TreeValidator({
      ...treeLimits,
      bytes: input.length,
      recordBytes: input.length - 1,
      members: 1,
      prefixes: 1,
      prefixBytes: 8,
    });
    expect([...validator.push(input)]).toHaveLength(1);
    expect(validator.finish()).toBe(1);
  });

  test("rejects metadata overflow across chunks", () => {
    const input = record("file");
    const validator = new TreeValidator({ ...treeLimits, bytes: input.length - 1 });
    [...validator.push(input.subarray(0, 10))];
    expect(() => [...validator.push(input.subarray(10))]).toThrow("metadata byte limit");
  });

  test("rejects an oversized unterminated record without accumulating it", () => {
    const validator = new TreeValidator({ ...treeLimits, recordBytes: 4 });
    [...validator.push(Buffer.from("1234"))];
    expect(() => [...validator.push(Buffer.from("5"))]).toThrow("record byte limit");
  });

  test("rejects member overflow across chunks", () => {
    const validator = new TreeValidator({ ...treeLimits, members: 1 });
    [...validator.push(record("a"))];
    expect(() => [...validator.push(record("b"))]).toThrow("member limit");
  });

  test("bounds both path index size and encoded path bytes", () => {
    const byCount = new TreeValidator({ ...treeLimits, prefixes: 1 });
    expect(() => [...byCount.push(record("dir/a"))]).toThrow("path index limit");
    const byBytes = new TreeValidator({ ...treeLimits, prefixBytes: 3 });
    expect(() => [...byBytes.push(record("file"))]).toThrow("path index limit");
  });

  test("detects directory case collisions across chunks", () => {
    const validator = new TreeValidator();
    [...validator.push(record("Dir/a"))];
    expect(() => [...validator.push(record("dir/b"))]).toThrow("case-colliding");
  });

  test("rejects duplicate entries", () => {
    const validator = new TreeValidator();
    [...validator.push(record("file"))];
    expect(() => [...validator.push(record("file"))]).toThrow("duplicate");
  });

  test("rejects truncation, invalid UTF-8 and empty records", () => {
    const truncated = new TreeValidator();
    [...truncated.push(record("file").subarray(0, -1))];
    expect(() => truncated.finish()).toThrow("unterminated");
    expect(() => [...new TreeValidator().push(Buffer.from([255, 0]))]).toThrow();
    expect(() => [...new TreeValidator().push(Buffer.from([0]))]).toThrow("unsupported");
  });

  test("streams a WebKit-sized entry count beyond the old stdout cap", () => {
    const validator = new TreeValidator();
    let received = 0;
    for (let start = 0; start < 470_896; start += 256) {
      const batch: Buffer[] = [];
      for (let i = start; i < Math.min(start + 256, 470_896); i++) {
        batch.push(record(`directory/${String(i).padStart(8, "0")}-${"x".repeat(80)}`));
      }
      for (const entry of validator.push(Buffer.concat(batch))) {
        if (!entry.path.startsWith("directory/")) throw new Error("unexpected entry");
        received++;
      }
    }
    expect(validator.bytes).toBeGreaterThan(32 * 1024 ** 2);
    expect(validator.bytes).toBeLessThan(treeLimits.bytes);
    expect(validator.finish()).toBe(470_896);
    expect(received).toBe(470_896);
  }, 15000);
});
