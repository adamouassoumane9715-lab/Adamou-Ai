
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_FOOTBALL_KEY;
const API_URL = "https://v3.football.api-sports.io";

app.use(express.json());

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

// Récupération des dix derniers matchs terminés
async function getRecentMatches(teamId) {
  const data = await footballAPI(
    "/fixtures?team=" + teamId + "&season=2024"
  );

  return data.response
    .filter(item =>
      item.goals.home !== null &&
      item.goals.away !== null &&
      ["FT", "AET", "PEN"].includes(item.fixture.status.short)
    )
    .sort((a, b) =>
      b.fixture.timestamp - a.fixture.timestamp
    )
    .slice(0, 10);
}

function statistics(fixtures, teamId) {
  let played = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let scored = 0;
  let conceded = 0;

  fixtures.forEach(item => {
    const isHome = item.teams.home.id === teamId;

    const goalsFor = isHome
      ? item.goals.home
      : item.goals.away;

    const goalsAgainst = isHome
      ? item.goals.away
      : item.goals.home;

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
    averageScored: played
      ? Number((scored / played).toFixed(2))
      : 0,
    averageConceded: played
      ? Number((conceded / played).toFixed(2))
      : 0
  };
}

// Calcul de la loi de Poisson
function poisson(lambda, goals) {
  let result = Math.exp(-lambda);

  for (let i = 1; i <= goals; i++) {
    result *= lambda / i;
  }

  return result;
}

// Calcul des probabilités victoire, nul et défaite
function calculateProbabilities(home, away) {
  const lambdaHome = Math.max(
    0.1,
    (home.averageScored + away.averageConceded) / 2
  );

  const lambdaAway = Math.max(
    0.1,
    (away.averageScored + home.averageConceded) / 2
  );

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;

  for (let h = 0; h <= 8; h++) {
    for (let a = 0; a <= 8; a++) {
      const probability =
        poisson(lambdaHome, h) *
        poisson(lambdaAway, a);

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;
    }
  }

  const total = homeWin + draw + awayWin;

  return {
    home: Math.round(homeWin / total * 100),
    draw: Math.round(draw / total * 100),
    away: Math.round(awayWin / total * 100),
    expectedGoals: {
      home: Number(lambdaHome.toFixed(2)),
      away: Number(lambdaAway.toFixed(2))
    }
  };
}

app.get("/api/football/team/:id/recent", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        error: "Identifiant équipe invalide"
      });
    }

    const matches = await getRecentMatches(id);
    res.json(matches);
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

app.get("/api/football/analyze/:fixtureId", async (req, res) => {
  try {
    const fixtureId = Number(req.params.fixtureId);

    if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
      return res.status(400).json({
        error: "Identifiant match invalide"
      });
    }

    const fixtureData = await footballAPI(
      "/fixtures?id=" + fixtureId
    );

    if (!fixtureData.response || !fixtureData.response.length) {
      return res.status(404).json({
        error: "Match introuvable"
      });
    }

    const match = fixtureData.response[0];
    const homeId = match.teams.home.id;
    const awayId = match.teams.away.id;

    const [homeMatches, awayMatches] = await Promise.all([
      getRecentMatches(homeId),
      getRecentMatches(awayId)
    ]);

    const home = statistics(homeMatches, homeId);
    const away = statistics(awayMatches, awayId);

    if (home.played === 0 || away.played === 0) {
      return res.status(422).json({
        error: "Pas assez de données historiques pour analyser ces équipes."
      });
    }

    const probabilities = calculateProbabilities(home, away);

    res.json({
      app: "ADAMOU AI",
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
      method: "Modèle statistique simplifié basé sur la loi de Poisson",
      dataSeason: 2024,
      note: "Estimations statistiques, non garanties. Les données historiques de 2024 ne représentent pas nécessairement la forme actuelle des équipes."
    });

  } catch (error) {
    res.status(502).json({
      error: error.message
    });
  }
});

// ===== CONNEXION GAMEDATA365 : CRASH =====

app.get("/api/crash/live", async (req, res) => {
  try {
    const key = process.env.CRASH_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "Clé GameData365 non configurée sur Render"
      });
    }

    const game = req.query.game || "jetx";

    const url = new URL(
      "https://api.gamedata365.com/v1/crash/live"
    );

    url.searchParams.set("game", game);

    const response = await fetch(url, {
      headers: {
        "X-API-Key": key
      }
    });

    const data = await response.json();

    return res.status(response.status).json(data);

  } catch (error) {
    return res.status(502).json({
      error: error.message
    });
  }
});


