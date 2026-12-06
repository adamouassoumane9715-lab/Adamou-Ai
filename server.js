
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

async function getRecentMatches(teamId) {
  const endDate = new Date();
  const startDate = new Date();

  startDate.setDate(startDate.getDate() - 365);

  const formatDate = date =>
    date.toISOString().slice(0, 10);

 const season = 2024;

const data = await footballAPI(
  "/fixtures?team=" + teamId +
  "&season=" + season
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

// Calcul avancé des probabilités football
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
  let over15 = 0;
  let over25 = 0;
  let bothTeamsScore = 0;
  let total = 0;
  let bestScore = { home: 0, away: 0, probability: 0 };

  for (let h = 0; h <= 10; h++) {
    for (let a = 0; a <= 10; a++) {
      const probability =
        poisson(lambdaHome, h) *
        poisson(lambdaAway, a);

      total += probability;

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;

      if (h + a >= 2) over15 += probability;
      if (h + a >= 3) over25 += probability;

      if (h > 0 && a > 0) {
        bothTeamsScore += probability;
      }

      if (probability > bestScore.probability) {
        bestScore = {
          home: h,
          away: a,
          probability
        };
      }
    }
  }

  function percentage(value) {
    return Math.round(value / total * 100);
  }

  return {
    home: percentage(homeWin),
    draw: percentage(draw),
    away: percentage(awayWin),

    overUnder15: {
      over: percentage(over15),
      under: percentage(total - over15)
    },

    overUnder25: {
      over: percentage(over25),
      under: percentage(total - over25)
    },

    bothTeamsScore: {
      yes: percentage(bothTeamsScore),
      no: percentage(total - bothTeamsScore)
    },

    mostLikelyScore: {
      home: bestScore.home,
      away: bestScore.away,
      probability: percentage(bestScore.probability)
    },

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
            note: "Analyse basée sur les 10 derniers matchs disponibles de chaque équipe. Estimations statistiques non garanties."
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
      50
    );

    const url = new URL(
      "https://api.gamedata365.com/v1/crash/history"
    );

    url.searchParams.set("game", game);
    url.searchParams.set("limit", String(limit));

    // Transmission du curseur pour récupérer la page suivante
    if (req.query.cursor) {
      url.searchParams.set("cursor", req.query.cursor);
    }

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

    // L'abonnement actuel autorise 50 résultats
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
      )
      .slice(0, 50);

    if (values.length < 10) {
      return res.status(422).json({
        error: "Pas assez de résultats valides",
        received: values.length,
        required: 10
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

      const median = percentile(list, 0.50);
      const q1 = percentile(list, 0.25);
      const q3 = percentile(list, 0.75);

      return {
        count: list.length,
        average: Number(average.toFixed(2)),
        median: Number(median.toFixed(2)),
        q1: Number(q1.toFixed(2)),
        q3: Number(q3.toFixed(2)),
        below2: list.filter(v => v < 2).length,
        between2and5: list.filter(v => v >= 2 && v < 5).length,
        above5: list.filter(v => v >= 5).length
      };
    }

    const last50 = values.slice(0, 50);
    const last20 = values.slice(0, 20);
    const last10 = values.slice(0, 10);

// Estimation indicative basée sur les 10 derniers tours
const recentEstimate = {
  lower: analysis10.q1,
  central: analysis10.median,
  upper: analysis10.q3
};

const trendDifference = analysis50.median > 0
  ? ((analysis10.median - analysis50.median) /
      analysis50.median) * 100
  : 0;

let recentTrend = "Stable par rapport aux 50 derniers tours";

if (trendDifference >= 20) {
  recentTrend = "Hausse de la médiane récente";
} else if (trendDifference <= -20) {
  recentTrend = "Baisse de la médiane récente";
}

    const analysis50 = analyzeWindow(last50);
    const analysis20 = analyzeWindow(last20);
    const analysis10 = analyzeWindow(last10);

    // Détection des séries récentes
    let consecutiveBelow2 = 0;
    let consecutiveAbove5 = 0;

    for (const value of last50) {
      if (value < 2) consecutiveBelow2++;
      else break;
    }

    for (const value of last50) {
      if (value >= 5) consecutiveAbove5++;
      else break;
    }

    // Détection des valeurs exceptionnellement élevées
    const iqr = analysis50.q3 - analysis50.q1;
    const anomalyLimit = analysis50.q3 + 1.5 * iqr;

    const anomalies = last50.filter(
      value => value > anomalyLimit
    );

    // Comparaison des 20 derniers avec les 50
    const variation = analysis50.average > 0
      ? Number((
          (analysis20.average - analysis50.average) /
          analysis50.average * 100
        ).toFixed(2))
      : 0;

    let variationLabel = "Variation faible";

    if (Math.abs(variation) >= 50) {
      variationLabel = "Variation importante";
    } else if (Math.abs(variation) >= 20) {
      variationLabel = "Variation modérée";
    }

    // Estimation fondée sur la distribution historique
    const estimate = {
      lower: analysis50.q1,
      central: analysis50.median,
      upper: analysis50.q3,
      explanation:
        "Référence statistique issue des 50 derniers tours, et non prédiction du prochain résultat."
    };

    res.json({
      app: "ADAMOU AI",
      game,
      roundsAnalyzed: values.length,
      pagesRetrieved: 1,

      statistics: {
        average: analysis50.average,
        median: analysis50.median,
        lowerQuartile: analysis50.q1,
        upperQuartile: analysis50.q3,
        recent10Average: analysis10.average,
        below2: analysis50.below2,
        between2and5: analysis50.between2and5,
        above5: analysis50.above5,
        below2Percent: Number(
          (analysis50.below2 / values.length * 100).toFixed(1)
        ),
        between2and5Percent: Number(
          (analysis50.between2and5 / values.length * 100).toFixed(1)
        ),
        above5Percent: Number(
          (analysis50.above5 / values.length * 100).toFixed(1)
        )
      },

      multiPeriodAnalysis: {
        last200: analysis50,
        last50: analysis50,
        last20: analysis20,
        last10: analysis10
      },

      sequenceAnalysis: {
        consecutiveResultsBelow2: consecutiveBelow2,
        consecutiveResultsAbove5: consecutiveAbove5
      },

      variationAnalysis: {
        recentVsGeneralPercent: variation,
        description: variationLabel
      },

      anomalyAnalysis: {
        detected: anomalies.length,
        threshold: Number(anomalyLimit.toFixed(2)),
        values: anomalies
      },

      nextRoundEstimate: {
        historicalRange: estimate,
        indicativeRange: recentEstimate,
recentTrend: recentTrend,
confidence: "Faible — tendance historique non prédictive",
        reliability: "Non validée",
        warning:
          "Cette estimation décrit les résultats historiques. Elle ne prédit pas le prochain multiplicateur."
      },

      indicativeReference: {
        lower: estimate.lower,
        centralValue: estimate.central,
        upper: estimate.upper
      },

      recommendation:
        "ATTENDRE — AUCUNE PRÉDICTION FIABLE",

      warning:
        "Les résultats passés ne garantissent aucun résultat futur."
    });

  } catch (error) {
    res.status(502).json({
      error: error.message
    });
  }
});


/* ===== FIN MOTEUR D'ANALYSE AVANCE ===== */

// ===== FIN ANALYSE STATISTIQUE =====

// ===== FIN CONNEXION CRASH =====


// ===== FIN CONNEXION CRASH =====

app.listen(PORT, "0.0.0.0", () => {
  console.log("ADAMOU AI demarre sur le port " + PORT);
});
