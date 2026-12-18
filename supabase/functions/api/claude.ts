// Llamadas a Claude (API de Anthropic) con el SDK oficial. Lo usa el asistente de WhatsApp (wa-ia.ts).
// La clave se carga como secreto en Supabase (ANTHROPIC_API_KEY); sin ella la IA queda apagada y el asistente de menú sigue igual.
// Opcional: ANTHROPIC_MODEL_WA para cambiar el modelo (por defecto claude-haiku-5-5).
// El SDK se carga recién en la primera llamada (import dinámico): casi ningún arranque del servidor lo necesita y así el arranque en frío es más corto.

import { envEmpresa } from "./conexiones-core.js";
// La clave es de la automotora de la petición: la primera usa el secreto del servidor y las demás, la que guardaron.
const env = (k: string) => envEmpresa(k);
export const claudeConfigurado = () => !!env("ANTHROPIC_API_KEY");
export const modeloClaude = () => env("ANTHROPIC_MODEL_WA") || "claude-haiku-5-5";

const clientes = new Map<string, any>(); // por clave: nunca se reutiliza el cliente de otra empresa
/** Una llamada a la API de mensajes. Lanza si falta la clave o la API responde con error (el que llama decide qué hacer). */
export async function llamarClaude(params: any): Promise<any> {
  if (!claudeConfigurado()) throw new Error("Falta ANTHROPIC_API_KEY");
  // Un reintento y 25 s de espera: Meta reenvía el aviso si el servidor tarda demasiado.
  const clave = env("ANTHROPIC_API_KEY");
  let cliente = clientes.get(clave);
  if (!cliente) {
    const { default: Anthropic } = await import("npm:@anthropic-ai/sdk@1.14.0");
    cliente = new Anthropic({ apiKey: clave, maxRetries: 1, timeout: 25_000 });
    clientes.set(clave, cliente);
  }
  return await cliente.messages.create(params);
}
