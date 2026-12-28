// Argumentos y ayuda de scripts/registrar-comision-dividendos.ts (INV-SPEC-28, F3: src/dividendos/comision/argumentos.ts):
// estrictos, sin repetir la ruta, el correo ni el id de la carga. Dos formas: registrar (--archivo) y deshacer
// (--deshacer --carga <id>). Datos inventados.
import { describe, expect, it } from "vitest";
import { PARE_VIA_B } from "@/cli/via-b";
import { USO_COMISION, USO_VIA_B_COMISION, leerArgumentosComision, salidaUsoComision } from "@/dividendos/comision/argumentos";

const EMAIL = "dueno-comision@ejemplo.invalid";
const RUTA = "/carpeta/privada/neto-real.ficticio.csv";
const CARGA = "cm0cargaficticia00000001x";

describe("comisión de dividendos · argumentos · registrar", () => {
  it("--archivo y --email obligatorios; --aplicar opcional (sin él, ensayo); el correo sin espacios", () => {
    expect(leerArgumentosComision(["--archivo", RUTA, "--email", ` ${EMAIL} `])).toEqual({ ok: true, operacion: "REGISTRAR", archivo: RUTA, email: EMAIL, aplicar: false });
    expect(leerArgumentosComision(["--aplicar", "--email", EMAIL, "--archivo", RUTA])).toEqual({ ok: true, operacion: "REGISTRAR", archivo: RUTA, email: EMAIL, aplicar: true });
  });

  it("lo que no se reconoce sale con su código y nunca repite la ruta, el correo ni la carga", () => {
    const casos: [readonly string[], string][] = [
      [[], "FALTA_ARCHIVO"],
      [["--email", EMAIL], "FALTA_ARCHIVO"],
      [["--archivo", RUTA], "FALTA_EMAIL"],
      [["--archivo", RUTA, "--email", EMAIL, "--archivo", RUTA], "OPCION_REPETIDA"],
      [["--archivo", RUTA, "--email", EMAIL, "--aplicar", "--aplicar"], "OPCION_REPETIDA"],
      [["--archivo", RUTA, "--email", EMAIL, "suelto"], "ARGUMENTOS_INVALIDOS"],
      [["--archivo", RUTA, "--email", EMAIL, "--"], "ARGUMENTOS_INVALIDOS"],
      [["--archivo", RUTA, "--email", EMAIL, "--fondo", "4613927"], "ARGUMENTOS_INVALIDOS"],
      [["--archivo", RUTA, "--email", EMAIL, "--carga", CARGA], "ARGUMENTOS_INVALIDOS"],
      [["--archivo", "--email", EMAIL], "ARGUMENTOS_INVALIDOS"],
      [["--archivo=-x.csv", "--email", EMAIL], "ARGUMENTOS_INVALIDOS"],
      [["--archivo", " ", "--email", EMAIL], "FALTA_ARCHIVO"],
      [["--archivo", "/carpeta/neto.txt", "--email", EMAIL], "ARCHIVO_NO_CSV"],
      [["--archivo", RUTA, "--email", "no-es-correo"], "EMAIL_INVALIDO"],
      [["--archivo", RUTA, "--email=--d@x.invalid"], "EMAIL_INVALIDO"],
    ];
    for (const [argv, codigo] of casos) {
      const r = leerArgumentosComision(argv);
      expect(r, argv.join(" ")).toEqual({ ok: false, codigo });
      expect(JSON.stringify(r)).not.toMatch(/ejemplo\.invalid|carpeta|cm0carga/);
    }
  });
});

