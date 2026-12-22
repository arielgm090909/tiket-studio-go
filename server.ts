import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import JSZip from "jszip";
import multer from "multer";
import sharp from "sharp";
import { createServer as createViteServer } from "vite";
import { extractBetsFromImage, mapWithConcurrency, resolveModel } from "./src/lib/gemini.ts";
import { renderTicketPng, TICKET_SIZE } from "./src/lib/render.ts";
import { hasWatermark, normalizeBetFields, ticketFileName } from "./src/lib/ticket.ts";
import type { BetFields, ExtractedResult } from "./src/lib/types.ts";

const PORT = 3000;
const HOST = "0.0.0.0";
const MAX_FILES = 40;
const MAX_PREVIEWS = 80;
const MAX_TICKETS = 100;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_FILES,
    fileSize: 15 * 1024 * 1024,
  },
});

function mimeForFile(file: Express.Multer.File): string {
  if (file.mimetype && file.mimetype.startsWith("image/")) return file.mimetype;
  const name = file.originalname.toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".avif")) return "image/avif";
  if (name.endsWith(".bmp")) return "image/bmp";
  return "image/jpeg";
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  app.all("/api/config", (_req, res) => {
    res.json({
      model: resolveModel(),
      keyConfigured: Boolean(process.env.GEMINI_API_KEY),
      nextNumber: 1,
    });
  });

  app.post("/api/extract", (req, res, next) => {
    upload.array("images", MAX_FILES)(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : "Error al recibir las imágenes.";
        return res.status(400).json({ error: message });
      }
      return next();
    });
  }, async (req, res) => {
    try {
      const files = ((req.files as Express.Multer.File[] | undefined) ?? [])
        .filter((file) => file.size > 0)
        .slice(0, MAX_FILES);

      if (files.length === 0) {
        return res.status(400).json({ error: "No se recibieron imágenes." });
      }

      const items = files.map((file, index) => ({
        index,
        source: file.originalname || `imagen-${index + 1}`,
        mimeType: mimeForFile(file),
        buffer: file.buffer,
      }));

      const results = await mapWithConcurrency(items, 3, async (item): Promise<ExtractedResult> => {
        const outcome = await extractBetsFromImage(item.buffer, item.mimeType, item.source);
        return {
          index: item.index,
          source: item.source,
          bets: outcome.bets,
          error: outcome.error,
        };
      });

      return res.json({
        results,
        model: resolveModel(),
      });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post("/api/preview", async (req, res) => {
    try {
      const body = (req.body ?? {}) as { bets?: unknown; bet?: unknown; full?: boolean };
      const raw = Array.isArray(body.bets)
        ? body.bets
        : body.bet
          ? [body.bet]
          : [];
      const trimmed = raw.slice(0, body.full ? 1 : MAX_PREVIEWS);
      const ids = trimmed.map((item, index) => {
        const record = (item ?? {}) as Record<string, unknown>;
        return typeof record.id === "string" ? record.id : String(index);
      });
      const list = trimmed.map((item) => normalizeBetFields((item ?? {}) as Record<string, unknown>));

      if (list.length === 0) {
        return res.status(400).json({ error: "No hay apuestas para previsualizar." });
      }

      if (body.full) {
        const bet = list[0];
        const png = renderTicketPng(bet);
        return res.json({
          dataUrl: `data:image/png;base64,${png.toString("base64")}`,
          width: TICKET_SIZE.width,
          height: TICKET_SIZE.height,
          watermark: hasWatermark(bet),
        });
      }

      const previews = await mapWithConcurrency(list, 2, async (bet: BetFields, index) => {
        const png = renderTicketPng(bet);
        const thumb = await sharp(png)
          .resize({ width: 460, withoutEnlargement: true })
          .webp({ quality: 84 })
          .toBuffer();
        return {
          id: ids[index] ?? String(index),
          dataUrl: `data:image/webp;base64,${thumb.toString("base64")}`,
          filename: ticketFileName(index + 1, bet),
          watermark: hasWatermark(bet),
          width: TICKET_SIZE.width,
          height: TICKET_SIZE.height,
        };
      });

      return res.json({ previews });
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post("/api/tickets", async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        bets?: unknown;
        startNumber?: number;
      };
      const raw = Array.isArray(body.bets) ? body.bets.slice(0, MAX_TICKETS) : [];
      const list = raw.map((item) => normalizeBetFields((item ?? {}) as Record<string, unknown>));

      if (list.length === 0) {
        return res.status(400).json({ error: "No hay apuestas para generar." });
      }

      const requestedStart = Number.isFinite(Number(body.startNumber))
        ? Math.max(1, Math.floor(Number(body.startNumber)))
        : 1;

      const jobs = list.map((bet: BetFields, index: number) => {
        const n = requestedStart + index;
        return { bet, n, filename: ticketFileName(n, bet) };
      });

      const rendered = await mapWithConcurrency(jobs, 2, async (job) => ({
        ...job,
        png: renderTicketPng(job.bet),
      }));

      const zip = new JSZip();
      for (const job of rendered) {
        zip.file(job.filename, job.png);
      }

      const zipBuffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "STORE",
      });

      const stamp = new Date().toISOString().slice(0, 10);
      const downloadName = `tickets-${stamp}.zip`;

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
      res.setHeader("Content-Length", String(zipBuffer.byteLength));
      res.setHeader("X-Filename", downloadName);
      return res.status(200).send(zipBuffer);
    } catch (error) {
      return res.status(500).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    process.env.DISABLE_HMR = "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (!result?.code) return next();
        const patched = result.code.replace(
          "transport.connect(createHMRHandler(handleMessage));",
          "/* HMR WebSocket disabled */",
        );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        return res.send(patched);
      } catch {
        return next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        return res.status(404).json({ error: "Ruta no encontrada." });
      }
      const indexPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath);
      }
      return res.status(404).send("Not found");
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Ticket Studio listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
