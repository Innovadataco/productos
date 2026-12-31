import { createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { huellaDe } from "@/lectura/huella";

const llave = Buffer.alloc(32, 5);

describe("huella", () => {
  test("32 bytes, estable para la misma llave e id", () => {
    expect(huellaDe("100", llave)).toHaveLength(32);
    expect(huellaDe("100", llave)).toEqual(huellaDe("100", Buffer.from(llave)));
  });

  test("otra llave u otro id dan otra huella", () => {
    expect(huellaDe("100", randomBytes(32))).not.toEqual(huellaDe("100", llave));
    expect(huellaDe("101", llave)).not.toEqual(huellaDe("100", llave));
  });

  // Vector armado aparte: fija HKDF, la etiqueta de la subllave y HMAC-SHA256.
  test("es HMAC-SHA256 con una subllave derivada, no con la llave ni sin llave", () => {
    const sub = Buffer.from(hkdfSync("sha256", llave, Buffer.alloc(0), "vs010|huella|v1", 32));
    expect(huellaDe("100", llave)).toEqual(createHmac("sha256", sub).update("100").digest());
    expect(huellaDe("100", llave)).not.toEqual(createHmac("sha256", llave).update("100").digest());
    expect(huellaDe("100", llave)).not.toEqual(createHash("sha256").update("100").digest());
  });

  test.each(["", "abc", "1".repeat(20)])("un id %j no se acepta", (id) => {
    expect(() => huellaDe(id, llave)).toThrow(/huella/);
  });

  test("una llave que no es de 32 bytes no se acepta", () => {
    expect(() => huellaDe("100", Buffer.alloc(16))).toThrow(/huella/);
  });
});
