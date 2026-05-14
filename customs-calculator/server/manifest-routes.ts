import type { Express, Request, Response, NextFunction } from "express";
import multer from "multer";
import { openai } from "./replit_integrations/image/client";

const manifestUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("نوع الملف غير مدعوم. يرجى رفع صورة واضحة للمنفست (JPG/PNG)."));
  },
});

function normalizeUploadError(err: any): { status: number; message: string } {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return { status: 400, message: "حجم الصورة كبير جدًا. الحد الأقصى 20MB لكل صورة." };
    }
    if (err.code === "LIMIT_UNEXPECTED_FILE") {
      return { status: 400, message: "عدد الصور أو اسم الحقل غير صحيح. حاول إعادة رفع الصور." };
    }
    return { status: 400, message: "حدث خطأ أثناء رفع الصورة. يرجى المحاولة مرة أخرى." };
  }

  const message = String(err?.message || "");
  if (message.includes("Only image files") || message.includes("نوع الملف غير مدعوم")) {
    return { status: 400, message: "نوع الملف غير مدعوم. يرجى رفع صورة واضحة للمنفست (JPG/PNG)." };
  }

  return { status: 500, message: "حدث خطأ غير متوقع أثناء رفع الملف." };
}

const goodsCategories = [
  "food_basic", "food_processed", "medical", "agriculture", "education",
  "solar", "raw_materials", "computers", "industrial", "construction",
  "electrical", "vehicles", "electronics", "smartphones", "clothing",
  "household", "consumer", "luxury_goods", "jewelry", "machinery",
  "cleaning", "tobacco", "alcohol"
];

// Only universally supported vision models — ordered by quality
const VISION_MODELS_PRIORITY = [
  "gpt-4o-mini",
  "gpt-4o",
];

const manifestModel = process.env.MANIFEST_OPENAI_MODEL || VISION_MODELS_PRIORITY[0];
const manifestModelList = Array.from(new Set([manifestModel, ...VISION_MODELS_PRIORITY]));

console.log(`[manifest] Will try models in order: ${manifestModelList.join(", ")}`);

const manifestPrompt = `You are an expert Iraqi customs manifest reader. Extract data from Iraqi customs manifests, commercial invoices, import declarations, delivery orders, certificates of origin, and customs entry documents.

Return ONLY valid JSON. No markdown. No explanation.

Rules:
- Read Arabic and English text.
- Convert Arabic-Indic digits to Latin digits.
- Read every visible row. Do not skip repeated-looking rows.
- HS codes may contain spaces or dots; return digits only.
- If a field is missing, return an empty string for text and 0 for numbers.
- Duty rate must be decimal: 5% = 0.05, 15% = 0.15.
- Prefer handwritten corrections over printed values if both exist.

Return this JSON shape exactly:
{
  "declaration_number": "",
  "declaration_date": "",
  "checkpoint": "",
  "importer_name": "",
  "origin_country": "",
  "currency": "USD",
  "fx_rate": 0,
  "total_packages": 0,
  "transport_method": "",
  "container_number": "",
  "duty_paid_usd": 0,
  "tax_paid_usd": 0,
  "total_value_usd": 0,
  "items": [
    {
      "item_number": 1,
      "hs_code": "",
      "description": "",
      "quantity": 0,
      "unit": "",
      "unit_value": 0,
      "total_value": 0,
      "duty_rate": 0,
      "duty_amount": 0,
      "origin": "",
      "goods_category": "consumer"
    }
  ]
}

Allowed goods_category values: ${goodsCategories.join(", ")}.`;

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value === null || value === undefined) return 0;
  const normalized = String(value)
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[٬,]/g, "")
    .replace(/[^0-9.\-]/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanJsonText(content: string): string {
  const trimmed = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) return trimmed.slice(first, last + 1);
  return trimmed;
}

function parseManifestJson(content: string): any {
  return JSON.parse(cleanJsonText(content));
}

function normalizeManifest(parsed: any) {
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const items = rawItems.map((item: any, index: number) => {
    const category = String(item?.goods_category || "consumer").trim();
    return {
      item_number: toNumber(item?.item_number) || index + 1,
      hs_code: String(item?.hs_code || "").replace(/[^0-9]/g, ""),
      description: String(item?.description || "").trim(),
      quantity: toNumber(item?.quantity),
      unit: String(item?.unit || "").trim().toUpperCase(),
      unit_value: toNumber(item?.unit_value),
      total_value: toNumber(item?.total_value),
      duty_rate: toNumber(item?.duty_rate),
      duty_amount: toNumber(item?.duty_amount),
      origin: String(item?.origin || "").trim(),
      goods_category: goodsCategories.includes(category) ? category : "consumer",
    };
  });

  return {
    declaration_number: String(parsed?.declaration_number || "").trim(),
    declaration_date: String(parsed?.declaration_date || "").trim(),
    checkpoint: String(parsed?.checkpoint || "").trim(),
    importer_name: String(parsed?.importer_name || "").trim(),
    origin_country: String(parsed?.origin_country || "").trim(),
    currency: String(parsed?.currency || "USD").trim().toUpperCase() || "USD",
    fx_rate: toNumber(parsed?.fx_rate),
    total_packages: toNumber(parsed?.total_packages),
    transport_method: String(parsed?.transport_method || "").trim(),
    container_number: String(parsed?.container_number || "").trim(),
    duty_paid_usd: toNumber(parsed?.duty_paid_usd),
    tax_paid_usd: toNumber(parsed?.tax_paid_usd),
    total_value_usd: toNumber(parsed?.total_value_usd),
    paid_amount_usd: toNumber(parsed?.duty_paid_usd) + toNumber(parsed?.tax_paid_usd),
    items,
  };
}

