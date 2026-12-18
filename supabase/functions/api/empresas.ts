// Panel de superadministrador (Fase 5): alta de automotoras, plan y estado, y clave de su administrador.
// Solo lo usa la cuenta maestra desde Drive Futuro (index.ts lo comprueba antes de llamar aquí).
// «empresas» es una tabla global; lo de cada automotora se lee y escribe DENTRO de su alcance (h.enEmpresa), nunca con un cliente sin acotar.
import { validarAltaEmpresa, validarCambioEmpresa, generarCodigoIngreso } from "./empresas-core.js";
import { claveProvisoria } from "./crm-core.js";

export type HerramientasEmpresas = {
  sb: any;
  json: (b: unknown, s?: number) => Response;
  enEmpresa: <T>(empresaId: string, fn: () => Promise<T>) => Promise<T>;
  audit: (accion: string, entidadId: string, detalle: Record<string, unknown>) => Promise<void>;
  /** Guarda el administrador de la empresa del alcance actual y devuelve su código de recuperación. */
  guardarAdmin: (email: string, clave: string) => Promise<string>;
  /** Quita el segundo factor del administrador de la empresa del alcance actual. */
  quitarMfa: () => Promise<void>;
  olvidar: () => void;
  base: string;
};

const nuevaClave = () => claveProvisoria(crypto.getRandomValues(new Uint8Array(10)));

