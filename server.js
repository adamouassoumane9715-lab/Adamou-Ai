
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_FOOTBALL_KEY;

app.use(express.json());

const API_URL = "https://v3.football.api-sports.io";

async function footballAPI(endpoint) {
  if (!API_KEY) {
    throw new Error("Clé API-Football non configurée");
  }

  const response = await fetch(API_URL + endpoint, {
    headers: {
      "x-apisports-key": API_KEY
    }
  });

  const data = await response.json();

  if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
    throw new Error(JSON.stringify(data.errors || "Erreur API-Football"));
  }

  return data;
}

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
  try {
    const data = await footballAPI("/fixtures?live=all");
    res.json(data);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/football/fixtures", async (req, res) => {
  try {
    const date = req.query.date;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        error: "Indique une date au format AAAA-MM-JJ"
      });
    }

    const data = await footballAPI("/fixtures?date=" + date);
    res.json(data);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/football/team/:id/recent", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Identifiant équipe invalide" });
    }

    const data = await footballAPI(
      "/fixtures?team=" + id + "&last=10"
    );

    res.json(data);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/football/analyze/:fixtureId", async (req, res) => {
  try {
    const fixtureId = Number(req.params.fixtureId);

    if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
      return res.status(400).json({ error: "Identifiant match invalide" });
    }

    const fixtureData = await footballAPI(
      "/fixtures?id=" + fixtureId
    );

    if (!fixtureData.response.length) {
      return res.status(404).json({ error: "Match introuvable" });
    }

    const match = fixtureData.response[0];
    const homeId = match.teams.home.id;
    const awayId = match.teams.away.id;

    const [homeData, awayData] = await Promise.all([
      footballAPI("/fixtures?team=" + homeId + "&season=2024"),
      footballAPI("/fixtures?team=" + awayId + "&season=2024")
    ]);

    function statistics(fixtures, teamId) {
      let played = 0;
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let scored = 0;
      let conceded = 0;

      fixtures.response.forEach(item => {
        if (item.goals.home === null || item.goals.away === null) return;

        const isHome = item.teams.home.id === teamId;
        const goalsFor = isHome ? item.goals.home : item.goals.away;
        const goalsAgainst = isHome ? item.goals.away : item.goals.home;

        played++;
        scored += goalsFor;
        conceded += goalsAgainst;

        if (goalsFor > goalsAgainst) wins++;
        else if (goalsFor === goalsAgainst) draws++;
        else losses++;
      });

      return {
        played,
        wins,
        draws,
        losses,
        averageScored: played ? Number((scored / played).toFixed(2)) : 0,
        averageConceded: played ? Number((conceded / played).toFixed(2)) : 0
      };
    }

    const home = statistics(homeData, homeId);
    const away = statistics(awayData, awayId);

    const homeScore = home.averageScored + away.averageConceded;
    const awayScore = away.averageScored + home.averageConceded;
    const total = homeScore + awayScore;

    const probabilities = total > 0 ? {
      home: Math.round(100 * homeScore / total),
      away: Math.round(100 * awayScore / total),
      draw: Math.max(0, 100 - Math.round(100 * homeScore / total) - Math.round(100 * awayScore / total))
    } : null;

    res.json({
      match: {
        home: match.teams.home.name,
        away: match.teams.away.name,
        league: match.league.name
      },
      recentForm: {
        home,
        away
      },
      estimatedProbabilities: probabilities,
      note: "Estimations simplifiées basées sur les 10 derniers matchs disponibles. Ce ne sont pas des garanties."
    });

  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("ADAMOU AI demarre sur le port " + PORT);
});
