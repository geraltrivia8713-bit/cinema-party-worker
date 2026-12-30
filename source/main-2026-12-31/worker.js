const FIREBASE_ORIGIN =
  "https://cinema-party-248be-default-rtdb.europe-west1.firebasedatabase.app";

const ALLOWED_METHODS = new Set([
  "GET", "PUT", "PATCH", "POST", "DELETE"
]);

const ALLOWED_QUERY = new Set([
  "orderBy", "limitToFirst", "limitToLast",
  "startAt", "endAt", "equalTo", "shallow",
  "print", "format", "timeout", "writeSizeLimit"
]);

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods":
      "GET, PUT, PATCH, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Accept, X-Firebase-ETag",
    "Access-Control-Max-Age": "86400"
  };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(),
      ...extra
    }
  });
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomLicenseCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return "CP" + [...bytes].map(b => alphabet[b % alphabet.length]).join("");
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function safePath(pathname) {
  const raw = pathname.slice("/db/".length);

  if (
    !raw ||
    raw.includes("..") ||
    raw.includes("\\") ||
    raw.startsWith("/") ||
    raw.includes("//")
  ) return null;

  const decoded = raw.split("/").map(part => {
    try {
      return decodeURIComponent(part);
    } catch {
      return "";
    }
  });

  if (decoded.some(part => !part || part === "." || part === "..")) {
    return null;
  }

  if (decoded[0] !== "rooms") return null;

  return decoded.map(part => encodeURIComponent(part)).join("/");
}

