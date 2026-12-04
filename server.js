
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_FOOTBALL_KEY;

app.use(express.json());

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/health", (req, res) => {
  res.json({
    app: "ADAMOU AI",
    status: "online",
    apiFootballConfigured: Boolean(API_KEY)
  });
});

app.get("/api/football/livescores", async (req, res) => {
  if (!API_KEY) {
    return res.status(503).json({
      error: "Cle API-Football non configuree"
    });
  }

  try {
    const response = await fetch(
      "https://v3.football.api-sports.io/fixtures?live=all",
      {
        headers: {
          "x-apisports-key": API_KEY
        }
      }
    );

    const data = await response.json();

    return res.status(response.status).json(data);

  } catch (error) {
    return res.status(502).json({
      error: "Erreur de connexion a API-Football"
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("ADAMOU AI demarre sur le port " + PORT);
});
