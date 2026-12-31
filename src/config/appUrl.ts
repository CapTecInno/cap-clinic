const configuredAppUrl = import.meta.env.VITE_APP_URL?.trim();

export function appUrl(path: string): URL {
  return new URL(path, configuredAppUrl || window.location.origin);
}

export function appUrlIsLocal(): boolean {
  const hostname = appUrl("/").hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return hostname === "localhost" || hostname.endsWith(".localhost")
    || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

export function assertAppUrlIsShareable(): void {
  if (appUrlIsLocal()) {
    throw new Error("This link uses a local development address. Ask your clinic administrator for a link from the deployed HTTPS app.");
  }
}
