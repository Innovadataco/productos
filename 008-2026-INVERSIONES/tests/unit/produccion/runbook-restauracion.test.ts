// Candado del runbook §6: la prueba de restauración mensual dice el comando que funciona en el Mac y sus avisos.
// Corrección del 2026-12-22 (verificada por el Líder): la clave de 008 NO es la de PI y BI, y la privada vive en un
// archivo en modo 600 que entra por redirección (`< "$K"`), no por el portapapeles. Si alguien vuelve a poner `pbpaste`,
// la «misma clave de PI y BI» o quita un aviso, falla.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ruta008 } from "./falsos";

const RUNBOOK = readFileSync(ruta008("docs/despliegue/produccion.md"), "utf8");

/** El bloque de la prueba mensual: desde su título hasta la sección siguiente (## 7). */
function pruebaMensual(): string {
  const inicio = RUNBOOK.indexOf("**Prueba de restauración mensual**");
  const fin = RUNBOOK.indexOf("\n## 7 ", inicio);
  expect(inicio, "falta la prueba de restauración mensual en el §6").toBeGreaterThan(-1);
  expect(fin, "la prueba mensual debe quedar dentro del §6").toBeGreaterThan(inicio);
  return RUNBOOK.slice(inicio, fin);
}

/** Todo el §6: desde su título hasta la sección siguiente (## 7). */
function seccion6(): string {
  const inicio = RUNBOOK.indexOf("## 6 ·");
  const fin = RUNBOOK.indexOf("\n## 7 ", inicio);
  expect(inicio, "falta el §6 en el runbook").toBeGreaterThan(-1);
  expect(fin, "el §6 debe terminar antes del §7").toBeGreaterThan(inicio);
  return RUNBOOK.slice(inicio, fin);
}