app.get("/api/crash/history", async (req, res) => {
  try {
    const key = process.env.CRASH_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "Clé GameData365 non configurée sur Render"
      });
    }

    const game = req.query.game || "jetx";

    const limit = Math.min(
      Math.max(Number(req.query.limit) || 50, 1),
      100
    );

    const url = new URL(
      "https://api.gamedata365.com/v1/crash/history"
    );

    url.searchParams.set("game", game);
    url.searchParams.set("limit", String(limit));

    const response = await fetch(url, {
      headers: {
        "X-API-Key": key
      }
    });

    const data = await response.json();

    return res.status(response.status).json(data);

  } catch (error) {
    return res.status(502).json({
      error: error.message
    });
  }
});

// ===== ANALYSE STATISTIQUE DES 50 DERNIERS TOURS =====


/* ===== MOTEUR D'ANALYSE AVANCE ADAMOU AI ===== */

app.get("/api/crash/forecast", async (req, res) => {
  try {
    const key = process.env.CRASH_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "Clé GameData365 non configurée"
      });
    }

    const allowedGames = ["jetx", "aviator_1x", "lucky_jet"];
    const game = req.query.game || "jetx";

    if (!allowedGames.includes(game)) {
      return res.status(400).json({
        error: "Jeu non autorisé"
      });
    }

    // Récupération de 200 tours par pages de 50
    let allRounds = [];
    let cursor = null;
    let pageCount = 0;

    while (allRounds.length < 200 && pageCount < 4) {
      const url = new URL(
        "https://api.gamedata365.com/v1/crash/history"
      );

      url.searchParams.set("game", game);
      url.searchParams.set("limit", "50");

      if (cursor) {
        url.searchParams.set("cursor", cursor);
      }

      const response = await fetch(url, {
        headers: { "X-API-Key": key }
      });

      const data = await response.json();

      if (!response.ok || data.status === "error") {
        return res.status(response.status).json(data);
      }

      const rounds = Array.isArray(data.rounds)
        ? data.rounds
        : [];

      allRounds.push(...rounds);

      cursor = data.next_cursor || null;
      pageCount++;

      if (!cursor || rounds.length === 0) {
        break;
      }
    }

    const values = allRounds
      .map(round => Number(
        round.multiplier ??
        round.multiplicateur ??
        round.value ??
        round.crash
      ))
      .filter(value =>
        Number.isFinite(value) && value >= 1
      )
      .slice(0, 200);

    if (values.length < 20) {
      return res.status(422).json({
        error: "Pas assez de résultats valides",
        received: values.length,
        required: 20
      });
    }

    function percentile(list, percent) {
      const sorted = [...list].sort((a, b) => a - b);
      const position = (sorted.length - 1) * percent;
      const lower = Math.floor(position);
      const upper = Math.ceil(position);

      if (lower === upper) return sorted[lower];

      return sorted[lower] +
        (sorted[upper] - sorted[lower]) *
        (position - lower);
    }

    function analyzeWindow(list) {
      const average =
        list.reduce((sum, value) => sum + value, 0) /
        list.length;

      return {
        count: list.length,
        average: Number(average.toFixed(2)),
        median: Number(percentile(list, 0.50).toFixed(2)),
        q1: Number(percentile(list, 0.25).toFixed(2)),
        q3: Number(percentile(list, 0.75).toFixed(2)),
        below2: list.filter(v => v < 2).length,
        between2and5: list.filter(v => v >= 2 && v < 5).length,
        above5: list.filter(v => v >= 5).length
      };
    }

    const last200 = values.slice(0, 200);
    const last50 = values.slice(0, 50);
    const last20 = values.slice(0, 20);

    const analysis200 = analyzeWindow(last200);
    const analysis50 = analyzeWindow(last50);
    const analysis20 = analyzeWindow(last20);

    let currentLowSequence = 0;
    let currentHighSequence = 0;

    for (const value of last20) {
      if (value < 2) currentLowSequence++;
      else break;
    }

    for (const value of last20) {
      if (value >= 5) currentHighSequence++;
      else break;
    }

    const variation = analysis200.average > 0
      ? Number((
          (analysis20.average - analysis200.average) /
          analysis200.average * 100
        ).toFixed(2))
      : 0;

    let variationLabel = "Variation faible";

    if (Math.abs(variation) >= 50) {
      variationLabel = "Variation importante";
    } else if (Math.abs(variation) >= 20) {
      variationLabel = "Variation modérée";
    }

    const estimate = {
      lower: analysis200.q1,
      central: analysis200.median,
      upper: analysis200.q3,
      explanation:
        "Fourchette historique uniquement. Elle ne prédit pas le prochain tour."
    };

    res.json({
      app: "ADAMOU AI",
      game,
      roundsAnalyzed: last200.length,
      pagesRetrieved: pageCount,

      statistics: {
        average: analysis200.average,
        median: analysis200.median,
        lowerQuartile: analysis200.q1,
        upperQuartile: analysis200.q3,
        recent10Average: Number(
          (
            last20.slice(0, 10).reduce((sum, v) => sum + v, 0) /
            Math.min(10, last20.length)
          ).toFixed(2)
        ),
        below2: analysis200.below2,
        between2and5: analysis200.between2and5,
        above5: analysis200.above5
      },

      multiPeriodAnalysis: {
        last200: analysis200,
        last50: analysis50,
        last20: analysis20
      },

      sequenceAnalysis: {
        consecutiveResultsBelow2: currentLowSequence,
        consecutiveResultsAbove5: currentHighSequence
      },

      variationAnalysis: {
        recentVsGeneralPercent: variation,
        description: variationLabel
      },

      indicativeReference: {
        lower: estimate.lower,
        upper: estimate.upper,
        centralValue: estimate.central
      },

      nextRoundEstimate: {
        historicalRange: estimate,
        reliability: "Non validée",
        warning:
          "Les résultats passés ne permettent pas de prédire fiablement le prochain multiplicateur."
      },

      recommendation:
        "ATTENDRE — AUCUNE PRÉDICTION FIABLE",

      warning:
        "Analyse historique uniquement. Aucun résultat futur n'est garanti."
    });

  } catch (error) {
    res.status(502).json({
      error: error.message
    });
  }
});

