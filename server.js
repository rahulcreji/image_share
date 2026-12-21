import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;

const TTL_MS = 60 * 60 * 1000; // 1 hour per image
const MAX_IMAGES_PER_UPLOAD = 10;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB per image
const MAX_BODY_BYTES = 48 * 1024 * 1024;
const MAX_GLOBAL_BYTES = 250 * 1024 * 1024; // 250 MB memory cap
const CLEANUP_INTERVAL_MS = 60 * 1000;

const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const STATIC_MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

// Shared in-memory gallery (newest at the end or sorted newest-first on read)
let sharedImages = [];
let globalBytes = 0;

function cleanupExpired() {
  const now = Date.now();
  const kept = [];
  let bytes = 0;
  for (const img of sharedImages) {
    if (img.expiresAt > now) {
      kept.push(img);
      bytes += img.size;
    }
  }
  sharedImages = kept;
  globalBytes = bytes;
}

setInterval(cleanupExpired, CLEANUP_INTERVAL_MS).unref();

function evictIfNeeded(incomingBytes) {
  cleanupExpired();
  while (globalBytes + incomingBytes > MAX_GLOBAL_BYTES && sharedImages.length > 0) {
    const oldest = sharedImages.shift();
    globalBytes -= oldest.size;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Upload is too large (max ~35 MB per batch)."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON payload."));
      }
    });
    req.on("error", reject);
  });
}

function sanitizeFileName(name, fallback) {
  const cleaned = String(name || fallback)
    .replace(/[\r\n"]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  return cleaned || fallback;
}

function generateId(bytes = 6) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function serializeImage(img) {
  return {
    id: img.id,
    name: img.name,
    mime: img.mime,
    size: img.size,
    createdAt: img.createdAt,
    expiresAt: img.expiresAt,
    url: `/api/image/${img.id}`,
    downloadUrl: `/api/image/${img.id}?download=1`,
  };
}

async function handleUpload(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
    return;
  }

  const rawImages = Array.isArray(body?.images) ? body.images : [];
  if (rawImages.length < 1) {
    sendJson(res, 400, { error: "Please select at least 1 image." });
    return;
  }
  if (rawImages.length > MAX_IMAGES_PER_UPLOAD) {
    sendJson(res, 400, { error: `You can upload at most ${MAX_IMAGES_PER_UPLOAD} images at once.` });
    return;
  }

  const processed = [];
  let totalBytes = 0;
  const now = Date.now();

  for (let i = 0; i < rawImages.length; i++) {
    const item = rawImages[i];
    const mime = String(item?.mime || "").toLowerCase();
    if (!ALLOWED_MIMES.has(mime)) {
      sendJson(res, 400, { error: `Unsupported file type (${mime || "unknown"}). Use JPG, PNG, WebP, or GIF.` });
      return;
    }

    const base64 = String(item?.dataBase64 || "");
    if (!base64) {
      sendJson(res, 400, { error: `Image #${i + 1} is empty.` });
      return;
    }

    const buffer = Buffer.from(base64, "base64");
    if (buffer.length === 0) {
      sendJson(res, 400, { error: `Image #${i + 1} could not be decoded.` });
      return;
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      sendJson(res, 400, { error: `Image #${i + 1} exceeds the 10 MB per-image limit.` });
      return;
    }

    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
    processed.push({
      id: generateId(6),
      name: sanitizeFileName(item?.name, `image-${i + 1}.${ext}`),
      mime,
      size: buffer.length,
      createdAt: now,
      expiresAt: now + TTL_MS,
      buffer,
    });
    totalBytes += buffer.length;
  }

  evictIfNeeded(totalBytes);
  for (const img of processed) {
    sharedImages.push(img);
    globalBytes += img.size;
  }

  sendJson(res, 201, {
    uploaded: processed.length,
    images: [...sharedImages].reverse().map(serializeImage),
  });
}

function serveStaticFile(res, reqPath) {
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": STATIC_MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/health") {
    cleanupExpired();
    sendJson(res, 200, {
      ok: true,
      activeImages: sharedImages.length,
      usedMB: Number((globalBytes / (1024 * 1024)).toFixed(2)),
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/upload") {
    handleUpload(req, res).catch((err) => {
      sendJson(res, 500, { error: err.message || "Upload failed." });
    });
    return;
  }

  if (pathname === "/api/images") {
    if (req.method === "GET") {
      cleanupExpired();
      sendJson(res, 200, {
        images: [...sharedImages].reverse().map(serializeImage),
      });
      return;
    }
    if (req.method === "DELETE") {
      sharedImages = [];
      globalBytes = 0;
      sendJson(res, 200, { deleted: true });
      return;
    }
  }

  const imgMatch = pathname.match(/^\/api\/image\/([a-zA-Z0-9_-]+)$/);
  if (imgMatch) {
    const imgId = imgMatch[1];
    cleanupExpired();
    if (req.method === "GET") {
      const img = sharedImages.find((x) => x.id === imgId);
      if (!img) {
        res.writeHead(404);
        res.end("Image expired or not found");
        return;
      }
      const isDownload = url.searchParams.get("download") === "1";
      const headers = {
        "Content-Type": img.mime,
        "Content-Length": img.size,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      };
      if (isDownload) {
        headers["Content-Disposition"] = `attachment; filename="${img.name}"`;
      }
      res.writeHead(200, headers);
      res.end(img.buffer);
      return;
    }
    if (req.method === "DELETE") {
      const idx = sharedImages.findIndex((x) => x.id === imgId);
      if (idx >= 0) {
        globalBytes -= sharedImages[idx].size;
        sharedImages.splice(idx, 1);
      }
      sendJson(res, 200, { deleted: true });
      return;
    }
  }

  serveStaticFile(res, pathname === "/" ? "/index.html" : pathname);
});

server.listen(PORT, () => {
  console.log(`Temp Image Share server listening on port ${PORT}`);
});
