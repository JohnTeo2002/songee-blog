import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE,
  createAdminSession,
  isAdminAuthConfigured,
  isPublishingConfigured,
  sameOrigin,
  serializeCookie,
  verifyAdminPassword,
} from "../../src/lib/admin-auth.js";

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return json({ error: "Expected a JSON request." }, 415);
  }
  if (!isAdminAuthConfigured() || !isPublishingConfigured()) {
    return json({ error: "Publishing is not configured on the server." }, 503);
  }

  let input: unknown;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 4_096) {
      return json({ error: "Login request is too large." }, 413);
    }
    input = JSON.parse(body);
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  if (!isRecord(input) || typeof input.password !== "string") {
    return json({ error: "Enter the site owner password." }, 400);
  }
  if (!verifyAdminPassword(input.password)) {
    return json({ error: "The password is incorrect." }, 401);
  }

  const session = await createAdminSession();
  return json(
    { ok: true },
    200,
    {
      "Set-Cookie": serializeCookie(
        ADMIN_SESSION_COOKIE,
        session,
        request,
        ADMIN_SESSION_MAX_AGE
      ),
    }
  );
}
