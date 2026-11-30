import { describe, expect, test } from "bun:test";
import { validValue, wrongTypeFor } from "../src/genFixtures/generate";
import { prove, provenValid } from "../src/genFixtures/proof";
import { divExact, isMultipleOf, numericBounds } from "../src/mockServer/schemaNumbers";
import { validateSchema } from "../src/mockServer/validateRequest";

describe("review: JSON proof semantics", () => {
  test("string lengths count code points at root and nested positions", () => {
    for (const [value, length] of [
      ["😀", 1],
      ["a😀", 2],
      ["é", 2],
    ] as const) {
      const exact = { type: "string", minLength: length, maxLength: length };
      expect(provenValid(value, exact)).toBe(true);
      expect(provenValid({ value }, { properties: { value: exact } })).toBe(true);
      expect(prove(value, { minLength: length + 1 }).violations).toContainEqual({
        pointer: "",
        rule: "minLength",
      });
      expect(prove(value, { maxLength: length - 1 }).violations).toContainEqual({
        pointer: "",
        rule: "maxLength",
      });
      expect(provenValid(value, { not: exact })).toBe(false);
    }
  });

  test("enum equality is structural, including inside not and arrays", () => {
    const value = { b: [2, { y: 4, x: 3 }], a: 1 };
    const schema = { enum: [{ a: 1, b: [2, { x: 3, y: 4 }] }] };
    expect(provenValid(value, schema)).toBe(true);
    expect(prove(value, { not: schema }).violations).toContainEqual({ pointer: "", rule: "not" });
    expect(provenValid([value], { items: schema })).toBe(true);
    expect(provenValid({ ...value, a: 2 }, schema)).toBe(false);
    expect(provenValid([2, 1], { enum: [[1, 2]] })).toBe(false);
    expect(provenValid(null, { enum: [] })).toBe(false);
  });

  test("patternProperties uses Unicode first and preserves legacy escape fallback", () => {
    const schema = {
      type: "object",
      patternProperties: { "^\\p{L}+$": { type: "integer" } },
      additionalProperties: false,
    };
    expect(provenValid({ é: 1 }, schema)).toBe(true);
    expect(prove({ é: "wrong" }, schema).violations).toContainEqual({
      pointer: "/é",
      rule: "type",
    });
    expect(provenValid({ é: "wrong" }, { patternProperties: schema.patternProperties })).toBe(
      false,
    );
    expect(
      provenValid(
        { ":": 1 },
        {
          patternProperties: { "^\\:$": { type: "integer" } },
          additionalProperties: false,
        },
      ),
    ).toBe(true);
    expect(prove({ x: 1 }, { patternProperties: { "[": {} } }).incomplete).toBe(true);
  });

  test("only own JSON members satisfy required/dependentRequired or claim properties", () => {
    const dependency = { dependentRequired: { x: ["constructor"] } };
    expect(prove({ x: 1 }, dependency)).toEqual({
      violations: [{ pointer: "", rule: "dependentRequired" }],
      incomplete: false,
    });
    expect(provenValid({ x: 1, constructor: 2 }, dependency)).toBe(true);
    expect(provenValid({}, { dependentRequired: { constructor: ["x"] } })).toBe(true);
    expect(prove({}, { required: ["toString"] }).violations).toContainEqual({
      pointer: "/toString",
      rule: "required",
    });
    expect(prove({ constructor: 1 }, { properties: {}, additionalProperties: false })).toEqual({
      violations: [{ pointer: "/constructor", rule: "additionalProperties" }],
      incomplete: false,
    });
    expect(
      provenValid(
        { constructor: 1 },
        {
          properties: { constructor: { type: "integer" } },
          additionalProperties: false,
        },
      ),
    ).toBe(true);
  });
});

