import { describe, expect, it } from "vitest";
import { fieldErrors } from "@/lib/schemas/fieldErrors";
import { isHttpUrl, ResumeCreateSchema, ResumeUpdateSchema } from "@/lib/schemas/resume";

const valid = {
  label: "Frontend resume",
  fileName: "Frontend.PDF",
  extractedText: "Alex Example. Senior Frontend Engineer at Brightpath Labs since 2021.",
  applicantName: "Alex Example",
  portfolioUrl: "https://alex.example.com/work",
};

describe("ResumeCreateSchema", () => {
  it("accepts a valid resume and trims fields", () => {
    const parsed = ResumeCreateSchema.parse({ ...valid, label: "  Frontend resume  " });
    expect(parsed.label).toBe("Frontend resume");
  });

  it("requires name and portfolio URL (FR-8)", () => {
    const result = ResumeCreateSchema.safeParse({ ...valid, applicantName: " ", portfolioUrl: "" });
    expect(result.success).toBe(false);
    const errors = fieldErrors(result.error!);
    expect(errors.applicantName).toMatch(/name/);
    expect(errors.portfolioUrl).toMatch(/portfolio URL/);
  });

  it("only accepts .pdf file names (FR-7)", () => {
    expect(ResumeCreateSchema.safeParse({ ...valid, fileName: "resume.docx" }).success).toBe(false);
  });

  it("rejects too-short text", () => {
    expect(ResumeCreateSchema.safeParse({ ...valid, extractedText: "too short" }).success).toBe(
      false,
    );
  });

  it("rejects unknown fields, so a PDF can't be sent along (FR-6)", () => {
    const result = ResumeCreateSchema.safeParse({ ...valid, pdf: "JVBERi0xLjQK" });
    expect(result.success).toBe(false);
  });
});

describe("ResumeUpdateSchema", () => {
  it("accepts a partial update but not an empty one, and never the file name", () => {
    expect(ResumeUpdateSchema.safeParse({ label: "New" }).success).toBe(true);
    expect(ResumeUpdateSchema.safeParse({}).success).toBe(false);
    expect(ResumeUpdateSchema.safeParse({ fileName: "x.pdf" }).success).toBe(false);
  });
});

describe("isHttpUrl", () => {
  it("accepts http(s) URLs with a real host only", () => {
    expect(isHttpUrl("https://alex.example.com")).toBe(true);
    expect(isHttpUrl("http://example.org/a?b=1")).toBe(true);
    expect(isHttpUrl("alex.example.com")).toBe(false);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("ftp://example.com")).toBe(false);
    expect(isHttpUrl("https://localhost")).toBe(false);
  });
});
