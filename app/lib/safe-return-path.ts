/**
 * Where to go after signing in. Only paths on this site are allowed: the value
 * comes from the URL, so anything else could send customers to a copycat site.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/")) return "/";
  const base = "https://motogt.invalid";
  try {
    const url = new URL(value, base);
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}
