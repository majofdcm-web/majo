import "server-only";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_ANON_KEY;

if (!url || !key) {
  throw new Error(
    "Faltan SUPABASE_URL y/o SUPABASE_ANON_KEY. Revisa el archivo .env.local (en desarrollo) o las variables de entorno del proyecto (en Vercel).",
  );
}

/** Cliente de Supabase para el servidor. Nunca se importa desde un
 * componente de cliente ("use client"): toda la validación de permisos
 * (PIN, rol) ya ocurre en store.ts antes de tocar la base de datos. */
export const supabase = createClient(url, key, {
  auth: { persistSession: false },
});
