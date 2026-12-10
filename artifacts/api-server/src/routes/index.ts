import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import playersRouter from "./players";
import laddersRouter from "./ladders";
import seasonsRouter from "./seasons";
import teamsRouter from "./teams";
import invitationsRouter from "./invitations";
import ladderRouter from "./ladder";
import challengesRouter from "./challenges";
import availabilityRouter from "./availability";
import matchesRouter from "./matches";
import notificationsRouter from "./notifications";
import adminRouter from "./admin";
import clubsRouter from "./clubs";
import sessionLaddersRouter from "./sessionLadders";
import mlpEventsRouter from "./mlpEvents";
import myEventsRouter from "./myEvents";
import cronRouter from "./cron";
import { syncClubMembers } from "../lib/clubMembers";

const router: IRouter = Router();

// After any successful sign-up, team change or login, make sure event participants are club members.
const JOINS = /^\/(auth\/(register|login)|mlp-|session-ladders|ladders|invitations|teams)/;
router.use((req, res, next) => {
  if (req.method !== "GET" && JOINS.test(req.path)) {
    res.on("finish", () => { if (res.statusCode < 400) syncClubMembers().catch(() => {}); });
  }
  next();
});

router.use(healthRouter);
router.use(authRouter);
router.use(playersRouter);
router.use(laddersRouter);
router.use(seasonsRouter);
router.use(teamsRouter);
router.use(invitationsRouter);
router.use(ladderRouter);
router.use(challengesRouter);
router.use(availabilityRouter);
router.use(matchesRouter);
router.use(notificationsRouter);
router.use(adminRouter);
router.use(clubsRouter);
router.use(sessionLaddersRouter);
router.use(mlpEventsRouter);
router.use(myEventsRouter);
router.use(cronRouter);

export default router;
