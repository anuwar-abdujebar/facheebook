import { Capacitor } from "@capacitor/core";
import { supabase } from "../lib/supabase";

const API_BASE_URL = (() => {
  const configuredUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!configuredUrl) return "";

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(configuredUrl);
  } catch {
    throw new Error("VITE_API_BASE_URL must be an absolute HTTP(S) origin.");
  }

  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.pathname !== "/" ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error("VITE_API_BASE_URL must be an HTTP(S) origin without credentials, path, query, or fragment.");
  }

  if (import.meta.env.PROD && Capacitor.isNativePlatform() && parsedUrl.protocol !== "https:") {
    throw new Error("VITE_API_BASE_URL must use HTTPS in production Android builds.");
  }

  return parsedUrl.origin;
})();

export function getApiUrl(path: `/api/${string}`): string {
  if (Capacitor.isNativePlatform() && !API_BASE_URL) {
    throw new Error("Set VITE_API_BASE_URL to the hosted FacheeBook server before building the Android app.");
  }

  return `${API_BASE_URL}${path}`;
}

export async function getApiAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) throw new Error("Sign in with your cloud account to use AI features.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error("Could not verify your sign-in. Please sign in again.");
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error("Sign in with your cloud account to use AI features.");
  return { Authorization: `Bearer ${accessToken}` };
}

/** Formats AI request errors consistently while preserving sign-in/auth guidance. */
export function formatAiError(error: unknown, fallbackMessage: string): string {
  const message = error instanceof Error ? error.message.trim() : "";
  if (/sign in/i.test(message)) return message;
  return fallbackMessage;
}