describe("runbook §6 · prueba de restauración mensual", () => {
  it("identifica la clave derivando la pública desde el archivo (< \"$K\"), sin mostrarla y sin portapapeles", () => {
    const b = pruebaMensual();
    expect(b).toContain("--entrypoint age-keygen");
    expect(b).toMatch(/age-keygen[^\n]*\s-y\b/);
    expect(b).toMatch(/age-keygen[^\n]*\s-y\s*< "\$K"\s*$/m);
    expect(b).not.toContain("pbpaste");
    expect(b).not.toContain("printf 'AGE-SECRET-KEY-'");
  });

  it("verifica con solo conteos (tablas con datos, orden y lote), sin red y en amd64", () => {
    const b = pruebaMensual();
    expect(b).toContain("--network none");
    expect(b).toContain("--platform linux/amd64");
    expect(b).toContain("age -d -i -");
    expect(b).toContain("pg_restore -f -");
    expect(b).toMatch(/tablas con datos/);
    expect(b).toContain('"public.orden"');
    expect(b).toContain('"public.lote"');
  });

  it("trabaja en una carpeta 700 del home (Docker Desktop no ve /private/tmp) y la borra al terminar", () => {
    const b = pruebaMensual();
    expect(b).toContain("umask 077");
    expect(b).toMatch(/mkdir -m 700 ~\//);
    expect(b).toMatch(/rm -rf ~\//);
    expect(b).toContain("/private/tmp");
    expect(b).not.toContain("pbcopy");
  });

  it("la clave de 008 NO es la de PI y BI; va en un archivo 600, no por el portapapeles", () => {
    const b = pruebaMensual();
    expect(b).toContain("Terminal de macOS");
    expect(b).toMatch(/nunca en una sesión de Claude/);
    expect(b).toContain("inversiones-008.age.key");
    expect(b).toContain("~/.config/idc-respaldos/");
    expect(b).toMatch(/\b600\b/);
    expect(b).toContain("/etc/idc-respaldos/age.pub");
    expect(b).toMatch(/verificado por el Líder, 22-12/i);
    expect(b).toMatch(/solo[^\n]*respaldos de 008/i);
    expect(b).not.toContain("la misma de PI y BI");
    expect(b).not.toContain("Portapapeles Universal");
    expect(b).not.toMatch(/historial del portapapeles/);
    expect(b).not.toContain("nunca en un archivo");
    expect(b).not.toContain("nunca se guarda en un archivo");
  });

  it("todo docker run pasa por D, que va sin red; los montajes son de solo lectura y la clave entra por < \"$K\"", () => {
    const b = pruebaMensual();
    const comandos = [...b.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1] ?? "").join("\n");
    expect(comandos.match(/docker run/g)).toHaveLength(1);
    expect(comandos).toMatch(/D=\(docker run --rm -i --network none --platform linux\/amd64\)/);
    const montajes = [...b.matchAll(/-v (\S+)/g)].map((m) => m[1]);
    expect(montajes.length).toBeGreaterThan(0);
    for (const m of montajes) expect(m).toMatch(/:ro$/);
    expect(b).not.toMatch(/age -d -i (?!- )/);
    expect(b).toContain("shasum -a 256 -c");
    expect(comandos).toMatch(/^\s*K=~\/\.config\/idc-respaldos\/inversiones-008\.age\.key\s*$/m);
    expect(comandos).toMatch(/age-keygen[^\n]*\s-y\s*< "\$K"/);
    expect(comandos).toMatch(/age -d -i -[\s\S]*?echo "FALLÓ: la prueba no pasó"'\s*< "\$K"/);
    expect(comandos.match(/< "\$K"/g)).toHaveLength(2);
  });

  it("un fallo de age o de pg_restore no sale como un resultado (sin pipefail, el awk imprimía ceros)", () => {
    const b = pruebaMensual();
    expect(b).toContain("set -o pipefail");
    expect(b).toContain('FALLÓ: no se leyó ninguna tabla');
    expect(b).toContain('|| echo "FALLÓ: la prueba no pasó"');
  });

  it("fija las frecuencias del CEO: la ligera mensual, la real de (A) trimestral (la primera antes de 2027-02-21) y (B) al cambiar el esquema", () => {
    const b = pruebaMensual();
    expect(b).toMatch(/\*\*Mensual:\*\*/);
    expect(b).toMatch(/\*\*Trimestral:\*\*[^\n]*caso \(A\)[^\n]*`ok`/);
    expect(b).toContain("antes de 2027-02-21");
    expect(b).toMatch(/\*\*Caso \(B\):\*\*[^\n]*cambie el esquema de respaldo/);
    expect(b).not.toContain("su frecuencia la decide el CEO");
  });

  it("los bloques para pegar no llevan comentarios # (zsh interactivo no los reconoce por defecto)", () => {
    const bloques = [...pruebaMensual().matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
    expect(bloques.length).toBeGreaterThanOrEqual(4);
    for (const bloque of bloques) expect(bloque).not.toMatch(/\s#\s/);
  });
});

describe("runbook §6 · restauración completa (caso A) y nota de deuda", () => {
  it("en todo el §6 no queda pbpaste ni portapapeles, y la clave nunca se pega ni se guarda 'en un archivo' a la antigua", () => {
    const s6 = seccion6();
    expect(s6).not.toContain("pbpaste");
    expect(s6).not.toContain("pbcopy");
    expect(s6).not.toContain("Portapapeles Universal");
    expect(s6).not.toContain("la misma de PI y BI");
    expect(s6).not.toContain("nunca en un archivo");
    expect(s6).not.toContain("nunca se guarda en un archivo");
  });

  it("el caso (A) define K y mete la clave con < \"$K\"", () => {
    const s6 = seccion6();
    const inicio = s6.indexOf("**(A)");
    const fin = s6.indexOf("**(B)", inicio);
    expect(inicio, "falta el caso (A)").toBeGreaterThan(-1);
    expect(fin, "el caso (A) debe terminar antes del (B)").toBeGreaterThan(inicio);
    const a = s6.slice(inicio, fin);
    expect(a).toMatch(/\bK=~\/\.config\/idc-respaldos\/inversiones-008\.age\.key/);
    expect(a).toMatch(/age -d -i -[\s\S]*?< "\$K"/);
    expect(a).not.toMatch(/age -d -i (?!- )/);
  });

  it("la nota de deuda propone sumar 008 a prueba-restauracion.sh (del Líder) y no escribe el conteo esperado", () => {
    const s6 = seccion6();
    const i = s6.indexOf("prueba-restauracion.sh");
    expect(i, "falta la nota sobre prueba-restauracion.sh").toBeGreaterThan(-1);
    const nota = s6.slice(Math.max(0, i - 400), i + 800);
    expect(nota).toMatch(/propuest[\s\S]{0,200}008|008[\s\S]{0,200}propuest/i);
    expect(nota).toMatch(/del Líder/);
    expect(nota).toMatch(/conteo[\s\S]{0,200}no (va|se escribe|figura|aparece|está)[\s\S]{0,120}documento/i);
  });

  it("el §6 no trae cifras de conteo concretas (son datos de producción)", () => {
    const s6 = seccion6();
    expect(s6).not.toMatch(/orden: \d+/);
    expect(s6).not.toMatch(/lote: \d+/);
    expect(s6).not.toMatch(/tablas con datos: \d+/);
  });
});
