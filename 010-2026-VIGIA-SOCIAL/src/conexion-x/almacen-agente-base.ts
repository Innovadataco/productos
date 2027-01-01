/** El almacén del agente sobre PostgreSQL: turnos, renovación, identificación y retiro de un cliente. */
import type { Transaccion } from "@/db/con-cliente";
import type { AlmacenAgente, Corte, FilaConPermiso } from "./almacen";
import { cambiarFila, conBloqueo, exigirPermisos, type Cambios, type DepsBaseX } from "./base-comun";
import { conPermiso, filasVivas, type FilaBase } from "./base-filas";
import { columnasDeConstancia, finDeRetiro } from "./constancia";
import type { MotivoX } from "./contrato";
import { esperaDeRenovacion, pasoDeRenovacion, quedaDudaEnX, trasIntento, volverARenovar } from "./renovacion";
import { esperaDeRetiro, pasoPorVencimiento, vencida } from "./transiciones";

export interface DepsAlmacenAgente extends DepsBaseX {
  /** El mismo que fija `enTransaccion`. */
  readonly clienteId: string;
}

const SIN_TURNO = { turno_id: null, turno_vence_en: null } as const;
const CUENTA_X = /^[0-9]{1,19}$/;

const despues = (d: DepsAlmacenAgente, ms: number): Date => new Date(d.ahora().getTime() + ms);
const libre = (d: DepsAlmacenAgente, f: FilaBase) => f.turnoVenceEn === null || vencida(f.turnoVenceEn, d.ahora());
const sinEspera = (d: DepsAlmacenAgente, f: FilaBase) => f.proximoEn === null || vencida(f.proximoEn, d.ahora());

function paso(d: DepsAlmacenAgente, f: FilaBase) {
  const { renovacionEnvios: envios, turnoVenceEn, proximoEn, renovacionRechazos: rechazos, accesoVenceEn } = f;
  if (!accesoVenceEn) return "cortar";
  return pasoDeRenovacion({ envios, turnoVenceEn, proximoEn, rechazos, accesoVenceEn }, d.ahora());
}

const soltar = (tx: Transaccion, f: FilaBase, cambios: Cambios = {}) => cambiarFila(tx, f, { ...cambios, ...SIN_TURNO });

/** Deja de usarse y queda para retirar. */
const retirar = (d: DepsAlmacenAgente, tx: Transaccion, f: FilaBase, motivo: MotivoX, cambios: Cambios = {}) =>
  soltar(tx, f, { ...cambios, estado: "por_retirar", motivo });

const cortar = (d: DepsAlmacenAgente, tx: Transaccion, f: FilaBase) =>
  f.estado === "por_retirar"
    ? soltar(tx, f, { revisar_en_x: true })
    : retirar(d, tx, f, "renovacion_incierta", { revisar_en_x: true });

const cerrar = (tx: Transaccion, f: FilaBase, motivo: MotivoX, revisarEnX: boolean) =>
  cambiarFila(tx, f, { estado: "cerrada", motivo, revisar_en_x: revisarEnX || f.revisarEnX });

/** La vuelve a leer con el turno puesto. */
async function tomar(d: DepsAlmacenAgente, tx: Transaccion, f: FilaBase, turno: string, cambios: Cambios) {
  await cambiarFila(tx, f, { ...cambios, turno_id: turno, turno_vence_en: despues(d, d.ajustes.turnoMs) });
  const tomada = (await filasVivas(tx, d.clienteId)).find((x) => x.id === f.id);
  return tomada ? conPermiso(tomada) : null;
}

const enTurno = async (d: DepsAlmacenAgente, tx: Transaccion, turno: string) =>
  (await filasVivas(tx, d.clienteId)).find((f) => f.turnoId === turno);

const vigenteDe = async (d: DepsAlmacenAgente, tx: Transaccion) =>
  (await filasVivas(tx, d.clienteId)).find((f) => f.estado === "vigente");

