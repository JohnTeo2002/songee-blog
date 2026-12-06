import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "admin_session";
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 24 * 7;

const encoder = new TextEncoder();
const ADMIN_ROLE = "owner";

function base64UrlEncode(value: Uint8Array | string): string {
  return Buffer.from(value).toString("base64url");
}

function sessionSecret(): string | null {
  const secret = process.env.ADMIN_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function adminPassword(): string | null {
  const password = process.env.ADMIN_PASSWORD;
  return password && password.length >= 32 ? password : null;
}

function passwordVersion(password: string, secret: string): string {
  return createHmac("sha256", secret).update(password).digest("base64url");
}

export function verifyAdminPassword(password: string): boolean {
  const expected = adminPassword();
  if (!expected) return false;

  const actualHash = createHash("sha256").update(password).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

export function isAdminAuthConfigured(): boolean {
  return Boolean(adminPassword() && sessionSecret());
}

export function isPublishingConfigured(): boolean {
  const hasBlobCredentials = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  const deployHook = process.env.VERCEL_DEPLOY_HOOK_URL;

  if (!hasBlobCredentials || !deployHook) return false;

  try {
    const url = new URL(deployHook);
    return (
      url.protocol === "https:" &&
      url.hostname === "api.vercel.com" &&
      url.pathname.startsWith("/v1/integrations/deploy/")
    );
  } catch {
    return false;
  }
}

export function readCookie(request: Request, name: string): string | undefined {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function serializeCookie(
  name: string,
  value: string,
  request: Request,
  maxAge: number,
  sameSite: "lax" | "strict" = "lax"
): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=${sameSite}${secure}`;
}

export function clearCookie(name: string, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export async function createAdminSession(): Promise<string> {
  const secret = sessionSecret();
  const password = adminPassword();
  if (!secret || !password) {
    throw new Error("Admin session signing is not configured.");
  }

  const payload = base64UrlEncode(
    JSON.stringify({
      role: ADMIN_ROLE,
      passwordVersion: passwordVersion(password, secret),
      expiresAt: Math.floor(Date.now() / 1000) + ADMIN_SESSION_MAX_AGE,
    })
  );
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return `${payload}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function isValidAdminSession(
  token: string | undefined
): Promise<boolean> {
  const secret = sessionSecret();
  const password = adminPassword();
  if (!token || !secret || !password) return false;

  const [payload, signature, extra] = token.split(".");
  if (
    !payload ||
    !signature ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    !/^[A-Za-z0-9_-]+$/.test(signature)
  ) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const validSignature = await crypto.subtle.verify(
    "HMAC",
    key,
    Buffer.from(signature, "base64url"),
    encoder.encode(payload)
  );
  if (!validSignature) return false;

  try {
    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as {
      role?: unknown;
      passwordVersion?: unknown;
      expiresAt?: unknown;
    };
    return (
      session.role === ADMIN_ROLE &&
      session.passwordVersion === passwordVersion(password, secret) &&
      typeof session.expiresAt === "number" &&
      session.expiresAt > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}

export function sameOrigin(request: Request): boolean {
  return request.headers.get("origin") === new URL(request.url).origin;
}
