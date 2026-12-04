// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getClientIp, ipToKey, UNKNOWN_IP } from "@/lib/http/clientIp";

describe("getClientIp", () => {
  it("prefers Netlify's header", () => {
    const h = new Headers({ "x-nf-client-connection-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" });
    expect(getClientIp(h)).toBe("1.1.1.1");
  });
  it("falls back to the first x-forwarded-for address", () => {
    expect(getClientIp(new Headers({ "x-forwarded-for": " 2.2.2.2 , 3.3.3.3" }))).toBe("2.2.2.2");
  });
  it("returns unknown when there is no IP", () => {
    expect(getClientIp(new Headers())).toBe(UNKNOWN_IP);
  });
});

describe("ipToKey", () => {
  it("makes IPv6 addresses key-safe", () => {
    expect(ipToKey("2001:db8::1")).toBe("2001_db8__1");
    expect(ipToKey("10.0.0.1")).toBe("10.0.0.1");
  });
});