type Renovacion = Pick<AlmacenAgente, "vigente" | "tomarRenovacion" | "guardarRenovacion" | "terminarRenovacion">;

const tomarRenovacion = (d: DepsAlmacenAgente) => (turno: string, id: string, version: number) =>
  conBloqueo(d, async (tx): Promise<FilaConPermiso | null> => {
    const f = await vigenteDe(d, tx);
    if (!f || f.id !== id || f.tokenVersion !== version) return null;
    const toca = paso(d, f);
    if (toca === "cortar") await cortar(d, tx, f);
    if (toca !== "enviar") return null;
    return tomar(d, tx, f, turno, { renovacion_envios: f.renovacionEnvios + 1, proximo_en: null });
  });

const guardarRenovacion = (d: DepsAlmacenAgente): Renovacion["guardarRenovacion"] => async (turno, p) => {
  exigirPermisos(p);
  return conBloqueo(d, async (tx) => {
    const filas = await filasVivas(tx, d.clienteId);
    const ya = filas.find((x) => x.turnoAplicado === turno);
    if (ya && (ya.estado === "vigente" || ya.estado === "por_retirar")) {
      return { estado: ya.estado, pudoSobrar: ya.permisoSobrante };
    }
    const f = filas.find((x) => x.turnoId === turno && x.renovacionEnvios > 0);
    if (!f || (f.estado !== "vigente" && f.estado !== "por_retirar")) return { estado: "turno_perdido" as const };
    const pudoSobrar = f.renovacionEnvios > 1;
    await soltar(tx, f, {
      permiso_sobre: p.sobre, llave_version: p.llaveVersion, acceso_vence_en: p.accesoVenceEn, permisos: p.permisos,
      token_version: f.tokenVersion + 1, renovacion_envios: 0, permiso_sobrante: f.permisoSobrante || pudoSobrar,
      turno_aplicado: turno, acceso_emitido_en: d.ahora(), renovacion_rechazos: 0,
    });
    return { estado: f.estado, pudoSobrar };
  });
};

const terminarRenovacion = (d: DepsAlmacenAgente): Renovacion["terminarRenovacion"] => (turno, desenlace) =>
  conBloqueo(d, async (tx): Promise<Corte | undefined> => {
    const f = await enTurno(d, tx, turno);
    if (!f || f.renovacionEnvios === 0) return;
    const r = trasIntento(f.renovacionEnvios, desenlace);
    if (r.accion === "cortar") {
      await cortar(d, tx, f);
      // En `por_retirar` ya estaba sin uso: no es un corte.
      return f.estado === "vigente" ? { id: f.id, motivo: "renovacion_incierta" as const } : undefined;
    }
    if (r.accion === "cerrar") {
      const motivo = f.estado === "vigente" ? r.motivo : (f.motivo ?? r.motivo);
      // Con el retiro ya pedido, que X dé por muerta la renovación no prueba que el acceso no sirva.
      await cerrar(tx, f, motivo, f.permisoSobrante || r.revisarEnX || f.estado === "por_retirar");
      return { id: f.id, motivo };
    }
    // Pedido el retiro, no hay nada que esperar: retirar no depende de renovar.
    const rechazos = f.renovacionRechazos + (r.rechazo ? 1 : 0);
    const propia = r.rechazo ? esperaDeRenovacion(rechazos, d.ajustes) : d.ajustes.esperaRenovacionMs;
    const minima = despues(d, r.espera === "reintento" ? d.ajustes.esperaReintentoMs : propia);
    const volverEn = desenlace.clase === "sin_gasto" ? desenlace.volverEn : undefined;
    const hasta = volverARenovar(minima, volverEn, d.ahora(), d.ajustes);
    const proximo_en = f.estado === "vigente" ? hasta : null;
    await soltar(tx, f, { renovacion_envios: r.envios, renovacion_rechazos: rechazos, proximo_en });
  });