describe("review: bounded multipleOf arithmetic", () => {
  test("large fractional quotients never become integral through relative tolerance", () => {
    for (const value of [1_000_000_000.25, -1_000_000_000.25, 1_000_000_000.5]) {
      expect(isMultipleOf(value, 1)).toBe(false);
      expect(prove(value, { type: "number", multipleOf: 1 }).violations).toContainEqual({
        pointer: "",
        rule: "multipleOf",
      });
    }
    expect(isMultipleOf(1.00000000025, 1e-9)).toBe(false);
    expect(isMultipleOf(1e-12, 1)).toBe(false);
    expect(isMultipleOf(-1e-12, 1)).toBe(false);
  });

  test("decimal multiples and zero remain valid controls", () => {
    for (const [value, step] of [
      [0.3, 0.1],
      [-0.3, 0.1],
      [0.6, 0.2],
      [1_000_000_000, 1],
      [0, 0.1],
    ]) {
      expect(isMultipleOf(value, step)).toBe(true);
      expect(provenValid(value, { type: "number", multipleOf: step })).toBe(true);
    }
  });

  test("division uses the same bounded integral-quotient decision", () => {
    expect(divExact(0.3, 0.1, "floor")).toBe(3);
    expect(divExact(-0.3, 0.1, "ceil")).toBe(-3);
    expect(divExact(1_000_000_000.25, 1, "ceil")).toBe(1_000_000_001);
    expect(divExact(1_000_000_000.25, 1, "floor")).toBe(1_000_000_000);
    expect(divExact(1e-12, 1, "ceil")).toBe(1);
    expect(divExact(-1e-12, 1, "floor")).toBe(-1);
  });

  test("invalid numeric inputs never prove a multiple", () => {
    for (const [value, step] of [
      [Infinity, 1],
      [NaN, 1],
      [1, Infinity],
      [1, 0],
      [1, -1],
    ]) {
      expect(isMultipleOf(value, step)).toBe(false);
    }
  });
});

describe("review: strongest numeric bounds", () => {
  const cases: [Record<string, unknown>, number, number][] = [
    [{ minimum: 10, exclusiveMinimum: 0 }, 5, 10],
    [{ minimum: 0, exclusiveMinimum: 10 }, 10, 11],
    [{ minimum: 10, exclusiveMinimum: 10 }, 10, 11],
    [{ maximum: 0, exclusiveMaximum: 10 }, 5, 0],
    [{ maximum: 10, exclusiveMaximum: 0 }, 0, -1],
    [{ maximum: 10, exclusiveMaximum: 10 }, 10, 9],
    [{ minimum: 1, exclusiveMinimum: true }, 1, 2],
    [{ maximum: 1, exclusiveMaximum: true }, 1, 0],
    [{ minimum: 1, exclusiveMinimum: false }, 0, 1],
    [{ maximum: 1, exclusiveMaximum: false }, 2, 1],
  ];
  for (const [bounds, bad, good] of cases) {
    test(JSON.stringify(bounds), () => {
      const schema = { type: "integer", ...bounds };
      expect(provenValid(bad, schema)).toBe(false);
      expect(validateSchema(bad, schema, {} as never)).not.toEqual([]);
      expect(provenValid(good, schema)).toBe(true);
      expect(validateSchema(good, schema, {} as never)).toEqual([]);
      expect(provenValid(validValue(schema), schema)).toBe(true);
    });
  }

  test("a weaker exclusive bound must not make a stronger inclusive bound open", () => {
    expect(numericBounds({ minimum: 10, exclusiveMinimum: 0 })).toEqual({
      min: 10,
      max: null,
      minOpen: false,
      maxOpen: false,
    });
    expect(numericBounds({ maximum: 0, exclusiveMaximum: 10 }).maxOpen).toBe(false);
  });
});

test("review: constrained string wrong-type mutations are actually non-string", () => {
  for (const schema of [
    { type: "string", pattern: "^.*$" },
    { type: "string", pattern: "^[0-9]+$" },
    { type: "string", format: "date" },
    { type: "string", format: "date-time" },
  ]) {
    const value = wrongTypeFor(schema);
    expect(value).toEqual({});
    expect(prove(value, schema).violations).toContainEqual({ pointer: "", rule: "type" });
  }
});
