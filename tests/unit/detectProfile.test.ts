import { describe, expect, it } from "vitest";
import {
  detectName,
  detectPortfolioUrl,
  detectProfile,
  normalizeUrl,
} from "@/lib/resume/detectProfile";

const resume = (...lines: string[]) =>
  [...lines, "", "EXPERIENCE", "Senior Engineer, Brightpath Labs (2021 - present)"].join("\n");

describe("detectName", () => {
  it("takes a name on the first lines", () => {
    expect(detectName(resume("Alex Example", "Frontend Engineer"))).toBe("Alex Example");
    expect(detectName(resume("Alex Example | Frontend Engineer"))).toBe("Alex Example");
    expect(detectName(resume("Alex Example - alex@example.com"))).toBe("Alex Example");
    expect(detectName(resume("Alex Example, MBA"))).toBe("Alex Example");
    expect(detectName(resume("Curriculum Vitae", "Mary-Jane O'Neil"))).toBe("Mary-Jane O'Neil");
    expect(detectName(resume("José Álvarez García"))).toBe("José Álvarez García");
    expect(detectName(resume("Alex J. Example"))).toBe("Alex J. Example");
    expect(detectName(resume("Alex McKay"))).toBe("Alex McKay");
  });

  it("tidies a name written in capitals", () => {
    expect(detectName(resume("ALEX EXAMPLE"))).toBe("Alex Example");
    expect(detectName(resume("MARY-JANE O'NEIL"))).toBe("Mary-Jane O'Neil");
  });

  it("returns null when nothing looks like a name", () => {
    expect(detectName(resume("Product Designer", "alex@example.com"))).toBeNull();
    expect(detectName(resume("SUMMARY", "Engineer with 8 years of experience"))).toBeNull();
    expect(detectName(resume("alex example"))).toBeNull();
    expect(detectName(resume("Alex"))).toBeNull();
    expect(detectName(resume("Alex Example 2024"))).toBeNull();
    expect(detectName("")).toBeNull();
  });

  it("only looks at the top of the resume", () => {
    const text = ["SUMMARY", "x", "y", "z", "w", "v", "Alex Example"].join("\n");
    expect(detectName(text)).toBeNull();
  });
});

describe("normalizeUrl", () => {
  it("adds https:// and drops trailing punctuation", () => {
    expect(normalizeUrl("alex.dev")).toBe("https://alex.dev");
    expect(normalizeUrl("www.alex.dev/work,")).toBe("https://www.alex.dev/work");
    expect(normalizeUrl("https://alex.example.com/.")).toBe("https://alex.example.com");
    expect(normalizeUrl("http://alex.dev/case-studies)")).toBe("http://alex.dev/case-studies");
  });

  it("doesn't take technologies or file names for websites", () => {
    for (const raw of ["Node.js", "Next.js", "ASP.NET", "config.yaml", "v1.2", "e.g"]) {
      expect(normalizeUrl(raw)).toBeNull();
    }
  });
});

describe("detectPortfolioUrl", () => {
  it("finds a personal site in the contact lines", () => {
    expect(
      detectPortfolioUrl(resume("Alex Example", "alex@example.com | alex.dev | (555) 010-0100")),
    ).toBe("https://alex.dev");
    expect(detectPortfolioUrl(resume("Alex Example", "https://alex.example.com"))).toBe(
      "https://alex.example.com",
    );
  });

  it("prefers a labelled portfolio, then a personal site, over GitHub; never LinkedIn", () => {
    expect(
      detectPortfolioUrl(
        resume("Alex Example", "Portfolio: alexworks.io | Blog: alex.dev | github.com/alex"),
      ),
    ).toBe("https://alexworks.io");
    expect(
      detectPortfolioUrl(
        resume("Alex Example", "linkedin.com/in/alex | github.com/alex | alex.dev"),
      ),
    ).toBe("https://alex.dev");
    expect(
      detectPortfolioUrl(resume("Alex Example", "linkedin.com/in/alex | github.com/alex")),
    ).toBe("https://github.com/alex");
    expect(detectPortfolioUrl(resume("Alex Example", "behance.net/alex"))).toBe(
      "https://behance.net/alex",
    );
    expect(detectPortfolioUrl(resume("Alex Example", "linkedin.com/in/alex"))).toBeNull();
  });

  it("returns null when two sites are equally likely", () => {
    expect(detectPortfolioUrl(resume("Alex Example", "alex.dev | alexworks.io"))).toBeNull();
    expect(
      detectPortfolioUrl(resume("Alex Example", "github.com/alex | gitlab.com/alex")),
    ).toBeNull();
  });

  it("ignores email domains and employers further down", () => {
    expect(detectPortfolioUrl(resume("Alex Example", "alex@alexmail.com"))).toBeNull();
    const text = [
      "Alex Example",
      ...Array.from({ length: 12 }, (_, i) => `Line ${i}`),
      "Worked at brightpath.com",
    ].join("\n");
    expect(detectPortfolioUrl(text)).toBeNull();
  });

  it("uses links attached to text in the PDF", () => {
    expect(
      detectPortfolioUrl(resume("Alex Example", "Portfolio · LinkedIn"), [
        "https://www.linkedin.com/in/alex",
        "https://alex.design/",
      ]),
    ).toBe("https://alex.design");
    // The same site written out and linked counts once.
    expect(detectPortfolioUrl(resume("Alex Example", "alex.dev"), ["https://alex.dev/"])).toBe(
      "https://alex.dev",
    );
    expect(detectPortfolioUrl(resume("Alex Example"), ["mailto:alex@example.com"])).toBeNull();
  });
});

describe("detectProfile", () => {
  it("returns both, each only when obvious", () => {
    expect(detectProfile(resume("Alex Example", "alex.dev"))).toEqual({
      applicantName: "Alex Example",
      portfolioUrl: "https://alex.dev",
    });
    expect(detectProfile(resume("Frontend Engineer"))).toEqual({
      applicantName: null,
      portfolioUrl: null,
    });
  });
});