async function apartarPorPlazo(d: DepsAlmacenAgente, tx: Transaccion): Promise<Corte[]> {
  const movidas: Corte[] = [];
  for (const f of (await filasVivas(tx, d.clienteId)).filter((x) => vencida(x.venceEn, d.ahora()))) {
    const porVencer = pasoPorVencimiento(f.estado);
    if (!porVencer) continue;
    if (porVencer.a === "cerrada") await cerrar(tx, f, porVencer.motivo, true);
    else await cambiarFila(tx, f, { estado: porVencer.a, motivo: porVencer.motivo });
    movidas.push({ id: f.id, motivo: porVencer.motivo });
  }
  return movidas;
}

const apartarVencidas = (d: DepsAlmacenAgente) => () =>
  conBloqueo(d, async (tx) => {
    await tx.$executeRaw`DELETE FROM x_intento WHERE cliente_id = ${d.clienteId}::text::uuid
      AND vence_en <= ${d.ahora().toISOString()}::text::timestamptz`;
    const movidas = await apartarPorPlazo(d, tx);
    const agotada = (f: FilaBase) =>
      f.estado === "identificando" && f.intentos >= d.ajustes.intentosIdentificar && libre(d, f);
    for (const f of (await filasVivas(tx, d.clienteId)).filter(agotada)) {
      await retirar(d, tx, f, "no_se_supo_la_cuenta");
      movidas.push({ id: f.id, motivo: "no_se_supo_la_cuenta" });
    }
    for (const f of await filasVivas(tx, d.clienteId)) {
      if (f.estado !== "vigente" || paso(d, f) !== "cortar") continue;
      await cortar(d, tx, f);
      movidas.push({ id: f.id, motivo: "renovacion_incierta" });
    }
    return movidas;
  });

type Identificacion = Pick<AlmacenAgente, "tomarIdentificacion" | "guardarCuenta" | "terminarIdentificacion">;

const tomarIdentificacion = (d: DepsAlmacenAgente) => (turno: string) =>
  conBloqueo(d, async (tx) => {
    await apartarPorPlazo(d, tx);
    const filas = await filasVivas(tx, d.clienteId);
    const f = filas.find((x) => x.estado === "identificando" && libre(d, x) && sinEspera(d, x));
    if (!f || f.intentos >= d.ajustes.intentosIdentificar) return null;
    return tomar(d, tx, f, turno, { intentos: f.intentos + 1 });
  });

