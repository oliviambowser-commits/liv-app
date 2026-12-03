import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { privacyPage, supportPage } from "./legal/pages";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());

// Public pages Apple asks for: privacy policy and support.
app.get("/privacy", (_req, res) => { res.type("html").send(privacyPage); });
app.get("/support", (_req, res) => { res.type("html").send(supportPage); });
// Package photos are larger than the default 100kb JSON limit. Only the
// photo route accepts big bodies; every other route keeps the default.
app.use("/api/liv/identify", express.json({ limit: "8mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

export default app;
