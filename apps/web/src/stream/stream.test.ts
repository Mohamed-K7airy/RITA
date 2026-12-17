import { describe, expect, it } from "vitest";
import { splitMarkdownBlocks } from "@/stream/markdownBlocks";

describe("splitMarkdownBlocks", () => {
  it("splits paragraphs while preserving fenced code blocks containing blank lines", () => {
    const md = [
      "### Heading",
      "",
      "First paragraph line.",
      "",
      "```ts",
      "const a = 1;",
      "",
      "const b = 2;",
      "```",
      "",
      "~~~",
      "plain fence",
      "",
      "still inside",
      "~~~",
    ].join("\n");

    const blocks = splitMarkdownBlocks(md);
    expect(blocks).toHaveLength(4);
    expect(blocks[2]).toContain("const a = 1;\n\nconst b = 2;");
    expect(blocks[3]).toContain("plain fence\n\nstill inside");
  });
});