async function callLicenseObject(env, path, body) {
  if (!env.LICENSE_CODES) {
    throw new Error("LICENSE_CODES binding is not configured");
  }

  const id = env.LICENSE_CODES.idFromName("license-registry");
  const stub = env.LICENSE_CODES.get(id);

  return stub.fetch("https://license-object" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders()
      });
    }

    // Health check
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "cinema-party-firebase-bridge",
        version: "2.4.8-license",
        licenseSystem: true
      });
    }

    // Firebase connectivity test
    if (url.pathname === "/probe" && request.method === "GET") {
      try {
        const upstream = await fetch(
          `${FIREBASE_ORIGIN}/.json?shallow=true`,
          {
            method: "GET",
            headers: { Accept: "application/json" }
          }
        );

        const body = await upstream.text();

        return json({
          worker: "ok",
          firebaseReachable: true,
          firebaseHttpStatus: upstream.status,
          firebaseResponse: body.slice(0, 1200),
          note: upstream.status === 401 || upstream.status === 403
            ? "Cloudflare reached Firebase; database rules require authentication."
            : "Cloudflare reached Firebase."
        });
      } catch (error) {
        return json({
          worker: "ok",
          firebaseReachable: false,
          error: String(error).slice(0, 500)
        }, 502);
      }
    }

    // Admin: create a single-use license
    if (
      url.pathname === "/admin/license/create" &&
      request.method === "POST"
    ) {
      const secret = env.LICENSE_ADMIN_SECRET;
      const auth = request.headers.get("Authorization") || "";

      if (!secret || auth !== `Bearer ${secret}`) {
        return json({ error: "Unauthorized" }, 401);
      }

      try {
        const code = randomLicenseCode();
        const licenseHash = await sha256(code);

        const result = await callLicenseObject(
          env,
          "/create",
          { licenseHash }
        );

        const data = await result.json();

        if (!result.ok) {
          return json(data, result.status);
        }

        return json({
          ok: true,
          code,
          licenseId: licenseHash,
          status: "available",
          message: "License created. Save this code securely."
        });
      } catch (error) {
        return json({
          error: "License creation failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }

    // User: redeem a license on the first device
    if (
      url.pathname === "/license/redeem" &&
      request.method === "POST"
    ) {
      const body = await readJson(request);

      if (
        !body ||
        typeof body.code !== "string" ||
        typeof body.deviceId !== "string" ||
        !body.code.trim() ||
        !body.deviceId.trim()
      ) {
        return json({
          error: "code and deviceId are required"
        }, 400);
      }

      try {
        const code = body.code.trim().toUpperCase();
        const deviceId = body.deviceId.trim();

        const licenseHash = await sha256(code);
        const deviceHash = await sha256(deviceId);

        const result = await callLicenseObject(
          env,
          "/redeem",
          { licenseHash, deviceHash }
        );

        const data = await result.json();
        return json(data, result.status);
      } catch (error) {
        return json({
          error: "License activation failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }

    // App startup: verify existing activation
    if (
      url.pathname === "/license/check" &&
      request.method === "POST"
    ) {
      const body = await readJson(request);

      if (
        !body ||
        typeof body.licenseId !== "string" ||
        typeof body.deviceId !== "string" ||
        !body.licenseId.trim() ||
        !body.deviceId.trim()
      ) {
        return json({
          error: "licenseId and deviceId are required"
        }, 400);
      }

      try {
        const deviceHash = await sha256(body.deviceId.trim());

        const result = await callLicenseObject(
          env,
          "/check",
          {
            licenseHash: body.licenseId.trim(),
            deviceHash
          }
        );

        const data = await result.json();
        return json(data, result.status);
      } catch (error) {
        return json({
          error: "License verification failed",
          detail: String(error).slice(0, 300)
        }, 500);
      }
    }

    // Existing Firebase bridge
    if (!url.pathname.startsWith("/db/")) {
      return json({ error: "Not found" }, 404);
    }

    if (!ALLOWED_METHODS.has(request.method)) {
      return json({ error: "Method not allowed" }, 405);
    }

    const firebasePath = safePath(url.pathname);

    if (!firebasePath) {
      return json({ error: "Path not allowed" }, 400);
    }

    const bearer = request.headers.get("Authorization") || "";
    const match = bearer.match(/^Bearer\s+(.+)$/i);

    if (!match) {
      return json({
        error:
          "Firebase ID token required in Authorization: Bearer header"
      }, 401);
    }

    const target = new URL(
      `${FIREBASE_ORIGIN}/${firebasePath}.json`
    );

    for (const [key, value] of url.searchParams.entries()) {
      if (key === "auth") continue;
      if (ALLOWED_QUERY.has(key)) {
        target.searchParams.append(key, value);
      }
    }

    target.searchParams.set("auth", match[1]);

    const headers = new Headers();

    const accept = request.headers.get("Accept");
    if (accept) headers.set("Accept", accept);

    const contentType = request.headers.get("Content-Type");
    if (contentType) headers.set("Content-Type", contentType);

    const etag = request.headers.get("X-Firebase-ETag");
    if (etag) headers.set("X-Firebase-ETag", etag);

    const init = {
      method: request.method,
      headers,
      redirect: "follow"
    };

    if (!["GET", "DELETE"].includes(request.method)) {
      init.body = request.body;
    }

    try {
      const upstream = await fetch(target.toString(), init);
      const responseHeaders = new Headers(upstream.headers);

      for (const [key, value] of Object.entries(corsHeaders())) {
        responseHeaders.set(key, value);
      }

      responseHeaders.delete("set-cookie");
      responseHeaders.set("Cache-Control", "no-store");

      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders
      });
    } catch (error) {
      return json({
        error: "Firebase upstream request failed",
        detail: String(error).slice(0, 500)
      }, 502);
    }
  }
};


// Durable Object: atomic single-device license registry
export class LicenseCodeObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    const url = new URL(request.url);
    const body = await readJson(request);

    if (!body) {
      return json({ error: "Invalid JSON" }, 400);
    }

    if (url.pathname === "/create") {
      const { licenseHash } = body;

      if (typeof licenseHash !== "string" || !licenseHash) {
        return json({ error: "Invalid license hash" }, 400);
      }

      const key = "license:" + licenseHash;

      const result = await this.ctx.storage.transaction(async () => {
        const existing = await this.ctx.storage.get(key);

        if (existing) {
          return { conflict: true };
        }

        await this.ctx.storage.put(key, {
          status: "available",
          deviceHash: null,
          createdAt: Date.now(),
          redeemedAt: null
        });

        return { conflict: false };
      });

      if (result.conflict) {
        return json({ error: "License already exists" }, 409);
      }

      return json({ ok: true, status: "available" });
    }

    if (url.pathname === "/redeem") {
      const { licenseHash, deviceHash } = body;

      if (
        typeof licenseHash !== "string" ||
        typeof deviceHash !== "string" ||
        !licenseHash ||
        !deviceHash
      ) {
        return json({ error: "Invalid license data" }, 400);
      }

      const key = "license:" + licenseHash;

      const result = await this.ctx.storage.transaction(async () => {
        const record = await this.ctx.storage.get(key);

        if (!record) {
          return { status: "not_found" };
        }

        if (record.status === "available") {
          await this.ctx.storage.put(key, {
            status: "used",
            deviceHash,
            createdAt: record.createdAt,
            redeemedAt: Date.now()
          });

          return { status: "activated" };
        }

        if (
          record.status === "used" &&
          record.deviceHash === deviceHash
        ) {
          return { status: "already_activated" };
        }

        return { status: "used_elsewhere" };
      });

      if (result.status === "not_found") {
        return json({
          ok: false,
          error: "Invalid license code"
        }, 404);
      }

      if (result.status === "used_elsewhere") {
        return json({
          ok: false,
          error: "License already used on another device"
        }, 409);
      }

      return json({
        ok: true,
        status: result.status,
        licenseId: licenseHash
      });
    }

    if (url.pathname === "/check") {
      const { licenseHash, deviceHash } = body;

      if (
        typeof licenseHash !== "string" ||
        typeof deviceHash !== "string" ||
        !licenseHash ||
        !deviceHash
      ) {
        return json({ error: "Invalid verification data" }, 400);
      }

      const record = await this.ctx.storage.get(
        "license:" + licenseHash
      );

      if (
        !record ||
        record.status !== "used" ||
        record.deviceHash !== deviceHash
      ) {
        return json({
          ok: false,
          valid: false,
          error: "License is invalid or belongs to another device"
        }, 403);
      }

      return json({
        ok: true,
        valid: true,
        status: "active"
      });
    }

    return json({ error: "Not found" }, 404);
  }
}
