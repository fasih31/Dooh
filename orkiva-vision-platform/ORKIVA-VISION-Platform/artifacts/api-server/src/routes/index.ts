import { Router, type IRouter } from "express";
import healthRouter from "./health";
import gridRouter from "./grid";
import screenosRouter from "./screenos";
import authRouter from "./auth";
import accountsRouter from "./accounts";
import publicRouter from "./public";
import aiRouter from "./ai";
import guardrailsRouter from "./guardrails";
import governanceRouter from "./governance";
import marketplaceRouter from "./marketplace";
import workflowsRouter from "./workflows";
import customersRouter from "./customers";
import emailAdminRouter from "./email-admin";
import pricingRouter from "./pricing";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(accountsRouter);
router.use(emailAdminRouter);
router.use(publicRouter);
router.use(pricingRouter);
router.use(gridRouter);
router.use(screenosRouter);
router.use(guardrailsRouter);
router.use(aiRouter);
router.use(governanceRouter);
router.use(workflowsRouter);
router.use(customersRouter);
router.use(marketplaceRouter);

export default router;
