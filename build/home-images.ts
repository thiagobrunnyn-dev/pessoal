/// <reference types="vite/client" />

import { Buffer } from "node:buffer";
import hospedagem from "./home-images/hospedagem-795698b82f23.webp?inline";
import lavanderia from "./home-images/lavanderia-832ecedc6a7d.webp?inline";
import manutencao from "./home-images/manutencao-d2c28323b890.webp?inline";

const images = new Map([
  ["/home/hospedagem-795698b82f23.webp", hospedagem],
  ["/home/lavanderia-832ecedc6a7d.webp", lavanderia],
  ["/home/manutencao-d2c28323b890.webp", manutencao],
]);

export function serveHomeImage(request: Request): Response | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") return;

  const image = images.get(new URL(request.url).pathname);
  if (!image) return;

  const body = request.method === "HEAD"
    ? null
    : Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
  return new Response(body, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
