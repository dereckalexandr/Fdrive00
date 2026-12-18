// Segundo factor (TOTP) de los administradores. Un registro cifrado por administrador (`mfa::master` o `mfa::extra`) dentro de su empresa:
// el secreto, si ya está activo, el último paso usado (un código no sirve dos veces) y las huellas de los códigos de respaldo.
import { generarSecreto, verificarTotp, uriOtpauth, generarCodigosRespaldo, huellaCodigo, normalizarCodigoRespaldo } from "./totp-core.js";
import { cifrar, descifrar } from "./conexiones-core.js";

const secreto = () => String((globalThis as any).Deno.env.get("SESSION_SECRET") ?? "");
export const claveMfa = (principal: string) => `mfa::${principal}`;
type Registro = { secret: string; activo: boolean; ultimoPaso: number; codigos: string[] };

export async function leerMfa(sb: any, principal: string): Promise<Registro | null> {
  const g = await sb.from("kv_store").select("value").eq("key", claveMfa(principal)).maybeSingle();
  if (g.error) throw g.error;
  if (!g.data) return null;
  const r: any = await descifrar(secreto(), `${sb.empresaId}|${principal}`, g.data.value);
  return r && typeof r.secret === "string" ? (r as Registro) : null;
}
async function guardarMfa(sb: any, principal: string, r: Registro | null) {
  if (!r) { const d = await sb.from("kv_store").delete().eq("key", claveMfa(principal)); if (d.error) throw d.error; return; }
  const g = await sb.from("kv_store").upsert({ key: claveMfa(principal), value: await cifrar(secreto(), `${sb.empresaId}|${principal}`, r), shared: false, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (g.error) throw g.error;
}
export async function mfaActivo(sb: any, principal: string): Promise<boolean> { const r = await leerMfa(sb, principal); return !!r && r.activo; }
export const quitarMfa = (sb: any, principal: string) => guardarMfa(sb, principal, null);

/** Código de la aplicación (6 dígitos) o un código de respaldo (de un solo uso). Si es válido, lo deja marcado como usado. */
export async function comprobarSegundoFactor(sb: any, principal: string, codigo: unknown, ahora = Date.now()): Promise<boolean> {
  const r = await leerMfa(sb, principal);
  if (!r || !r.activo) return false;
  const limpio = normalizarCodigoRespaldo(codigo);
  if (limpio.length === 10) {
    const h = await huellaCodigo(secreto(), limpio);
    if (!r.codigos.includes(h)) return false;
    await guardarMfa(sb, principal, { ...r, codigos: r.codigos.filter((x) => x !== h) });
    return true;
  }
  const v = await verificarTotp(r.secret, codigo, ahora, r.ultimoPaso);
  if (!v.ok) return false;
  await guardarMfa(sb, principal, { ...r, ultimoPaso: v.paso });
  return true;
}

export type DepsMfa = {
  sb: any; json: (b: unknown, s?: number) => Response; audit: (accion: string, detalle: Record<string, unknown>) => Promise<void>;
  principal: string; cuenta: string; emisor: string;
  /** Límite de intentos fallidos (index.ts): ¿ya se pasó? y registrar un fallo. */
  bloqueado: () => Promise<boolean>; fallo: () => Promise<void>;
};

/** Operaciones del propio administrador sobre su segundo factor. */
export async function mfaOp(d: DepsMfa, op: string, body: any): Promise<Response> {
  const { sb, json } = d;
  const r = await leerMfa(sb, d.principal);
  const nuevosCodigos = async () => { const claros = generarCodigosRespaldo(8); return { claros, huellas: await Promise.all(claros.map((c) => huellaCodigo(secreto(), c))) }; };
  // Para cambiar la protección hay que demostrar que se tiene el teléfono (o un código de respaldo).
  const exigirCodigo = async (): Promise<Response | null> => {
    if (await d.bloqueado()) return json({ error: "too_many_attempts" }, 429);
    if (!(await comprobarSegundoFactor(sb, d.principal, body.code))) { await d.fallo(); return json({ error: "codigo_incorrecto" }, 401); }
    return null;
  };

  if (op === "seguridad.mfa_estado") return json({ activo: !!r && r.activo, pendiente: !!r && !r.activo, codigosRestantes: r && r.activo ? r.codigos.length : 0 });

  if (op === "seguridad.mfa_iniciar") {
    if (r && r.activo) return json({ error: "ya_activo" }, 409);
    const s = generarSecreto();
    await guardarMfa(sb, d.principal, { secret: s, activo: false, ultimoPaso: -1, codigos: [] });
    return json({ secret: s, uri: uriOtpauth({ secreto: s, cuenta: d.cuenta, emisor: d.emisor }) });
  }

  if (op === "seguridad.mfa_activar") {
    if (!r || r.activo) return json({ error: "sin_inicio" }, 409);
    if (await d.bloqueado()) return json({ error: "too_many_attempts" }, 429);
    const v = await verificarTotp(r.secret, body.code, Date.now(), -1);
    if (!v.ok) { await d.fallo(); return json({ error: "codigo_incorrecto" }, 401); }
    const { claros, huellas } = await nuevosCodigos();
    await guardarMfa(sb, d.principal, { ...r, activo: true, ultimoPaso: v.paso, codigos: huellas });
    await d.audit("seguridad.mfa_activar", { cuenta: d.cuenta });
    return json({ activo: true, codigos: claros }); // los códigos de respaldo se muestran esta única vez
  }

  if (op === "seguridad.mfa_quitar") {
    if (!r || !r.activo) return json({ error: "no_activo" }, 409);
    const mal = await exigirCodigo(); if (mal) return mal;
    await quitarMfa(sb, d.principal);
    await d.audit("seguridad.mfa_quitar", { cuenta: d.cuenta });
    return json({ activo: false });
  }

  if (op === "seguridad.mfa_nuevos_codigos") {
    if (!r || !r.activo) return json({ error: "no_activo" }, 409);
    const mal = await exigirCodigo(); if (mal) return mal;
    const { claros, huellas } = await nuevosCodigos();
    const actual = await leerMfa(sb, d.principal);
    await guardarMfa(sb, d.principal, { ...(actual ?? r), codigos: huellas });
    await d.audit("seguridad.mfa_codigos_nuevos", { cuenta: d.cuenta });
    return json({ codigos: claros });
  }
  return json({ error: "unknown_op" }, 400);
}
