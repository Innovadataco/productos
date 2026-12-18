import { describe, expect, it } from "vitest";
import { VERSION_SENALES, VERSION_SENALES_V1, VERSION_SENALES_V2, VERSION_SENALES_V3 } from "@/operar/senales/version";

describe("versión de las señales", () => {
  it("la vigente es senales-v3 (E3b (a)); la de las filas v6 (senales-v2) y la de las v5 (senales-v1) ya guardadas solo se leen", () => {
    expect(VERSION_SENALES).toBe("senales-v3");
    expect(VERSION_SENALES_V3).toBe("senales-v3");
    expect(VERSION_SENALES_V2).toBe("senales-v2");
    expect(VERSION_SENALES_V1).toBe("senales-v1");
  });
  it("la vigente es la v3 y ninguna de las viejas", () => {
    expect(VERSION_SENALES).toBe(VERSION_SENALES_V3);
    expect(VERSION_SENALES).not.toBe(VERSION_SENALES_V2);
    expect(VERSION_SENALES).not.toBe(VERSION_SENALES_V1);
  });
});
