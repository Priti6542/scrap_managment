import * as tenderService from "./tender.service.js";

export const createTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    const userId = req.user?.id || req.user?.userId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.createTender(req.body, organisationId, userId);
    return res.status(201).json({
      success: true,
      data: tender,
      message: "Tender created successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const publishTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.publishTender(req.params.id, organisationId);
    return res.status(200).json({
      success: true,
      data: tender,
      message: "Tender published successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const startTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.startTender(req.params.id, organisationId);
    return res.status(200).json({
      success: true,
      data: tender,
      message: "Tender started successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const getTenders = async (req, res, next) => {
  try {
    const mine = req.query.mine === "true";
    if (mine && !req.user?.organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const result = await tenderService.getTenders({
      status: req.query.status,
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
      mine,
      viewerOrganisationId: req.user?.organisationId,
      viewerRole: req.user?.role,
    });

    return res.status(200).json({
      success: true,
      data: result.tenders,
      pagination: result.pagination,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const getTenderById = async (req, res, next) => {
  try {
    const tender = await tenderService.getTenderById(
      req.params.id,
      req.user?.organisationId,
      req.user?.role
    );
    return res.status(200).json({ success: true, data: tender });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const submitOffer = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    const userId = req.user?.id || req.user?.userId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const submission = await tenderService.submitOffer(
      req.params.id,
      req.body,
      userId,
      organisationId
    );
    return res.status(201).json({
      success: true,
      data: submission,
      message: "Tender offer submitted successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const getMySubmissions = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const submissions = await tenderService.getMySubmissions(organisationId);
    return res.status(200).json({ success: true, data: submissions });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const closeTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.closeTender(req.params.id, organisationId);
    return res.status(200).json({
      success: true,
      data: tender,
      message: "Tender closed successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const evaluateSubmission = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const submission = await tenderService.evaluateSubmission(
      req.params.id,
      req.params.submissionId,
      req.body,
      organisationId
    );
    return res.status(200).json({
      success: true,
      data: submission,
      message: "Submission evaluated successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const awardTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    const userId = req.user?.id || req.user?.userId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.awardTender(
      req.params.id,
      req.body,
      organisationId,
      userId
    );
    return res.status(200).json({
      success: true,
      data: tender,
      message: "Tender awarded successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const cancelTender = async (req, res, next) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) {
      return res.status(403).json({ success: false, message: "User must belong to an organisation" });
    }

    const tender = await tenderService.cancelTender(req.params.id, organisationId);
    return res.status(200).json({
      success: true,
      data: tender,
      message: "Tender cancelled successfully",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return next(error);
  }
};
