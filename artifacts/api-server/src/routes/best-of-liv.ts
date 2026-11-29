import { Router, type IRouter } from "express";
import { getCollection, listCollections } from "../best-of-liv/service";

const router: IRouter = Router();

router.get("/best-of-liv", (_req, res) => {
  res.json({ title: "The Best of Liv", tagline: "The best, for you.", collections: listCollections() });
});

router.get("/best-of-liv/:slug", async (req, res, next) => {
  try {
    const collection = await getCollection(String(req.params.slug).slice(0, 80));
    if (!collection) {
      res.status(404).json({ message: "This collection isn't published yet." });
      return;
    }
    res.json({ collection });
  } catch (error) {
    next(error);
  }
});

export default router;
