// desplegar-prod.sh · A-5b: la retención de imágenes y .tar del final del despliegue no dice «borrado» de lo que no
// borró, avisa lo que de verdad borró en un resumen (aunque algo falle) y, si el proceso muere a mitad, la vuelta atrás
// dice hasta dónde llegó. Los nombres con sha de 40 hex se imprimen con el sha corto de 7 (`inv-008-app:ccccccc`).
// Solo en producción (inv-008-prod): como en desplegar-prod.test.ts, se prueban las funciones con `funcion` y el
// proyecto fijado DESPUÉS del source. Todo con falsos (docker) y datos ficticios.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, crearFalsos, entorno, funcion, ruta008 } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const script = ruta008("scripts/desplegar-prod.sh");
const actual = "a".repeat(40);
const anterior = "b".repeat(40);
const viejo = "c".repeat(40);
const CORTO = "ccccccc";
const CINTURON = '[ "$(command -v docker)" = "$FALSO_BIN/docker" ] || exit 97';
const fijar = [CINTURON, "INV_PROYECTO_ACTIVO='inv-008-prod'", 'INV_RAIZ="$T_BASE"', 'INV_ESTADO_DIR="$T_BASE/estado"', `SHA='${actual}'`].join("; ");
const tresEtiquetas = (sha: string) => [`inv-008-app:${sha}`, `inv-008-migrador:${sha}`, `inv-008-vigia:${sha}`];
const IMAGENES_CORTAS = [`inv-008-app:${CORTO}`, `inv-008-migrador:${CORTO}`, `inv-008-vigia:${CORTO}`];
const TARS_CORTOS = [`inv-008-${CORTO}.tar`, `inv-008-${CORTO}.tar.sha256`];

/** Raíz temporal con sha-anterior, .tar de tres shas y las imágenes de los tres en el docker falso (como en desplegar-prod.test.ts). */
function preparar(extra: Record<string, string> = {}, conViejo = true) {
  const base = carpetaTemporal("retencion-a5b");
  const falsos = crearFalsos(base);
  mkdirSync(path.join(base, "estado"));
  writeFileSync(path.join(base, "estado", "sha-anterior"), `${anterior}\n`);
  const dir = path.join(base, "imagenes");
  mkdirSync(dir);
  const shas = conViejo ? [actual, anterior, viejo] : [actual, anterior];
  for (const s of shas) {
    writeFileSync(path.join(dir, `inv-008-${s}.tar`), "x");
    writeFileSync(path.join(dir, `inv-008-${s}.tar.sha256`), "x");
  }
  const imagenes = [...shas.flatMap(tresEtiquetas), "pi-app:latest", ""];
  const env = entorno(falsos, { FALSO_BIN: falsos.fijos, FALSO_IMAGENES: imagenes.join("\\n"), T_BASE: base, ...extra });
  return { base, dir, falsos, env };
}

/** Las líneas de la retención que imprime el script (con su prefijo). */
const lineasRetencion = (stderr: string) => stderr.split("\n").filter((l) => l.startsWith("[desplegar-prod]") && /retención/.test(l));
/** Lo que el resumen dice que borró: [] si dice que no borró nada; null si no hay resumen. */
function resumenBorrado(stderr: string): string[] | null {
  const linea = stderr.split("\n").find((l) => /\[desplegar-prod\] retención: (borró \d+: |no borró ninguna)/.test(l));
  if (linea === undefined) return null;
  const m = /borró (\d+): (.*)$/.exec(linea);
  if (!m) return [];
  const items = m[2]!.split(", ");
  expect(items, linea).toHaveLength(Number(m[1]));
  return items;
}
const borradas = (ll: string[][]) => ll.filter((l) => l[0] === "docker" && l[1] === "image" && l[2] === "rm").map((l) => l[3]);

