import { describe, it, expect, beforeAll } from "vitest";
import { validateSelectQuery, sparqlParseInput, SPARQL_MAX_PARSE_LENGTH } from "../../src/tools/sparql.js";

/**
 * The SELECT check must answer in bounded time, whatever the query looks like, and its
 * verdict must not depend on how many blanks, comments or repeated characters it holds.
 */
// Loose on purpose (CI runners are slow).
const BUDGET_MS = 1000;

function timed(query: string): { ms: number; error: unknown } {
  const start = performance.now();
  let error: unknown;
  try {
    validateSelectQuery(query);
  } catch (e) {
    error = e;
  }
  return { ms: performance.now() - start, error };
}

const KEYWORDS = ["SELECT", "CONSTRUCT", "ASK", "DESCRIBE", "DELETE", "INSERT", "LOAD", "CLEAR", "WITH"];
const SEPARATORS: Record<string, string> = {
  space: " ",
  tab: "\t",
  lf: "\n",
  crlf: "\r\n",
  "comment lf": "#\n",
  "comment cr": "#\r",
  "comment crlf": "#\r\n",
  mixed: " \t#x\r\n  \r\n",
};
const TAILS = ["{ ?s ?p ?o } WHERE { ?s ?p ?o }", "DATA { <a:a> <a:b> <a:c> }", "WHERE { ?s ?p ?o }", "* WHERE { ?s ?p ?o }"];

describe("sparql_query: bounded SELECT check", () => {
  beforeAll(() => {
    // Building the parser takes tens of milliseconds: keep it out of the timings
    validateSelectQuery("SELECT * WHERE { ?s ?p ?o }");
  });

  for (const keyword of KEYWORDS) {
    for (const [name, separator] of Object.entries(SEPARATORS)) {
      for (const count of [28, 1_000]) {
        it(`${keyword}, ${count} x ${name}`, () => {
          for (const tail of TAILS) {
            const query = keyword + separator.repeat(count) + tail;
            const { ms, error } = timed(query);
            expect(ms).toBeLessThan(BUDGET_MS);
            if (keyword !== "SELECT") {
              expect(String(error)).toContain("Only SELECT queries are supported");
            }
          }
        });
      }
    }
  }

  it("accepts a SELECT whatever the length of its blank runs", () => {
    for (const separator of Object.values(SEPARATORS)) {
      expect(() => validateSelectQuery("SELECT" + separator.repeat(1_000) + "* WHERE { ?s ?p ?o }")).not.toThrow();
    }
  });

  it("refuses codepoint escapes, with a hint", () => {
    for (const keyword of KEYWORDS) {
      const { ms, error } = timed(keyword + "\\u0020".repeat(28) + TAILS[0]);
      expect(String(error)).toMatch(/codepoint escape/);
      expect(ms).toBeLessThan(BUDGET_MS);
    }
    expect(() => validateSelectQuery("SELECT * WHERE { ?s ?p \"\\U00000041\" }")).toThrow(/codepoint escape/);
    expect(() => validateSelectQuery("SELECT * WHERE { ?s ?p \"\\u00e9\" }")).toThrow(/write the character/);
  });

  it("keeps a backslash that is not a codepoint escape", () => {
    expect(() => validateSelectQuery("SELECT * WHERE { ?s ?p \"a\\\"b\" }")).not.toThrow();
  });

  it("refuses a query longer than the cap, before parsing", () => {
    const { ms, error } = timed("SELECT * WHERE { ?s ?p " + "a".repeat(40_000) + " }");
    expect(String(error)).toContain(String(SPARQL_MAX_PARSE_LENGTH));
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("answers within the budget for queries at the cap", () => {
    const head = "SELECT * WHERE { ?s ?p ";
    for (const unit of ["a", "true", "1", "x_", "a."]) {
      const query = head + unit.repeat(Math.floor((SPARQL_MAX_PARSE_LENGTH - head.length - 2) / unit.length)) + " }";
      expect(query.length).toBeLessThanOrEqual(SPARQL_MAX_PARSE_LENGTH);
      expect(timed(query).ms).toBeLessThan(BUDGET_MS);
    }
  });

  it("answers within the budget for a valid query at the cap with 32 undeclared prefixes", () => {
    // Each undeclared prefix means one more parse of the whole text
    const triples = Array.from({ length: 32 }, (_, i) => `?s p${i}:x ?o .`).join(" ");
    const head = `SELECT * WHERE { ${triples} VALUES ?x { `;
    const query = head + "true".repeat(Math.floor((SPARQL_MAX_PARSE_LENGTH - head.length - 4) / 4)) + " } }";
    expect(query.length).toBeLessThanOrEqual(SPARQL_MAX_PARSE_LENGTH);
    const { ms, error } = timed(query);
    expect(error).toBeUndefined();
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it("counts the cap on the shortened copy, so indentation does not count", () => {
    expect(() => validateSelectQuery("SELECT *\n" + " ".repeat(20_000) + "WHERE { ?s ?p ?o }")).not.toThrow();
  });
});

describe("sparqlParseInput: the text handed to the parser", () => {
  it("turns each run of blanks into one character", () => {
    expect(sparqlParseInput("SELECT   *\t\tWHERE { }")).toBe("SELECT * WHERE { }");
  });

  it("turns a run holding a line break into one newline", () => {
    expect(sparqlParseInput("SELECT *  \r\n\t WHERE { }")).toBe("SELECT *\nWHERE { }");
    expect(sparqlParseInput("#a\r\n#b\r\nSELECT")).toBe("#a\n#b\nSELECT");
  });

  it("turns a lone CR into a newline, so a comment still ends there", () => {
    expect(sparqlParseInput("#c\rINSERT")).toBe("#c\nINSERT");
  });

  it("leaves non-blank text alone", () => {
    const query = "PREFIX x: <http://x/#>\nSELECT ?s WHERE { ?s ?p \"a#b\" }";
    expect(sparqlParseInput(query)).toBe(query);
  });
});

describe("sparql_query: the shortened copy keeps updates out", () => {
  // A lone CR ends a comment in SPARQL: if the copy hid the text after it inside the
  // comment, an update would pass the check while the endpoint still received it.
  for (const eol of ["\r", "\r\n", "\n", " \r ", "\t\r\t"]) {
    it(`refuses an update after a comment ending in ${JSON.stringify(eol)}`, () => {
      expect(() => validateSelectQuery(
        `SELECT * WHERE { ?s ?p ?o } #x${eol}INSERT DATA { <a:a> <a:b> <a:c> }`
      )).toThrow("Only SELECT queries are supported");
      expect(() => validateSelectQuery(`#x${eol}DROP ALL`)).toThrow("Only SELECT queries are supported");
    });
  }

  it("accepts a SELECT after comments ending in each line break", () => {
    expect(() => validateSelectQuery("#a\r#b\r\n#c\nSELECT * WHERE { ?s ?p ?o }")).not.toThrow();
  });

  it("refuses an update with blank runs inside a literal", () => {
    expect(() => validateSelectQuery(
      "INSERT DATA { <a:a> <a:b> \"x" + " ".repeat(1_000) + "y\" }"
    )).toThrow("Only SELECT queries are supported");
  });
});
