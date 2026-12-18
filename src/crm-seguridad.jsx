// Segundo factor del administrador (Configuración): activar con una aplicación de autenticación, ver el estado, renovar códigos de respaldo y quitarlo.
import React, { useCallback, useEffect, useState } from "react";
import qrcode from "qrcode-generator";

const ERRORES = {
  codigo_incorrecto: "Ese código no es correcto. Revisa que la hora del teléfono sea automática e inténtalo con el siguiente.",
  too_many_attempts: "Demasiados intentos. Espera unos minutos.",
  ya_activo: "El segundo factor ya está activo.",
};
const INPUT = "mt-1 w-40 border border-stone-300 px-3 py-2 text-lg font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500";
const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";

function Qr({ texto }) {
  // Dibujado como SVG propio (sin cargar imágenes externas: la política de seguridad solo permite lo del propio sitio).
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  const n = q.getModuleCount(); const celdas = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) celdas.push(<rect key={`${x}-${y}`} x={x + 2} y={y + 2} width="1" height="1" />);
  return <svg viewBox={`0 0 ${n + 4} ${n + 4}`} className="w-44 h-44 bg-white border border-stone-200" shapeRendering="crispEdges" role="img" aria-label="Código QR para la aplicación de autenticación"><g fill="#111">{celdas}</g></svg>;
}

export function SeguridadAdmin() {
  const [est, setEst] = useState(null);
  const [inicio, setInicio] = useState(null); // { secret, uri } mientras se activa
  const [codigos, setCodigos] = useState(null); // códigos de respaldo, visibles una sola vez
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => { try { setEst(await window.auth.crm("seguridad.mfa_estado", {})); } catch { setMsg("No se pudo leer el estado."); } }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const correr = async (op, params, despues) => {
    setOcupado(true); setMsg("");
    try { const r = await window.auth.crm(op, params); await despues(r); }
    catch (e) { setMsg(ERRORES[e && e.message] || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  };
  const copiar = (t) => { try { navigator.clipboard.writeText(t); setMsg("Copiado."); } catch { /* sin portapapeles */ } };

  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Segundo factor de acceso</h3>
        <p className="text-xs text-stone-500">Además de tu clave, el ingreso pide un código de 6 dígitos de una aplicación en tu teléfono (Google Authenticator, Microsoft Authenticator, Authy…). Protege tu cuenta aunque alguien conozca tu clave.</p>
      </div>
      {!est ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${est.activo ? "text-emerald-700" : "text-amber-700"}`}>{est.activo ? `✓ Activo · te quedan ${est.codigosRestantes} códigos de respaldo` : "No activado"}</p>

          {codigos && (
            <div className="bg-amber-50 border border-amber-300 p-3 flex flex-col gap-2">
              <p className="text-sm text-stone-800 font-medium">Guarda estos códigos de respaldo en un lugar seguro. Cada uno sirve una sola vez si pierdes el teléfono, y no se vuelven a mostrar.</p>
              <div className="grid grid-cols-2 gap-1 font-mono text-sm select-all">{codigos.map((c) => <span key={c}>{c}</span>)}</div>
              <div className="flex gap-2"><button type="button" className={BTN} onClick={() => copiar(codigos.join("\n"))}>Copiar</button><button type="button" className={BTN} onClick={() => setCodigos(null)}>Ya los guardé</button></div>
            </div>
          )}

          {!est.activo && !inicio && (
            <div><button type="button" className={BTN} disabled={ocupado} onClick={() => correr("seguridad.mfa_iniciar", {}, (r) => { setInicio(r); setCode(""); })}>Activar</button></div>
          )}

          {!est.activo && inicio && (
            <div className="flex flex-col gap-3">
              <ol className="text-sm text-stone-700 list-decimal pl-5 flex flex-col gap-1">
                <li>Abre tu aplicación de autenticación y agrega una cuenta escaneando este código QR.</li>
                <li>Escribe aquí el código de 6 dígitos que muestra.</li>
              </ol>
              <div className="flex flex-wrap gap-4 items-start">
                <Qr texto={inicio.uri} />
                <div className="text-xs text-stone-600 max-w-xs">
                  <p>¿No puedes escanear? Escribe esta clave en la aplicación:</p>
                  <p className="font-mono text-sm break-all select-all mt-1">{inicio.secret}</p>
                </div>
              </div>
              <label className="text-sm text-stone-700">Código de 6 dígitos
                <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={INPUT} placeholder="000000" />
              </label>
              <div className="flex gap-2">
                <button type="button" className={BTN} disabled={ocupado || code.replace(/\s/g, "").length !== 6} onClick={() => correr("seguridad.mfa_activar", { code }, async (r) => { setCodigos(r.codigos); setInicio(null); setCode(""); await cargar(); })}>Confirmar y activar</button>
                <button type="button" className={BTN} onClick={() => { setInicio(null); setCode(""); }}>Cancelar</button>
              </div>
            </div>
          )}

          {est.activo && (
            <div className="flex flex-col gap-2">
              <label className="text-sm text-stone-700">Para renovar los códigos de respaldo o desactivarlo, escribe un código actual (o uno de respaldo)
                <input type="text" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={INPUT} placeholder="000000" />
              </label>
              <div className="flex gap-2 flex-wrap">
                <button type="button" className={BTN} disabled={ocupado || !code.trim()} onClick={() => correr("seguridad.mfa_nuevos_codigos", { code }, async (r) => { setCodigos(r.codigos); setCode(""); await cargar(); })}>Renovar códigos de respaldo</button>
                <button type="button" className={BTN} disabled={ocupado || !code.trim()} onClick={() => window.confirm("¿Desactivar el segundo factor? Tu cuenta quedará protegida solo por la clave.") && correr("seguridad.mfa_quitar", { code }, async () => { setCode(""); await cargar(); setMsg("Desactivado."); })}>Desactivar</button>
              </div>
            </div>
          )}
          {msg && <p className="text-xs text-stone-600">{msg}</p>}
        </>
      )}
    </div>
  );
}
