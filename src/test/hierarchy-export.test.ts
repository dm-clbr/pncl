import { describe, expect, it } from "vitest";
import {
  buildHierarchyExportCsv,
  HIERARCHY_EXPORT_UPLINE_LEVELS,
  resolveUplineLevels,
  type HierarchyExportAgent,
} from "../../supabase/functions/_shared/hierarchyExport";

function agent(index: number): HierarchyExportAgent {
  return {
    id: `agent-${index}`,
    name: `Agent ${index}`,
    email: `agent${index}@thepncl.com`,
    agentNumber: index,
    npn: `NPN-${index}`,
    compLevel: 70 + index * 5,
    compLevelEffectiveAt: `2026-07-${String(index + 1).padStart(2, "0")}T12:00:00.000Z`,
    phase: "sales_ready",
    referrerId: index > 0 ? `agent-${index - 1}` : null,
    referrerName: index > 0 ? `Agent ${index - 1}` : null,
    uplineNetwork: index > 0 ? `Agent ${index - 1}` : null,
    flags: { leadAssist: false, companyFunded: false, jeremyFunded: false },
    emailConfirmed: true,
    createdAt: "2026-08-06T12:00:00.000Z",
  };
}

describe("hierarchy CSV export", () => {
  it("exports agent and nearest-ten-upline hierarchy fields without upline emails", () => {
    const allAgents = Array.from({ length: 12 }, (_, index) => agent(index));
    const csv = buildHierarchyExportCsv({
      allAgents,
      exportedAgents: [allAgents[11]],
    });
    const [headerLine, rowLine] = csv.split("\r\n");
    const headers = headerLine.split(",");
    const row = rowLine.split(",");
    const value = (header: string) => row[headers.indexOf(header)];

    expect(HIERARCHY_EXPORT_UPLINE_LEVELS).toBe(10);
    expect(value("Name")).toBe("Agent 11");
    expect(value("NPN")).toBe("NPN-11");
    expect(value("Compensation tier")).toBe("125");
    expect(value("Compensation tier effective date")).toBe("2026-07-12");
    expect(value("Upline 1 Name")).toBe("Agent 10");
    expect(value("Upline 1 NPN")).toBe("NPN-10");
    expect(value("Upline 1 Compensation Tier")).toBe("120");
    expect(value("Upline 1 Compensation Tier Effective Date")).toBe("2026-07-11");
    expect(value("Upline 10 Name")).toBe("Agent 1");
    expect(value("Upline 10 Agent #")).toBe("PNCL-00001");
    expect(value("Upline 10 NPN")).toBe("NPN-1");
    expect(value("Upline 10 Compensation Tier")).toBe("75");
    expect(value("Upline 10 Compensation Tier Effective Date")).toBe("2026-07-02");
    expect(headers).not.toContain("Upline 11 Name");
    expect(headers).not.toContain("Upline 11 Compensation Tier");
    expect(headers.some((header) => /^Upline \d+ Email$/.test(header))).toBe(false);
    for (let index = 1; index <= 10; index++) {
      expect(csv).not.toContain(`agent${index}@thepncl.com`);
    }

    expect(resolveUplineLevels(allAgents[11], new Map(allAgents.map((entry) => [entry.id, entry])))[0])
      .not.toHaveProperty("email");
  });

  it("exports each agent's compensation tier and latest tier-effective date", () => {
    const csv = buildHierarchyExportCsv({ allAgents: [agent(0)] });
    const [headerLine, rowLine] = csv.split("\r\n");
    const headers = headerLine.split(",");
    const row = rowLine.split(",");
    const value = (header: string) => row[headers.indexOf(header)];

    expect(value("Compensation tier")).toBe("70");
    expect(value("Compensation tier effective date")).toBe("2026-07-01");
  });

  it("leaves compensation fields blank when no tier is assigned", () => {
    const noTier = agent(0);
    noTier.compLevel = null;
    noTier.compLevelEffectiveAt = null;
    const csv = buildHierarchyExportCsv({ allAgents: [noTier] });
    const [headerLine, rowLine] = csv.split("\r\n");
    const headers = headerLine.split(",");
    const row = rowLine.split(",");

    expect(row[headers.indexOf("Compensation tier")]).toBe("");
    expect(row[headers.indexOf("Compensation tier effective date")]).toBe("");
  });

  it("exports multiple carrier writing numbers in one agent-only cell", () => {
    const csv = buildHierarchyExportCsv({
      allAgents: [agent(0)],
      carrierWritingNumbersByUserId: new Map([
        ["agent-0", [
          { carrier: "Ethos", writingNumber: "ETH-123" },
          { carrier: "Mutual of Omaha", writingNumber: "MOO-456" },
        ]],
      ]),
    });
    const [headerLine, rowLine] = csv.split("\r\n");
    const headers = headerLine.split(",");
    const row = rowLine.split(",");

    expect(row[headers.indexOf("Carrier writing numbers")])
      .toBe("Ethos: ETH-123; Mutual of Omaha: MOO-456");
    expect(headers.some((header) => /Upline .*writing number/i.test(header))).toBe(false);
    expect(headers.some((header) => /username|password/i.test(header))).toBe(false);
  });

  it("leaves carrier writing numbers blank when an agent has none", () => {
    const csv = buildHierarchyExportCsv({ allAgents: [agent(0)] });
    const [headerLine, rowLine] = csv.split("\r\n");
    const headers = headerLine.split(",");
    const row = rowLine.split(",");

    expect(row[headers.indexOf("Carrier writing numbers")]).toBe("");
  });

  it("CSV-escapes punctuation inside the carrier writing-number cell", () => {
    const csv = buildHierarchyExportCsv({
      allAgents: [agent(0)],
      carrierWritingNumbersByUserId: new Map([
        ["agent-0", [{ carrier: "Carrier, Inc.", writingNumber: 'WR-"700"' }]],
      ]),
    });

    expect(csv).toContain('"Carrier, Inc.: WR-""700"""');
  });

  it("stops safely when malformed hierarchy links contain a cycle", () => {
    const first = agent(1);
    const second = agent(2);
    first.referrerId = second.id;
    second.referrerId = first.id;
    const byId = new Map([[first.id, first], [second.id, second]]);

    expect(resolveUplineLevels(first, byId).map((entry) => entry.name)).toEqual(["Agent 2"]);
  });

  it("joins the LeadSpply UUID by PNCL ID, preserves filtered order and blanks unlinked users", () => {
    const loa = { ...agent(0), agentDesignation: "loa" as const };
    const ibo = { ...agent(2), agentDesignation: "ibo" as const };
    const csv = buildHierarchyExportCsv({
      allAgents: [loa, agent(1), ibo],
      exportedAgents: [ibo, loa],
      leadspplyUserIds: new Map([
        ["agent-0", "10000000-0000-4000-8000-000000000001"],
        ["agent-1", "10000000-0000-4000-8000-000000000002"],
      ]),
    });
    const [header, ...rows] = csv.split("\r\n").map(row => row.split(","));
    const column = header.indexOf("LeadSpply User ID");
    expect(column).toBe(15 + HIERARCHY_EXPORT_UPLINE_LEVELS * 5);
    expect(rows.map(row => row[column])).toEqual(["", "10000000-0000-4000-8000-000000000001"]);
    expect(header.at(-1)).toBe("Agent designation");
    expect(rows.map(row => row.at(-1))).toEqual(["IBO", "LOA"]);
    expect(rows.every(row => row.length === header.length)).toBe(true);
    expect(csv).not.toContain("10000000-0000-4000-8000-000000000002");
  });
});
