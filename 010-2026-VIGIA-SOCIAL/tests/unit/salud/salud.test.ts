import { describe, expect, test } from "vitest";
import { evaluarSalud } from "@/salud/salud";

describe("evaluarSalud", () => {
  test("responde solo estado y versión", () => {
    expect(evaluarSalud("abc123")).toEqual({ estado: "ok", version: "abc123" });
  });
});
