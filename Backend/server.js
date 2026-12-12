require("dotenv").config();
const { validateRequiredEnv } = require("./src/config/env");

// Fail fast on startup if database, JWT, or Gemini credentials are missing
validateRequiredEnv();

const app = require("./src/app");
const connectToDB = require("./src/config/database");
connectToDB();

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
 