const guardarCuenta = (d: DepsAlmacenAgente): Identificacion["guardarCuenta"] => async (turno, cuenta) => {
  if (!CUENTA_X.test(cuenta.id)) throw new RangeError("El id de la cuenta de X no es válido.");
  return conBloqueo(d, async (tx) => {
    await apartarPorPlazo(d, tx);
    const f = await enTurno(d, tx, turno);
    if (!f || f.estado !== "identificando") {
      if (f?.estado === "por_retirar" && f.renovacionEnvios === 0) await soltar(tx, f);
      return "turno_perdido" as const;
    }
    const [fija] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT cuenta_x_id AS id FROM x_cuenta WHERE cliente_id = ${d.clienteId}::text::uuid`;
    if (fija && fija.id !== cuenta.id) {
      await retirar(d, tx, f, "cuenta_distinta");
      return "cuenta_distinta" as const;
    }
    await soltar(tx, f, {
      estado: "por_confirmar", cuenta_x_id: cuenta.id, cuenta_usuario: cuenta.usuario, cuenta_nombre: cuenta.nombre,
      proximo_en: null, vence_en: despues(d, d.ajustes.confirmarMs),
    });
    return "por_confirmar" as const;
  });
};

const terminarIdentificacion =
  (d: DepsAlmacenAgente): Identificacion["terminarIdentificacion"] =>
  (turno, fallo, volverEn) =>
    conBloqueo(d, async (tx) => {
      const f = await enTurno(d, tx, turno);
      // Con envíos sin resolver el turno es de una renovación, no de esto.
      if (!f || f.renovacionEnvios > 0) return;
      if (f.estado === "por_retirar") return void (await soltar(tx, f));
      if (f.estado !== "identificando") return;
      if (fallo !== "reintentar") return void (await retirar(d, tx, f, fallo));
      const tarde = volverEn !== undefined && f.venceEn !== null && volverEn >= f.venceEn;
      if (tarde || f.intentos >= d.ajustes.intentosIdentificar) {
        return void (await retirar(d, tx, f, "no_se_supo_la_cuenta"));
      }
      const minima = despues(d, d.ajustes.esperaIdentificacionMs);
      await soltar(tx, f, { proximo_en: volverEn && volverEn > minima ? volverEn : minima });
    });

type Retiro = Pick<AlmacenAgente, "tomarRetiro" | "terminarRetiro">;

const tomarRetiro = (d: DepsAlmacenAgente) => (turno: string) =>
  conBloqueo(d, async (tx) => {
    const filas = await filasVivas(tx, d.clienteId);
    const f = filas.find((x) => x.estado === "por_retirar" && libre(d, x) && sinEspera(d, x));
    if (!f) return null;
    const intentos = f.intentos + 1;
    return tomar(d, tx, f, turno, { intentos, proximo_en: despues(d, esperaDeRetiro(intentos, d.ajustes)) });
  });

const terminarRetiro = (d: DepsAlmacenAgente): Retiro["terminarRetiro"] => (turno, resultado) =>
  conBloqueo(d, async (tx): Promise<Corte | undefined> => {
    const f = await enTurno(d, tx, turno);
    if (!f || f.estado !== "por_retirar" || !f.motivo || !f.retiroPedidoEn) return;
    const intentado = resultado.clase === "intentado" ? resultado : null;
    const cuenta = {
      ...(intentado ? columnasDeConstancia(intentado.constancia) : {}),
      retiros_enviados: f.retirosEnviados + (intentado?.salio ? 1 : 0),
    };
    const venceEn = f.accesoVenceEn ?? new Date(0);
    const fin = intentado && finDeRetiro(intentado.constancia, venceEn, d.ahora(), d.ajustes.margenComprobacionMs);
    // Sin un solo envío no se abandona (en X seguiría vivo sin haberlo intentado), salvo que no haya qué enviar.
    const abandonable = !intentado || cuenta.retiros_enviados > 0;
    const abandono = abandonable && d.ahora().getTime() - f.retiroPedidoEn.getTime() >= d.ajustes.abandonoRetiroMs;
    if (!fin && !abandono) return void (await soltar(tx, f, cuenta));
    const revisar_en_x = fin !== "comprobado" || quedaDudaEnX({ ...f, envios: f.renovacionEnvios });
    await cambiarFila(tx, f, { ...cuenta, estado: "cerrada", motivo: f.motivo, revisar_en_x });
    return fin ? undefined : { id: f.id, motivo: f.motivo };
  });

export function crearAlmacenAgenteBase(d: DepsAlmacenAgente): AlmacenAgente {
  return {
    clienteId: d.clienteId,
    vigente: () =>
      d.enTransaccion(async (tx) => {
        const f = await vigenteDe(d, tx);
        return f && paso(d, f) !== "cortar" ? conPermiso(f) : null;
      }),
    tomarRenovacion: tomarRenovacion(d),
    guardarRenovacion: guardarRenovacion(d),
    terminarRenovacion: terminarRenovacion(d),
    apartarVencidas: apartarVencidas(d),
    tomarIdentificacion: tomarIdentificacion(d),
    guardarCuenta: guardarCuenta(d),
    terminarIdentificacion: terminarIdentificacion(d),
    tomarRetiro: tomarRetiro(d),
    terminarRetiro: terminarRetiro(d),
  };
}