/* ===== FIN MOTEUR D'ANALYSE AVANCE ===== */


    const key = process.env.CRASH_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "Clé GameData365 non configurée"
      });
    }

    const allowedGames = ["jetx", "aviator_1x", "lucky_jet"];
    const game = req.query.game || "jetx";

    if (!allowedGames.includes(game)) {
      return res.status(400).json({
        error: "Jeu non autorisé"
      });
    }

    const url = new URL(
      "https://api.gamedata365.com/v1/crash/history"
    );

    url.searchParams.set("game", game);
    url.searchParams.set("limit", "50");

    const response = await fetch(url, {
      headers: { "X-API-Key": key }
    });

    const data = await response.json();

    if (!response.ok || data.status === "error") {
      return res.status(response.status).json(data);
    }

    const rounds = Array.isArray(data.rounds)
      ? data.rounds
      : [];

    const values = rounds
      .map(round => Number(
        round.multiplier ??
        round.multiplicateur ??
        round.value ??
        round.crash
      ))
      .filter(value =>
        Number.isFinite(value) && value >= 1
      );

    if (values.length < 10) {
      return res.status(422).json({
        error: "Pas assez de résultats valides",
        received: values.length,
        required: 10
      });
    }

    const sorted = [...values].sort((a, b) => a - b);

    function percentile(list, percent) {
      const position = (list.length - 1) * percent;
      const lower = Math.floor(position);
      const upper = Math.ceil(position);

      if (lower === upper) return list[lower];

      return list[lower] +
        (list[upper] - list[lower]) *
        (position - lower);
    }

    const average =
      values.reduce((sum, value) => sum + value, 0) /
      values.length;

    const median = percentile(sorted, 0.50);
    const q1 = percentile(sorted, 0.25);
    const q3 = percentile(sorted, 0.75);

    const recent10 = values.slice(0, 10);
    const recentAverage =
      recent10.reduce((sum, value) => sum + value, 0) /
      recent10.length;

    const below2 = values.filter(v => v < 2).length;
    const between2and5 =
      values.filter(v => v >= 2 && v < 5).length;
    const above5 = values.filter(v => v >= 5).length;

    let recommendation = "AUCUNE TENDANCE EXPLOITABLE";

    if (values.length < 30) {
      recommendation = "DONNÉES INSUFFISANTES";
    } else if (
      Math.abs(recentAverage - average) / average < 0.15
    ) {
      recommendation = "ATTENDRE — PAS DE SIGNAL STATISTIQUE";
    } else {
      recommendation = "ATTENDRE — VARIATION OBSERVÉE";
    }

    res.json({
      app: "ADAMOU AI",
      game,
      roundsAnalyzed: values.length,
      statistics: {
        average: Number(average.toFixed(2)),
        median: Number(median.toFixed(2)),
        lowerQuartile: Number(q1.toFixed(2)),
        upperQuartile: Number(q3.toFixed(2)),
        recent10Average: Number(recentAverage.toFixed(2)),
        below2,
        between2and5,
        above5
      },
      indicativeReference: {
        lower: Number(q1.toFixed(2)),
        upper: Number(q3.toFixed(2)),
        centralValue: Number(median.toFixed(2))
      },
      recommendation,
      warning:
        "Cette fourchette décrit les résultats historiques. Elle ne prédit pas le prochain tour et ne garantit aucun résultat."
    });

  } catch (error) {
    res.status(502).json({
      error: error.message
    });
  }
});

// ===== FIN ANALYSE STATISTIQUE =====

// ===== FIN CONNEXION CRASH =====


// ===== FIN CONNEXION CRASH =====

app.listen(PORT, "0.0.0.0", () => {
  console.log("ADAMOU AI demarre sur le port " + PORT);
});
