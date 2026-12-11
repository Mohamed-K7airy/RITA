import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { parsePlaybookYaml } from "../../src/core/playbooks/playbookValidator.js";
import { selectPlaybooks } from "../../src/core/playbooks/playbookSelector.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLAYBOOKS_DIR = path.resolve(__dirname, "../../content/playbooks");

describe("Playbooks Pure Core Unit Tests", () => {
  it("parses and validates all YAML files in content/playbooks/", async () => {
    const files = (await fs.readdir(PLAYBOOKS_DIR)).filter((f) =>
      f.endsWith(".yaml"),
    );
    expect(files.length).toBeGreaterThanOrEqual(3);

    const parsed = [];
    for (const file of files) {
      const raw = await fs.readFile(path.join(PLAYBOOKS_DIR, file), "utf8");
      const pb = parsePlaybookYaml(raw);
      expect(pb.locales.en.title).toBeTruthy();
      expect(pb.locales.ar.title).toBeTruthy();
      parsed.push(pb);
    }

    const ranked = selectPlaybooks(parsed, {
      niche: "ecommerce",
      stage: "growth",
      bottleneck: "high_return_rate",
      channelsUsed: ["whatsapp_reactivation"],
      availableFactKeys: ["return_rate", "avg_order_value"],
    });

    expect(ranked[0].playbook.playbookId).toBe("cod-whatsapp-confirmation");
    expect(ranked[0].matchedCriteria).toContain("bottleneck");
    expect(ranked[0].missingFacts).toEqual(["shipping_cost_per_order"]);
  });

  it("rejects malformed playbook YAML missing bilingual locales", () => {
    expect(() =>
      parsePlaybookYaml(`
playbookId: broken-playbook
version: 1
niche: [ecommerce]
locales:
  en:
    title: Only English
    why: Missing Arabic block
    steps: [Step 1]
successMetric: revenue
`),
    ).toThrow(/Invalid playbook definition/);
  });
});
