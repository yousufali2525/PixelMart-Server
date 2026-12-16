import { Router } from "express";
import { recommend } from "./controller";

const router = Router();

router.post("/recommend", recommend);

export default router;