const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ── POST /api/match ────────────────────────────────────────────────────────
// Body: { merchantChunk: string[], internalList: string[], topN: number }
// Returns: [{ merchant, matches: [{ name, score, reason }] }]
app.post("/api/match", async (req, res) => {
  const { merchantChunk, internalList, topN = 3 } = req.body;

  if (!merchantChunk?.length || !internalList?.length) {
    return res.status(400).json({ error: "merchantChunk and internalList are required." });
  }

  const apiKey = req.headers["x-api-key"];
  if (!apiKey) {
    return res.status(401).json({ error: "Missing Anthropic API key. Send it as X-Api-Key header." });
  }

  const client = new Anthropic({ apiKey });

  const prompt = `You are a product catalog matching expert. Your job is to match merchant product names to the correct internal catalog entries, even when names differ in formatting, punctuation, color variants, or abbreviations.

INTERNAL PRODUCT LIST (${internalList.length} items):
${internalList.map((p, i) => ${i + 1}. ${p}).join("\n")}

MERCHANT PRODUCTS TO MATCH (${merchantChunk.length} items):
${merchantChunk.map((p, i) => ${i + 1}. ${p}).join("\n")}

For each merchant product, find the top ${topN} best matching internal products.

Rules:
- A merchant product with no color/variant should match ALL color variants of that model (list them all)
- Ignore punctuation differences like hyphens, slashes, spaces
- Handle abbreviations (e.g. "wh1000xm4" = "WH-1000XM4")
- Handle case differences
- Score 90-100: near-certain match. 70-89: strong match. 50-69: possible. Below 50: weak.

Respond ONLY with a valid JSON array, absolutely no markdown, no explanation, no extra text. Format:
[{"merchant":"exact merchant product name as given","matches":[{"name":"exact internal product name","score":85,"reason":"brief reason"}]}]`;

  try {
    const message = await client.messages.create({
      model: "claude-opus-4-5",
      max_tokens: 2048,
      messages: [{ role: "user", content: prompt }],
    });

    const raw = message.content.map(b => b.text || "").join("").trim();

    // Strip any accidental markdown fences
    const clean = raw.replace(/^```(?:json)?/m, "").replace(/```$/m, "").trim();

    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch {
      const match = clean.match(/\[[\s\S]*\]/);
      if (match) {
        parsed = JSON.parse(match[0]);
      } else {
        console.error("Raw AI response:", raw);
        return res.status(502).json({ error: "AI returned unexpected format. Check server logs." });
      }
    }

    res.json(parsed);
  } catch (err) {
    console.error("Anthropic error:", err);
    res.status(500).json({ error: err.message || "Anthropic API error" });
  }
});

// Serve index.html for any other route
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(\n✅ Product Matcher running at http://localhost:${PORT}\n);
});