describe("desplegar-prod.sh · retención: resumen, avisos veraces y sha corto (A-5b)", () => {
  it("el resumen dice lo que borró (imágenes y .tar) con el sha corto de 7; ningún aviso de la retención trae 12 hex seguidos", () => {
    const { dir, falsos, env } = preparar();
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(borradas(falsos.llamadas()).sort()).toEqual(tresEtiquetas(viejo).sort());
    expect(resumenBorrado(r.stderr)).toEqual([...IMAGENES_CORTAS, ...TARS_CORTOS]);
    for (const l of lineasRetencion(r.stderr)) expect(l, l).not.toMatch(/[0-9a-f]{12}/);
    expect(readdirSync(dir)).not.toContain(`inv-008-${viejo}.tar`);
  });

  it("sin nada que borrar, el resumen lo dice", () => {
    const { falsos, env } = preparar({}, false);
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(resumenBorrado(r.stderr)).toEqual([]);
    expect(borradas(falsos.llamadas())).toEqual([]);
  });

  // T-A5-7: hoy `rm -f "$(ruta_escribible …)"; informar borrado` dice «borrado» de un .tar que es un enlace simbólico (no se borra).
  it("un .tar viejo que es un enlace simbólico NO se borra, NO se dice «borrado» de ese nombre y no entra al resumen", () => {
    const { base, dir, env } = preparar();
    const objetivo = path.join(base, "objetivo-ficticio.txt");
    writeFileSync(objetivo, "ajeno\n");
    const enlace = path.join(dir, `inv-008-${viejo}.tar`);
    rmSync(enlace);
    symlinkSync(objetivo, enlace);
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(objetivo, "utf8")).toBe("ajeno\n");
    expect(existsSync(enlace)).toBe(true);
    expect(r.stderr).not.toMatch(/retención: borrado inv-008-c+\.tar$/m);
    expect(lineasRetencion(r.stderr).join("\n")).toMatch(new RegExp(`no se borra inv-008-${CORTO}\\.tar\\b`));
    // El .sha256 (archivo normal) sí se borró; el enlace no está en el resumen.
    expect(resumenBorrado(r.stderr)).toEqual([...IMAGENES_CORTAS, `inv-008-${CORTO}.tar.sha256`]);
  });

  it("un .tar que no se puede borrar (carpeta sin permiso de escritura) dice «no se pudo borrar», no «borrado», y no entra al resumen", () => {
    const { dir, env } = preparar();
    chmodSync(dir, 0o555);
    try {
      const r = funcion(script, `${fijar}; retener`, env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toMatch(/retención: borrado inv-008-c+\.tar/);
      for (const nombre of TARS_CORTOS) expect(lineasRetencion(r.stderr).join("\n"), nombre).toContain(`no se pudo borrar ${nombre}`);
      expect(resumenBorrado(r.stderr)).toEqual(IMAGENES_CORTAS);
      expect(existsSync(path.join(dir, `inv-008-${viejo}.tar`))).toBe(true);
    } finally {
      chmodSync(dir, 0o755);
    }
  });

  // T-A5-8
  it("una imagen que no se pudo borrar dice «no se pudo borrar», no «borrada», y queda fuera del resumen; las demás sí cuentan", () => {
    const { falsos, env } = preparar({ FALSO_RM_IMAGEN_RC: "1", FALSO_RM_IMAGEN_REF: `inv-008-migrador:${viejo}` });
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(borradas(falsos.llamadas()).sort()).toEqual(tresEtiquetas(viejo).sort());
    const lineas = lineasRetencion(r.stderr).join("\n");
    expect(lineas).toContain(`no se pudo borrar la imagen inv-008-migrador:${CORTO}`);
    expect(lineas).not.toMatch(/borrada inv-008-migrador/);
    expect(lineas).toContain(`borrada inv-008-app:${CORTO}`);
    expect(resumenBorrado(r.stderr)).toEqual([`inv-008-app:${CORTO}`, `inv-008-vigia:${CORTO}`, ...TARS_CORTOS]);
  });

  it("si ninguna imagen se pudo borrar, el resumen cuenta solo los .tar y el despliegue sigue", () => {
    const { env } = preparar({ FALSO_RM_IMAGEN_RC: "1" });
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(resumenBorrado(r.stderr)).toEqual(TARS_CORTOS);
  });

  it("«borrada» sale DESPUÉS del `docker image rm`: si todos fallan, no se dice «borrada» de ninguna", () => {
    const { env } = preparar({ FALSO_RM_IMAGEN_RC: "1" });
    const r = funcion(script, `${fijar}; purgar_imagenes`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toMatch(/borrad[ao]/);
    expect(r.stderr.match(/no se pudo borrar la imagen/g)).toHaveLength(3);
  });

  it("si `docker image ls` falla, lo avisa (hoy no dice nada) y no borra lo que no pudo listar", () => {
    const { falsos, env } = preparar({ FALSO_IMAGE_LS_RC: "1" });
    const r = funcion(script, `${fijar}; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(lineasRetencion(r.stderr).join("\n")).toMatch(/no se pudo listar las imágenes de inv-008-app/);
    expect(borradas(falsos.llamadas())).toEqual([]);
    expect(resumenBorrado(r.stderr)).toEqual(TARS_CORTOS);
  });

  // La trampa de la vuelta atrás: si el proceso muere a mitad de la retención (SIGTERM), dice hasta dónde llegó.
  it("si el proceso muere a mitad de la retención, vuelta_atras dice «retención cortada; alcanzó a borrar: …»", () => {
    const { env } = preparar();
    const codigo = [
      fijar,
      "trap vuelta_atras EXIT",
      // El docker del test: al borrar la tercera imagen, el proceso recibe SIGTERM (las dos primeras ya se borraron).
      `docker() { if [ "\${1:-} \${2:-}" = "image rm" ] && [ "\${3:-}" = "inv-008-vigia:${viejo}" ]; then kill -TERM $$; fi; command docker "$@"; }`,
      "retener",
    ].join("; ");
    const r = funcion(script, codigo, env);
    expect(r.stderr).toContain(`retención cortada; alcanzó a borrar: inv-008-app:${CORTO}, inv-008-migrador:${CORTO}`);
    expect(r.stderr).not.toMatch(/retención: borró \d+/);
  });

  it("si la retención termina, vuelta_atras no dice nada de ella", () => {
    const { env } = preparar();
    const r = funcion(script, `${fijar}; trap vuelta_atras EXIT; VERIFICADO=1; retener`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain("retención cortada");
  });
});
