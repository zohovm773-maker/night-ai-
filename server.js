
const express = require("express");
const path = require("path");

const app = express();

app.use(express.json({ limit: "8mb" }));
app.use(express.static(__dirname));

const API_KEY = process.env.GROQ_API_KEY;

app.post("/api/chat", async (req, res) => {
  try {
    if (!API_KEY) {
      return res.status(500).json({
        error: "Ключ Groq ещё не настроен на сервере."
      });
    }

    const {
      messages = [],
      image = null,
      personality = "Дружелюбный",
      memory = []
    } = req.body;

    const personalities = {
      "Дружелюбный": "Ты дружелюбный, добрый и полезный помощник.",
      "Смешной": "Ты весёлый помощник с уместным чувством юмора.",
      "Серьёзный": "Ты серьёзный, точный и деловой помощник.",
      "Саркастичный": "Ты слегка саркастичный, но уважительный помощник.",
      "Спокойный": "Ты спокойный, терпеливый и понятный помощник.",
      "Учитель": "Ты хороший учитель. Объясняй понятно и пошагово."
    };

    const systemPrompt = `
Ты NIGHT AI 🌙 — персональный ИИ-помощник.
${personalities[personality] || personalities["Дружелюбный"]}

Используй сохранённую память, если она относится к вопросу:
${memory.slice(0, 50).join("\n")}

Отвечай на языке пользователя.
Будь полезным, понятным и дружелюбным.
`;

    const safeMessages = messages
      .filter(m =>
        ["user", "assistant"].includes(m.role) &&
        typeof m.content === "string"
      )
      .slice(-7)
      .map(m => ({
        role: m.role,
        content: m.content.slice(0, 4000)
      }));

    if (image && typeof image === "string" &&
        image.startsWith("data:image/")) {
      const lastUser = [...safeMessages]
        .reverse()
        .find(m => m.role === "user");

      if (lastUser) {
        lastUser.content = [
          { type: "text", text: lastUser.content || "Посмотри на изображение." },
          { type: "image_url", image_url: { url: image } }
        ];
      }
    }

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: image
            ? "qwen/qwen3.8-27b"
            : "openai/gpt-oss-120b",
          messages: [
            { role: "system", content: systemPrompt },
            ...safeMessages
          ],
          max_tokens: 800,
          temperature: 0.7
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: result.error?.message || "Ошибка Groq API"
      });
    }

    res.json({
      reply: result.choices?.[0]?.message?.content || "Ответ пуст."
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Внутренняя ошибка сервера."
    });
  }
});

app.get("/health", (req, res) => {
  res.json({ status: "NIGHT AI server is running 🌙" });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log("NIGHT AI запущен на порту " + PORT);
});
