import { describe, expect, it } from "vitest";
import { VERSION_SENALES, VERSION_SENALES_V1 } from "@/operar/senales/version";

describe("versión de las señales", () => {
  it("es senales-v2 (E3' T5a), y la de las filas v5 ya guardadas sigue siendo senales-v1", () => {
    expect(VERSION_SENALES).toBe("senales-v2");
    expect(VERSION_SENALES_V1).toBe("senales-v1");
  });
});
