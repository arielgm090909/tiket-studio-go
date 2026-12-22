import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { BetFields } from "./types";
import { displayMoney, hasWatermark } from "./ticket";

const WIDTH = 1206;
const HEIGHT = 1146;

/**
 * Métricas calibradas contra los PNG exportados por Photoshop.
 * Cada valor se ajustó midiendo la caja de tinta del texto real y
 * comparando contra el ticket de referencia (error medio < 0.3/765).
 */
const LAYOUT = {
  apuesta: { x: 95, y: 632, size: 48.0899, family: "apuesta letra 1", letterSpacing: "0" },
  mercado: { x: 96, y: 686, size: 30.4136, family: "mercado 3", letterSpacing: "0.1em" },
  evento: { x: 95, y: 743, size: 37.5006, family: "evento e3", letterSpacing: "0" },
  cuota: {
    x: 1102.5713,
    y: 630,
    size: 37.5574,
    family: "nenu",
    letterSpacing: "-0.02em",
    anchor: "end" as const,
  },
  monto: { x: 145, y: 911, size: 54.5852, family: "nenu", letterSpacing: "0" },
  ganancia: { x: 649, y: 911, size: 54.5139, family: "nenu", letterSpacing: "0" },
};

type Assets = {
  fondo: string;
  marca: string;
  fonts: string[];
};

let cached: Assets | null = null;

function assetDir(): string {
  return path.join(process.cwd(), "public", "assets");
}

function loadAssets(): Assets {
  if (cached) return cached;
  const dir = assetDir();
  const fontsDir = path.join(dir, "fonts");
  const read = (file: string) => fs.readFileSync(path.join(dir, file)).toString("base64");

  const watermarkPath = path.join(dir, "marca-agua-efectiva.png");
  const marca = fs.existsSync(watermarkPath)
    ? read("marca-agua-efectiva.png")
    : read("marca-agua.png");

  cached = {
    fondo: read("fondo.png"),
    marca,
    fonts: [
      path.join(fontsDir, "apuestaletra1-Medium.ttf"),
      path.join(fontsDir, "mercado3-Bold.ttf"),
      path.join(fontsDir, "eventoe3-Regular.ttf"),
      path.join(fontsDir, "nenu-Regular.ttf"),
    ].filter((f) => fs.existsSync(f)),
  };
  return cached;
}

function esc(value: string): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function textLayer(
  content: string,
  layout: (typeof LAYOUT)["apuesta"] & { anchor?: "start" | "end" },
  fill: string,
  strokeWidth = 0,
  scaleY = 1,
): string {
  const stroke = strokeWidth > 0
    ? ` stroke="${fill}" stroke-width="${strokeWidth}" stroke-linejoin="round"`
    : "";
  const transform =
    scaleY !== 1
      ? ` transform="translate(${layout.x} ${layout.y}) scale(1 ${scaleY}) translate(${-layout.x} ${-layout.y})"`
      : "";
  return `<text x="${layout.x}" y="${layout.y}" font-family="${layout.family}" font-size="${layout.size}" letter-spacing="${layout.letterSpacing}"${
    layout.anchor ? ` text-anchor="${layout.anchor}"` : ""
  }${transform}${stroke} fill="${fill}">${esc(content)}</text>`;
}

export function buildTicketSvg(bet: BetFields): string {
  const assets = loadAssets();
  const watermark = hasWatermark(bet)
    ? `<image href="data:image/png;base64,${assets.marca}" width="${WIDTH}" height="${HEIGHT}" opacity="0.75"/>`
    : "";

  const texts = [
    textLayer(bet.apuesta || "N/A", LAYOUT.apuesta, "#FFFFFE"),
    textLayer(bet.mercado || "N/A", LAYOUT.mercado, "#FFFFFE"),
    textLayer(bet.evento || "N/A", LAYOUT.evento, "#FFFFFE"),
    textLayer(bet.cuota || "N/A", LAYOUT.cuota, "#FFFFFE", 1.0, 0.95),
    textLayer(displayMoney(bet.monto) || "N/A", LAYOUT.monto, "#F9FCFC", 0, 0.95),
    textLayer(displayMoney(bet.ganancia) || "N/A", LAYOUT.ganancia, "#F9FCFC", 0, 0.95),
  ].join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <image href="data:image/png;base64,${assets.fondo}" width="${WIDTH}" height="${HEIGHT}"/>
  ${texts}
  ${watermark}
</svg>`;
}

export function renderTicketPng(bet: BetFields): Buffer {
  const assets = loadAssets();
  const svg = buildTicketSvg(bet);
  const renderer = new Resvg(svg, {
    font: {
      fontFiles: assets.fonts,
      loadSystemFonts: false,
      defaultFontFamily: "nenu",
    },
    logLevel: "error",
  });
  return Buffer.from(renderer.render().asPng());
}

export const TICKET_SIZE = { width: WIDTH, height: HEIGHT };
