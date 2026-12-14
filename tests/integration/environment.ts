import { config } from "../../scripts/config";
process.env.DATABASE_URL = config("integration").DATABASE_URL;