export async function empresasOp(h: HerramientasEmpresas, op: string, body: any): Promise<Response> {
  const { sb, json } = h;
  // Código de ingreso aleatorio y único: si choca con otro (rarísimo) se sortea de nuevo.
  const codigoLibre = async (): Promise<string> => {
    for (let i = 0; i < 20; i++) {
      const c = generarCodigoIngreso();
      const r = await sb.from("empresas").select("id").eq("codigo_ingreso", c).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return c;
    }
    throw new Error("sin código de ingreso libre");
  };
  const insertarConCodigoIngreso = async (fila: Record<string, unknown>) => sb.from("empresas").insert({ ...fila, codigo_ingreso: await codigoLibre() }).select().single();

  if (op === "empresas.list") {
    const { data, error } = await sb.from("empresas").select("id, codigo, codigo_ingreso, nombre, plan, estado, creado_en").order("creado_en");
    if (error) throw error;
    const contar = async (tabla: string) => {
      const r = await sb.from(tabla).select("id", { count: "exact", head: true }).eq("activo", true);
      return r.error ? null : (r.count ?? 0);
    };
    const empresas = await Promise.all((data ?? []).map((e: any) => h.enEmpresa(e.id, async () => {
      const [locales, usuarios, vehiculos] = await Promise.all([contar("locales"), contar("usuarios"), contar("vehiculos")]);
      return { ...e, base: e.id === h.base, uso: { locales, usuarios, vehiculos } };
    })));
    return json({ empresas });
  }

  if (op === "empresas.create") {
    const v = validarAltaEmpresa(body.datos);
    if (!v.ok) return json({ error: v.error }, 400);
    const d = v.value!;
    const ya = await sb.from("empresas").select("id").eq("codigo", d.codigo).maybeSingle();
    if (ya.error) throw ya.error;
    if (ya.data) return json({ error: "codigo_en_uso" }, 409);
    const alta = await insertarConCodigoIngreso({ codigo: d.codigo, nombre: d.nombre, plan: d.plan, estado: d.estado });
    if (alta.error) return alta.error.code === "23505" ? json({ error: "codigo_en_uso" }, 409) : json({ error: "server_error" }, 500);
    const id = alta.data.id as string;
    const clave = nuevaClave();
    let recuperacion = "";
    try {
      recuperacion = await h.enEmpresa(id, () => h.guardarAdmin(d.adminEmail, clave));
      const loc = await h.enEmpresa(id, () => sb.from("locales").insert({ nombre: d.local, direccion: null }).select().single());
      if ((loc as any).error) throw (loc as any).error;
      const nom = await h.enEmpresa(id, () => sb.from("config_negocio").upsert({ clave: "sitio_nombre", valor: d.nombre, actualizado_en: new Date().toISOString() }, { onConflict: "clave" }));
      if ((nom as any).error) throw (nom as any).error;
    } catch (e) {
      // Sin administrador o sin local la empresa no sirve: se deshace el alta.
      await h.enEmpresa(id, () => sb.from("kv_store").delete().eq("key", "admin_auth"));
      await sb.from("empresas").delete().eq("id", id);
      // Con las claves únicas globales aún puestas, la segunda empresa choca con la primera: falta el paso B del SQL.
      if ((e as any)?.code === "23505") return json({ error: "falta_paso_b" }, 409);
      throw e;
    }
    await h.audit("empresa.crear", id, { codigo: d.codigo, nombre: d.nombre, plan: d.plan });
    // La clave y el código de recuperación se muestran una sola vez.
    return json({ empresa: alta.data, codigo_ingreso: alta.data.codigo_ingreso, admin: { email: d.adminEmail, clave, recuperacion } });
  }

  const id = String(body.id ?? "");
  const actual = await sb.from("empresas").select("*").eq("id", id).maybeSingle();
  if (actual.error) throw actual.error;
  if (!actual.data) return json({ error: "no_existe" }, 404);

  if (op === "empresas.update") {
    const v = validarCambioEmpresa(body.cambios);
    if (!v.ok) return json({ error: v.error }, 400);
    // A la primera empresa (la de la plataforma) no se le quita el plan ni se suspende: dejaría sin acceso a quien administra.
    if (id === h.base && (v.value!.plan !== undefined || v.value!.estado !== undefined)) return json({ error: "empresa_base" }, 409);
    const r = await sb.from("empresas").update(v.value).eq("id", id).select().single();
    if (r.error) throw r.error;
    h.olvidar();
    await h.audit("empresa.editar", id, { codigo: actual.data.codigo, ...v.value });
    return json({ empresa: r.data });
  }

  // Cambia el código de ingreso (se filtró o se quiere renovar). Las sesiones abiertas siguen; las personas usan el nuevo desde ahora.
  if (op === "empresas.nuevo_codigo") {
    const id = String(body.id ?? "");
    const actual = await sb.from("empresas").select("id, codigo").eq("id", id).maybeSingle();
    if (actual.error) throw actual.error;
    if (!actual.data) return json({ error: "no_existe" }, 404);
    const codigo_ingreso = await codigoLibre();
    const r = await sb.from("empresas").update({ codigo_ingreso }).eq("id", id);
    if (r.error) throw r.error;
    await h.audit("empresa.nuevo_codigo", id, { codigo: actual.data.codigo });
    return json({ codigo_ingreso });
  }

  // Si el administrador de una automotora pierde su teléfono y sus códigos de respaldo, la cuenta maestra le quita el segundo factor.
  if (op === "empresas.reset_2fa") {
    const id = String(body.id ?? "");
    const actual = await h.sb.from("empresas").select("id, codigo").eq("id", id).maybeSingle();
    if (actual.error) throw actual.error;
    if (!actual.data) return json({ error: "no_existe" }, 404);
    await h.enEmpresa(id, () => h.quitarMfa());
    h.olvidar();
    await h.audit("empresa.reset_2fa", id, { codigo: actual.data.codigo });
    return json({ ok: true });
  }

  if (op === "empresas.nueva_clave") {
    if (id === h.base) return json({ error: "empresa_base" }, 409);
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "correo_invalido" }, 400);
    const clave = nuevaClave();
    const recuperacion = await h.enEmpresa(id, () => h.guardarAdmin(email, clave));
    h.olvidar(); // cierra al instante las sesiones abiertas con la clave anterior
    await h.audit("empresa.nueva_clave", id, { codigo: actual.data.codigo });
    return json({ admin: { email, clave, recuperacion } });
  }

  return json({ error: "unknown_op" }, 400);
}
