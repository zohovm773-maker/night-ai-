
const express = require("express");
const path = require("path");

const app = express();

app.use(express.json({ limit: "8mb" }));
app.use(express.static(__dirname));

const API_KEY = process.env.GROQ_API_KEY;

function isWeatherQuestion(text) {
  return /(погод|температур|дожд|снег|ветер|на улице|осадки|прогноз погоды)/i.test(text);
}

function isTimeQuestion(text) {
  return /(сколько сейчас времени|который час|текущее время|какое сейчас время)/i.test(text);
}

function isDateQuestion(text) {
  return /(какая сегодня дата|какое сегодня число|какой сегодня день|сегодняшняя дата)/i.test(text);
}

function getLocalDateTime(timezone) {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      timeZone: timezone || "UTC",
      dateStyle: "full",
      timeStyle: "medium"
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

async function getWeather(location) {
  if (!location ||
      typeof location.latitude !== "number" ||
      typeof location.longitude !== "number" ||
      Math.abs(location.latitude) > 90 ||
      Math.abs(location.longitude) > 180) {
    return "Геолокация недоступна. Попроси пользователя разрешить доступ к местоположению в браузере.";
  }

  const url = new URL("https://api.open-meteo.com/v1/forecast");

  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: [
      "temperature_2m",
      "apparent_temperature",
      "relative_humidity_2m",
      "precipitation",
      "weather_code",
      "wind_speed_10m"
    ].join(","),
    timezone: "auto"
  }).toString();

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Не удалось получить погоду.");
  }

  const data = await response.json();
  const current = data.current;

  const weatherCodes = {
    0: "Ясно",
    1: "Преимущественно ясно",
    2: "Переменная облачность",
    3: "Пасмурно",
    45: "Туман",
    48: "Изморозь",
    51: "Небольшая морось",
    53: "Морось",
    55: "Сильная морось",
    61: "Небольшой дождь",
    63: "Дождь",
    65: "Сильный дождь",
    71: "Небольшой снег",
    73: "Снег",
    75: "Сильный снег",
    80: "Ливень",
    81: "Сильный ливень",
    82: "Очень сильный ливень",
    95: "Гроза",
    96: "Гроза с градом",
    99: "Сильная гроза с градом"
  };

  return `
Актуальная погода по координатам пользователя:
Температура: ${current.temperature_2m} °C
Ощущается как: ${current.apparent_temperature} °C
Состояние: ${weatherCodes[current.weather_code] || "Неизвестно"}
Влажность: ${current.relative_humidity_2m}%
Осадки: ${current.precipitation} мм
Ветер: ${current.wind_speed_10m} км/ч
Местный часовой пояс: ${data.timezone}
Время обновления данных: ${current.time}
Используй именно эти данные. Не придумывай название города.
`;
}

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
      memory = [],
      location = null,
      timezone = "UTC"
    } = req.body;

    const personalities = {
      "Дружелюбный": "Ты дружелюбный, добрый и полезный помощник.",
      "Смешной": "Ты весёлый помощник с уместным чувством юмора.",
      "Серьёзный": "Ты серьёзный, точный и деловой помощник.",
      "Саркастичный": "Ты слегка саркастичный, но уважительный помощник.",
      "Спокойный": "Ты спокойный, терпеливый и понятный помощник.",
      "Учитель": "Ты хороший учитель. Объясняй понятно и пошагово."
    };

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

    const lastUserMessage = [...safeMessages]
      .reverse()
      .find(m => m.role === "user");

    const question = lastUserMessage?.content || "";

    let liveInfo = "";

    if (isWeatherQuestion(question)) {
      try {
        liveInfo += "\n" + await getWeather(location);
      } catch (error) {
        liveInfo += "\nНе удалось получить актуальную погоду. Честно сообщи об этом пользователю.";
      }
    }

    if (isTimeQuestion(question) || isDateQuestion(question)) {
      liveInfo += "\nТекущая дата и время пользователя: " +
        getLocalDateTime(timezone);
    }

    const systemPrompt = `
Ты NIGHT AI 🌙 — персональный ИИ-помощник.
${personalities[personality] || personalities["Дружелюбный"]}

Используй сохранённую память, если она относится к вопросу:
${Array.isArray(memory) ? memory.slice(0, 50).join("\n") : ""}

Актуальная информация:
${liveInfo || "Для этого запроса актуальные данные не загружались."}

Правила:
- Отвечай на языке пользователя.
- Если актуальные данные предоставлены, используй их в ответе.
- Не выдумывай погоду, время, координаты или другие факты.
- Если геолокация недоступна, попроси разрешение на неё.
- Если актуальные данные не загружены, честно скажи об этом.
- Будь полезным, понятным и дружелюбным.
`;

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
