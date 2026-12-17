import { config } from "../../scripts/config.js";
process.env.DATABASE_URL = config("integration").DATABASE_URL;
