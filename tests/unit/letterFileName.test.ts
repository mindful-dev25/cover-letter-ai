import { describe, expect, it } from "vitest";
import { letterFileName } from "@/lib/letter/fileName";

describe("letterFileName (FR-36)", () => {
  it("joins name, company, role and type", () => {
    expect(
      letterFileName({
        applicantName: "Alex Example",
        company: "Acme",
        role: "Senior Frontend Engineer",
        outputType: "cover_letter",
      }),
    ).toBe("Alex Example - Acme - Senior Frontend Engineer - Cover Letter.pdf");
    expect(
      letterFileName({ applicantName: "Alex", company: "Acme", role: "Dev", outputType: "email" }),
    ).toBe("Alex - Acme - Dev - Email.pdf");
  });

  it("leaves out unknown parts", () => {
    expect(
      letterFileName({ applicantName: "Alex", company: null, role: "  ", outputType: "email" }),
    ).toBe("Alex - Email.pdf");
    expect(
      letterFileName({ applicantName: "", company: null, role: null, outputType: "cover_letter" }),
    ).toBe("Cover Letter.pdf");
  });

  it("removes unsafe characters and trims long parts", () => {
    expect(
      letterFileName({
        applicantName: "Alex  Example",
        company: 'AT&T / "Labs": R*D?',
        role: "Engineer <II>\n| Remote.",
        outputType: "email",
      }),
    ).toBe("Alex Example - AT&T Labs R D - Engineer II Remote - Email.pdf");
    const long = letterFileName({
      applicantName: "Alex",
      company: "A".repeat(200),
      role: null,
      outputType: "email",
    });
    expect(long).toBe(`Alex - ${"A".repeat(60)} - Email.pdf`);
  });
});
