‎
‎const express = require("express");
‎
‎const app = express();
‎const PORT = process.env.PORT || 3000;
‎const TOKEN = process.env.SPORTMONKS_API_TOKEN;
‎
‎app.use(express.json());
‎
‎app.get("/", (req, res) => {
‎  res.json({
‎    app: "ADAMOU AI",
‎    status: "online"
‎  });
‎});
‎
‎app.get("/health", (req, res) => {
‎  res.json({
‎    status: "ok",
‎    sportmonksConfigured: Boolean(TOKEN)
‎  });
‎});
‎
‎app.get("/api/football/livescores", async (req, res) => {
‎  if (!TOKEN) {
‎    return res.status(503).json({
‎      error: "Jeton Sportmonks non configure"
‎    });
‎  }
‎
‎  try {
‎    const url = new URL(
‎      "https://api.sportmonks.com/v3/football/livescores"
‎    );
‎    url.searchParams.set("api_token", TOKEN);
‎
‎    const response = await fetch(url);
‎    const data = await response.json();
‎
‎    res.status(response.status).json(data);
‎  } catch (error) {
‎    res.status(502).json({
‎      error: "Erreur de connexion a Sportmonks"
‎    });
‎  }
‎});
‎
‎app.listen(PORT, "0.0.0.0", () => {
‎  console.log("ADAMOU AI est demarre sur le port " + PORT);
‎});
‎