describe("comisión de dividendos · argumentos · deshacer", () => {
  it("--deshacer --carga <id> --email; --aplicar opcional; sin archivo", () => {
    expect(leerArgumentosComision(["--deshacer", "--carga", CARGA, "--email", EMAIL])).toEqual({ ok: true, operacion: "DESHACER", cargaId: CARGA, email: EMAIL, aplicar: false });
    expect(leerArgumentosComision(["--aplicar", "--email", EMAIL, "--carga", CARGA, "--deshacer"])).toEqual({ ok: true, operacion: "DESHACER", cargaId: CARGA, email: EMAIL, aplicar: true });
  });

  it("lo que no se reconoce, con su código y sin repetir lo escrito", () => {
    const casos: [readonly string[], string][] = [
      [["--deshacer", "--email", EMAIL], "FALTA_CARGA"],
      [["--deshacer", "--carga", CARGA], "FALTA_EMAIL"],
      [["--deshacer", "--carga", CARGA, "--email", EMAIL, "--archivo", RUTA], "ARGUMENTOS_INVALIDOS"],
      [["--deshacer", "--carga", CARGA, "--email", EMAIL, "--carga", CARGA], "OPCION_REPETIDA"],
      [["--deshacer", "--deshacer", "--carga", CARGA, "--email", EMAIL], "OPCION_REPETIDA"],
      [["--deshacer", "--carga", "CARGA-con-mayusculas", "--email", EMAIL], "CARGA_INVALIDA"],
      [["--deshacer", "--carga", "corta", "--email", EMAIL], "CARGA_INVALIDA"],
      [["--deshacer", "--carga", "a".repeat(41), "--email", EMAIL], "CARGA_INVALIDA"],
      [["--deshacer", "--carga=-cm0cargaficticia00000001x", "--email", EMAIL], "CARGA_INVALIDA"],
      [["--deshacer", "--carga", `${CARGA}'; DROP`, "--email", EMAIL], "CARGA_INVALIDA"],
      [["--deshacer", "--carga", CARGA, "--email", "no-es-correo"], "EMAIL_INVALIDO"],
      [["--carga", CARGA, "--email", EMAIL, "--archivo", RUTA], "ARGUMENTOS_INVALIDOS"],
    ];
    for (const [argv, codigo] of casos) {
      const r = leerArgumentosComision(argv);
      expect(r, argv.join(" ")).toEqual({ ok: false, codigo });
      expect(JSON.stringify(r)).not.toMatch(/ejemplo\.invalid|carpeta|cm0carga|DROP/);
    }
  });
});

describe("comisión de dividendos · la ayuda", () => {
  it("local y vía B: el CSV, el ensayo, el deshacer, el rechazo del real divergente y las salidas", () => {
    for (const uso of [USO_COMISION, USO_VIA_B_COMISION]) {
      expect(uso).toMatch(/fecha,nemotecnico,neto,fuente/);
      expect(uso).toMatch(/APP_TRII/);
      expect(uso).toMatch(/--deshacer/);
      expect(uso).toMatch(/--aplicar/);
      expect(uso).toMatch(/nunca crea un dividendo/);
      expect(uso).toMatch(/0 bien · 1 .* · 2 .* · 3 rechazado/);
    }
    expect(USO_COMISION).toContain("npx tsx scripts/registrar-comision-dividendos.ts");
    expect(USO_VIA_B_COMISION).not.toContain("npx tsx");
    expect(USO_VIA_B_COMISION).toContain("cargar-prod.sh registrar-comision-dividendos");
    expect(USO_VIA_B_COMISION).toContain("cargar-prod.sh deshacer-comision-dividendos");
  });

  it("uso inválido: 2, con el código; en producción, la ayuda de la vía B y la frase de parar", () => {
    const local = salidaUsoComision("FALTA_EMAIL", { produccion: false });
    expect(local.codigoSalida).toBe(2);
    expect(local.errores.join("\n")).toContain("❌ argumentos · FALTA_EMAIL");
    expect(local.errores.join("\n")).toContain("npx tsx");
    const prod = salidaUsoComision("FALTA_EMAIL", { produccion: true });
    expect(prod.errores.at(-1)).toBe(PARE_VIA_B);
    expect(prod.errores.join("\n")).not.toContain("npx tsx");
  });
});
