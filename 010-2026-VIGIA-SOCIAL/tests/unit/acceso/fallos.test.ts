/** Registro de fallos (§3.2): motivo de lista cerrada, una línea por minuto y motivo, y nada del pedido. */
import { describe, expect, test, vi } from "vitest";
import { crearRegistroDeFallos, type Fallo, type Motivo } from "@/acceso/fallos";
import { crearRegistro } from "@/registro/log";

const MINUTO = 60_000;

function montar(anotar?: Parameters<typeof crearRegistroDeFallos>[0]["anotar"]) {
  const lineas: string[] = [];
  const reloj = { ahora: 0 };
  const registrar = crearRegistroDeFallos({
    registro: crearRegistro({ nivel: "debug", escribir: (linea) => lineas.push(linea) }),
    ahora: () => reloj.ahora,
    anotar,
  });
  const leidas = () => lineas.map((linea) => JSON.parse(linea));
  return { registrar, reloj, lineas, leidas };
}

const fallo: Fallo = { operacion: "entrada", motivo: "firma_no_valida" };
const conocido = { credencial: Buffer.from("credencial-secreta") };

describe("la línea", () => {
  test("lleva operación y motivo, y nada más", async () => {
    const { registrar, leidas } = montar();

    await registrar({ ...fallo, error: new Error("reto secreto") } as Fallo, conocido);

    expect(leidas()).toEqual([
      { ts: expect.any(String), nivel: "warn", msg: "acceso: intento fallido", operacion: "entrada", motivo: "firma_no_valida" },
    ]);
  });

  test("un motivo fuera de la lista sale como «otro», sin repetir lo que llegó", async () => {
    const { registrar, lineas, leidas } = montar();

    for (let i = 0; i < 1000; i++) {
      await registrar({ operacion: "entrada", motivo: `secreto-${i}` as Motivo });
    }
    await registrar({ operacion: "entrada", motivo: "toString" as Motivo });

    expect(leidas()).toHaveLength(1);
    expect(leidas()[0]).toMatchObject({ motivo: "otro" });
    expect(lineas.join("")).not.toContain("secreto");
  });

  test("una operación fuera de la lista tampoco se repite", async () => {
    const { registrar, lineas } = montar();
    await registrar({ operacion: "secreto" as Fallo["operacion"], motivo: "forma" });
    expect(lineas.join("")).not.toContain("secreto");
  });
});

describe("una línea por minuto y motivo", () => {
  test("repetido dentro del minuto no escribe; al cumplirse, sí", async () => {
    const { registrar, reloj, lineas } = montar();

    await registrar(fallo);
    reloj.ahora = MINUTO - 1;
    for (let i = 0; i < 200; i++) await registrar(fallo);
    expect(lineas).toHaveLength(1);

    reloj.ahora = MINUTO;
    await registrar(fallo);
    expect(lineas).toHaveLength(2);
  });

  test("cada motivo lleva su minuto", async () => {
    const { registrar, lineas } = montar();

    await registrar(fallo);
    await registrar({ ...fallo, motivo: "reto" });
    await registrar({ ...fallo, motivo: "reto" });

    expect(lineas).toHaveLength(2);
  });
});

describe("anotar en la base", () => {
  test("sin quién anote, registrar no falla aunque se sepa la llave", async () => {
    const { registrar, lineas } = montar();
    await expect(registrar(fallo, conocido)).resolves.toBeUndefined();
    expect(lineas).toHaveLength(1);
  });

  test("con llave o enlace conocido anota cada vez, aunque no escriba línea", async () => {
    const anotar = vi.fn(async () => true);
    const { registrar } = montar(anotar);
    const enlace = { enlace: Buffer.alloc(32) };

    await registrar(fallo, conocido);
    await registrar(fallo, conocido);
    await registrar({ operacion: "registro", motivo: "reto" }, enlace);

    expect(anotar.mock.calls).toEqual([
      [fallo, conocido],
      [fallo, conocido],
      [{ operacion: "registro", motivo: "reto" }, enlace],
    ]);
  });

  test("con el plazo de la operación vencido no anota, pero deja la línea", async () => {
    const anotar = vi.fn(async () => true);
    const { registrar, lineas } = montar(anotar);
    await registrar(fallo, conocido, AbortSignal.abort());
    expect(anotar).not.toHaveBeenCalled();
    expect(lineas).toHaveLength(1);
  });

  test("un fallo anónimo no anota", async () => {
    const anotar = vi.fn(async () => true);
    const { registrar } = montar(anotar);
    await registrar(fallo);
    expect(anotar).not.toHaveBeenCalled();
  });

  test.each([
    ["rechaza", async () => Promise.reject(new Error("valor secreto de Prisma"))],
    [
      "lanza",
      (): Promise<never> => {
        throw new Error("valor secreto de Prisma");
      },
    ],
  ])("si anotar %s, no sale el error y queda dicho sin su mensaje", async (_caso, anotar) => {
    const { registrar, lineas, leidas } = montar(anotar);

    await expect(registrar(fallo, conocido)).resolves.toBeUndefined();
    await registrar(fallo, conocido);

    expect(leidas().map((l) => l.motivo)).toEqual(["firma_no_valida", "base"]);
    expect(lineas.join("")).not.toContain("secreto");
  });
});

describe("el de la web", () => {
  test("escribe en la salida estándar", async () => {
    vi.resetModules();
    const escribir = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const { registrarFallo } = await import("@/acceso/fallos");

    await registrarFallo({ operacion: "registro", motivo: "cupo" });

    expect(escribir).toHaveBeenCalledWith(expect.stringContaining('"motivo":"cupo"'));
    escribir.mockRestore();
  });
});
