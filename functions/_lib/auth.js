export const ADMIN_EMAILS = new Set(["alissasobo@gmail.com", "maxbrunsfeld@gmail.com"]);

export function isAdminEmail(email) {
  return typeof email === "string" && ADMIN_EMAILS.has(email.toLowerCase());
}

export async function getSession(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const token = cookie.match(/ah_session=([^;]+)/)?.[1];
  if (!token || !env.DB) return null;
  return env.DB.prepare("SELECT token, email, checkout_test FROM sessions WHERE token = ? AND expires_at > ?")
    .bind(token, Date.now()).first();
}

export function cookie(name, value, maxAge, secure = false) {
  return `${name}=${value}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax; Max-Age=${maxAge}`;
}

export function redirect(url, headers = {}) {
  return new Response(null, { status: 302, headers: { Location: url, ...headers } });
}
