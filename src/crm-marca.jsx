// Marca de la automotora (Configuración): nombre y logo que salen en las pantallas y en los PDF.
import React, { useEffect, useState } from "react";
import { useMarca } from "./marca.js";
import { MAX_LOGO } from "../supabase/functions/api/marca-core.js";

/** Reduce la imagen a un JPEG pequeño con fondo blanco (el PDF solo admite JPEG). */
async function prepararLogo(archivo) {
  const img = await createImageBitmap(archivo);
  const k = Math.min(1, 480 / img.width, 160 / img.height);
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(img.width * k));
  lienzo.height = Math.max(1, Math.round(img.height * k));
  const g = lienzo.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, lienzo.width, lienzo.height);
  g.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL("image/jpeg", 0.9);
}

export function MarcaConfig({ nombre, onGuardado, onError }) {
  const marca = useMarca();
  const [v, setV] = useState(nombre || "");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => setV(nombre || ""), [nombre]);

  const guardar = async (op, params) => {
    setOcupado(true);
    try {
      await window.auth.crm(op, params);
      window.auth.refrescarMarca?.();
      await onGuardado();
    } catch (e) {
      onError(e && e.message === "invalid_input" ? "Revisa el dato: el nombre necesita al menos 2 caracteres y el logo debe ser una imagen." : "No se pudo guardar. Inténtalo de nuevo.");
    }
    setOcupado(false);
  };
  const elegir = async (ev) => {
    const archivo = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!archivo) return;
    let logo;
    try { logo = await prepararLogo(archivo); } catch { onError("No se pudo leer la imagen. Prueba con un PNG o JPG."); return; }
    if (logo.length > MAX_LOGO) { onError("El logo es demasiado pesado. Usa una imagen más simple."); return; }
    await guardar("marca.logo_guardar", { logo });
  };
  const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";

  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Marca</h3>
        <p className="text-xs text-stone-500">Nombre y logo que aparecen en las pantallas, cotizaciones, notas y contratos. Los datos legales (razón social y RUT) se completan en Comercial → Ventas → «Datos de la empresa».</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-stone-700 flex-1 min-w-[220px]">Nombre del negocio
          <input value={v} onChange={(e) => setV(e.target.value)} maxLength={120} className="mt-1 w-full border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" />
        </label>
        <button type="button" className={`${BTN} self-end`} disabled={ocupado || v === (nombre || "")} onClick={() => guardar("config.set", { clave: "sitio_nombre", valor: v })}>Guardar</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {marca.logo ? <img src={marca.logo} alt="Logo actual" className="h-12 max-w-[180px] object-contain border border-stone-200 p-1" /> : <span className="text-sm text-stone-500">Sin logo</span>}
        <label className={`${BTN} cursor-pointer`}>{marca.logo ? "Cambiar logo" : "Subir logo"}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={ocupado} onChange={elegir} />
        </label>
        {marca.logo && <button type="button" className={BTN} disabled={ocupado} onClick={() => guardar("marca.logo_guardar", { logo: "" })}>Quitar logo</button>}
      </div>
    </div>
  );
}
