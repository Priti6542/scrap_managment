import express from "express";
import * as tenderController from "./tender.controller.js";
import {
  validateCreateTender,
  validateSubmitOffer,
  validateEvaluateSubmission,
  validateAwardTender,
  validateTenderIdParam,
  validateEvaluateParams,
} from "./tender.validation.js";
import requireAuth from "../../../core/middlewares/auth.middleware.js";
import { allowRoles } from "../../../core/middlewares/role.middleware.js";

const router = express.Router();

router.use(requireAuth);

// Must be registered before /:id
router.get("/my-submissions", allowRoles("DEALER"), tenderController.getMySubmissions);

// List and inspect tenders (role-scoped privacy in service)
router.get("/", allowRoles("INDUSTRY", "DEALER", "SUPER_ADMIN"), tenderController.getTenders);
router.get(
  "/:id",
  allowRoles("INDUSTRY", "DEALER", "SUPER_ADMIN"),
  validateTenderIdParam,
  tenderController.getTenderById
);

// Industry tender lifecycle
router.post("/", allowRoles("INDUSTRY"), validateCreateTender, tenderController.createTender);
router.patch("/:id/publish", allowRoles("INDUSTRY"), validateTenderIdParam, tenderController.publishTender);
router.patch("/:id/start", allowRoles("INDUSTRY"), validateTenderIdParam, tenderController.startTender);
router.patch("/:id/close", allowRoles("INDUSTRY"), validateTenderIdParam, tenderController.closeTender);
router.patch("/:id/cancel", allowRoles("INDUSTRY"), validateTenderIdParam, tenderController.cancelTender);
router.patch(
  "/:id/submissions/:submissionId/evaluate",
  allowRoles("INDUSTRY"),
  validateEvaluateParams,
  validateEvaluateSubmission,
  tenderController.evaluateSubmission
);
router.post(
  "/:id/award",
  allowRoles("INDUSTRY"),
  validateTenderIdParam,
  validateAwardTender,
  tenderController.awardTender
);

// Dealer sealed offer submission
router.post(
  "/:id/submissions",
  allowRoles("DEALER"),
  validateTenderIdParam,
  validateSubmitOffer,
  tenderController.submitOffer
);

export default router;
