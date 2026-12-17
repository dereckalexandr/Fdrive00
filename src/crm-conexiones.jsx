// WhatsApp propio de la automotora (Configuración): el Administrador pega los datos de su app de Meta. Lo guardado no se vuelve a mostrar.
import React, { useCallback, useEffect, useState } from "react";

const ERRORES = {
  token_invalido: "El token de acceso no tiene el formato esperado.",
  numero_invalido: "El identificador del número son solo dígitos (no es el teléfono).",
  cuenta_invalida: "El identificador de la cuenta de WhatsApp Business son solo dígitos.",
  secreto_invalido: "El secreto de la app son letras y números de la configuración básica en Meta.",
};
const INPUT = "mt-1 w-full border border-stone-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500";
const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";
const VACIO = { token: "", phoneNumberId: "", wabaId: "", appSecret: "" };

export function WhatsappPropio() {
  const [estado, setEstado] = useState(null);
  const [f, setF] = useState(VACIO);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const correr = useCallback(async (op, params, exito) => {
    setOcupado(true); setMsg("");
    try { setEstado(await window.auth.crm(op, params)); if (exito) { setF(VACIO); setMsg(exito); } }
    catch (e) { setMsg(ERRORES[e && e.message] || (e && e.detalle) || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  }, []);
  useEffect(() => { correr("conexiones.get", {}); }, [correr]);
  const campo = (k, etiqueta, secreto, guardado) => (
    <label className="text-sm text-stone-700">{etiqueta}
      <input type={secreto ? "password" : "text"} autoComplete="off" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={guardado || ""} className={INPUT} />
    </label>
  );
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Tu WhatsApp</h3>
        <p className="text-xs text-stone-500">Se conecta con la app de Meta de tu automotora (WhatsApp Cloud API). Las claves se guardan cifradas y no se vuelven a mostrar.</p>
      </div>
      {!estado ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${estado.conectado ? "text-emerald-700" : "text-stone-600"}`}>{estado.conectado ? "✓ Credenciales guardadas" : "Sin conectar"}</p>
          <div className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-3 flex flex-col gap-1">
            <p>En Meta → WhatsApp → Configuración, pon esta URL de devolución y este token de verificación, y suscríbete a «messages».</p>
            <p>URL: <span className="font-mono text-xs break-all select-all">{estado.webhook}</span></p>
            <p>Token de verificación: <span className="font-mono text-xs break-all select-all">{estado.verifyToken}</span></p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {campo("token", "Token de acceso permanente", true, estado.tieneToken ? "guardado (escribe para cambiarlo)" : "")}
            {campo("appSecret", "Secreto de la app", true, estado.tieneSecreto ? "guardado (escribe para cambiarlo)" : "")}
            {campo("phoneNumberId", "Identificador del número", false, estado.phoneNumberId)}
            {campo("wabaId", "Identificador de la cuenta de WhatsApp Business", false, estado.wabaId)}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN} disabled={ocupado || Object.values(f).every((x) => !x.trim())} onClick={() => correr("conexiones.guardar", { datos: f }, "Guardado.")}>Guardar</button>
            {estado.tieneToken && <button type="button" className={BTN} disabled={ocupado} onClick={() => window.confirm("¿Desconectar WhatsApp? Se borran las claves guardadas.") && correr("conexiones.quitar", {}, "Desconectado.")}>Desconectar</button>}
            {msg && <span className="text-xs text-stone-600">{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}
