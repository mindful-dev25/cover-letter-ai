import { describe, expect, it } from "vitest";
import { lostFacts, unknownFacts } from "@/lib/text/facts";
import { splitSentences } from "@/lib/text/sentences";

describe("splitSentences", () => {
  it("splits at the end of sentences, not at abbreviations or dots inside words", () => {
    expect(
      splitSentences("I know Node.js, e.g. for APIs. It cut errors to 0.5%! Shall we talk?"),
    ).toEqual(["I know Node.js, e.g. for APIs.", "It cut errors to 0.5%!", "Shall we talk?"]);
  });

  it("loses nothing: joined with spaces, the sentences are the text", () => {
    const text = 'She said "yes." Then we shipped it … and it worked. - No full stop here';
    expect(splitSentences(text).join(" ")).toBe(text);
    expect(splitSentences("One. — Two.").join(" ")).toBe("One. — Two.");
    expect(splitSentences("  ")).toEqual([]);
  });
});

describe("unknownFacts", () => {
  const sources = [
    "I built MCP servers and cut ungrounded answers from 6% to under 1%.",
    "GraphQL",
  ];

  it("finds numbers and terms no source has", () => {
    expect(unknownFacts("My MCP servers cut them from 5% to 1%.", sources)).toEqual(["5"]);
    expect(unknownFacts("I built MCP and RAG with LangChain.", sources)).toEqual([
      "RAG",
      "LangChain",
    ]);
    expect(unknownFacts("MCPs, graphQL, AI and I'd.", sources)).toEqual([]);
    // Everyday abbreviations claim nothing; a skill does.
    expect(unknownFacts("I build UIs and APIs in SQL.", sources)).toEqual(["SQL"]);
  });

  it("knows other ways to write the same fact", () => {
    const written = ["a list of 8,000 people, 1.5 million rows, four teams, 99.90% and ecommerce"];
    expect(unknownFacts("8K people, 1.5M rows, 4 teams, 99.9%, eCommerce", written)).toEqual([]);
    expect(unknownFacts("8,000 people", ["8K people"])).toEqual([]);
    expect(unknownFacts("80K people", written)).toEqual(["80K"]);
  });
});

describe("lostFacts", () => {
  it("lists numbers and terms the rewrite dropped or garbled", () => {
    expect(
      lostFacts("MCP servers, 40% faster, team of 4", "MC Pants, much faster, team of four"),
    ).toEqual(["40", "MCP"]);
  });
});
