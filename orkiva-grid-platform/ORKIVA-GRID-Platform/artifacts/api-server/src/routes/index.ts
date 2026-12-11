import { Router, type IRouter } from "express";
import healthRouter from "./health";
import gridRouter from "./grid";
import screenosRouter from "./screenos";
import authRouter from "./auth";
import publicRouter from "./public";
import aiRouter from "./ai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(publicRouter);
router.use(gridRouter);
router.use(screenosRouter);
router.use(aiRouter);

export default router;