type ImagePart = {
  type: "image_url";
  image_url: {
    url: string;
    detail: "high";
  };
};

async function callVisionModel(model: string, imageParts: ImagePart[], filesCount: number) {
  return (openai.chat.completions.create as any)({
    model,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: manifestPrompt },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: filesCount > 1
              ? "Extract all data from these manifest pages as one unified customs document. Return valid JSON only."
              : "Extract all data from this manifest image. Return valid JSON only.",
          },
          ...imageParts,
        ],
      },
    ],
    max_tokens: 4096,
    temperature: 0,
  });
}

async function extractFromFiles(files: Express.Multer.File[]) {
  if (!files.length) {
    const err = new Error("No manifest image uploaded");
    (err as any).status = 400;
    throw err;
  }

  const imageParts: ImagePart[] = files.map((file) => ({
    type: "image_url",
    image_url: {
      url: `data:${file.mimetype};base64,${file.buffer.toString("base64")}`,
      detail: "high",
    },
  }));

  let lastError: any = null;
  for (const model of manifestModelList) {
    try {
      const response = await callVisionModel(model, imageParts, files.length);
      const content = response.choices?.[0]?.message?.content || "{}";
      const manifest = normalizeManifest(parseManifestJson(content));
      console.log(`[manifest] Extracted successfully using model: ${model}`);
      return { ...manifest, ai_model: model };
    } catch (err: any) {
      const errMsg = err?.error?.message || err?.message || "";
      console.error(`[manifest] Model ${model} failed:`, errMsg);
      lastError = err;
    }
  }

  throw lastError || new Error("Failed to read manifest with all AI models");
}

function toAutoCalculateResult(manifest: ReturnType<typeof normalizeManifest> & { ai_model?: string }) {
  const fxRate = manifest.fx_rate || 1320;
  const items = manifest.items.map((item: any) => {
    const totalValueUsd = item.total_value || (item.quantity * item.unit_value) || 0;
    const dutyUsd = item.duty_amount || (totalValueUsd * item.duty_rate) || 0;
    return {
      item_number: item.item_number,
      hs_code: item.hs_code,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      avg_value: item.unit_value,
      total_value_usd: totalValueUsd,
      duty_rate: item.duty_rate,
      duty_usd: dutyUsd,
      duty_iqd: Math.round(dutyUsd * fxRate),
      in_db: false,
      is_protected: false,
    };
  });

  const totalValueUsd = items.reduce((sum, item) => sum + item.total_value_usd, 0);
  const totalDutyUsd = items.reduce((sum, item) => sum + item.duty_usd, 0);

  return {
    ...manifest,
    fx_rate: fxRate,
    items: manifest.items,
    calculation_items: items,
    summary: {
      total_items: items.length,
      total_value_usd: totalValueUsd,
      total_duty_usd: totalDutyUsd,
      total_duty_iqd: Math.round(totalDutyUsd * fxRate),
    },
    manifest,
  };
}

function handleManifestError(err: any, res: Response) {
  const status = err?.status || err?.statusCode || 500;
  const message = err?.error?.message || err?.message || "Failed to read manifest";
  console.error("Manifest extraction failed:", { status, message });
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
}

export function registerManifestRoutes(app: Express) {
  const readWithAi = async (req: Request, res: Response) => {
    try {
      const filesMap = (req.files && !Array.isArray(req.files))
        ? req.files as Record<string, Express.Multer.File[]>
        : {};
      const singleImage = filesMap["image"] || [];
      const filesFromImages = filesMap["images"] || [];
      const files = [...singleImage, ...filesFromImages];
      const result = await extractFromFiles(files);
      res.json(result);
    } catch (err: any) {
      handleManifestError(err, res);
    }
  };

  const extractSingleWithAi = async (req: Request, res: Response) => {
    try {
      const file = req.file;
      const result = await extractFromFiles(file ? [file] : []);
      res.json(result);
    } catch (err: any) {
      handleManifestError(err, res);
    }
  };

  app.post("/api/manifest/extract", manifestUpload.single("image"), extractSingleWithAi);
  app.post("/api/manifest/extract-ocr", manifestUpload.single("image"), extractSingleWithAi);
  app.post(
    "/api/manifest/read",
    manifestUpload.fields([
      { name: "image", maxCount: 1 },
      { name: "images", maxCount: 8 },
    ]),
    readWithAi,
  );

  app.post("/api/manifest/auto-calculate", manifestUpload.single("image"), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      const manifest = await extractFromFiles(file ? [file] : []);
      res.json(toAutoCalculateResult(manifest));
    } catch (err: any) {
      handleManifestError(err, res);
    }
  });

  app.post("/api/manifest/extract-multi", manifestUpload.array("images", 8), async (req: Request, res: Response) => {
    try {
      const files = (req.files || []) as Express.Multer.File[];
      const result = await extractFromFiles(files);
      res.json(result);
    } catch (err: any) {
      handleManifestError(err, res);
    }
  });

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError || String(err?.message || "").includes("Only image files") || String(err?.message || "").includes("نوع الملف غير مدعوم")) {
      const normalized = normalizeUploadError(err);
      res.status(normalized.status).json({ error: normalized.message });
      return;
    }
    next(err);
  });
}
