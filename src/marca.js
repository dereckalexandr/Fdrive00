// Marca de la automotora conectada: nombre y logo para pantallas y PDF.
// Sin sesión (sitio público) rige la de la primera empresa; con sesión, la que entregue el servidor (nunca la de otra).
import { useSyncExternalStore } from "react";

const PUBLICA = Object.freeze({ nombre: "Drive Futuro", logo: "", codigo: "" });
let marca = PUBLICA;
const oyentes = new Set();

export const getMarca = () => marca;

/** `null` = sin sesión. Un objeto vacío = sesión abierta cuya marca aún no llega. */
export function setMarca(m) {
  marca = m === null ? PUBLICA : { nombre: String((m && m.nombre) || ""), logo: String((m && m.logo) || ""), codigo: String((m && m.codigo) || "") };
  oyentes.forEach((f) => f());
}

const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };
export const useMarca = () => useSyncExternalStore(suscribir, getMarca, getMarca);
