import Joi from "joi";
import { uuid, positiveNumber, requiredString, optionalString, validate } from "../../../core/utils/validation.js";

const PAYMENT_TERMS = ["ADVANCE", "ON_PICKUP", "DAYS_15", "DAYS_30", "DAYS_45"];

const createTenderSchema = Joi.object({
  scrapRecordId: uuid.required(),
  title: requiredString.min(3).max(200),
  quantityKg: positiveNumber.required(),
  description: optionalString.max(2000),
  terms: optionalString.max(4000),
  reservePricePerKg: Joi.number().greater(0).allow(null, "").optional(),
  locationLabel: optionalString.max(255),
  opensAt: Joi.date().iso().allow(null, "").optional(),
  closesAt: Joi.date().iso().required(),
});

const submitOfferSchema = Joi.object({
  pricePerKg: positiveNumber.required(),
  note: optionalString.max(2000),
  paymentTerms: Joi.string()
    .valid(...PAYMENT_TERMS)
    .allow(null, "")
    .optional(),
});

const evaluateSubmissionSchema = Joi.object({
  status: Joi.string()
    .valid("UNDER_REVIEW", "ELIGIBLE", "DISQUALIFIED")
    .required(),
  disqualificationReason: optionalString.max(1000),
  evaluationNote: optionalString.max(1000),
});

const awardTenderSchema = Joi.object({
  submissionId: uuid.required(),
  selectionReason: requiredString.min(3).max(1000),
});

const tenderIdParamSchema = Joi.object({
  id: uuid.required(),
});

const evaluateParamSchema = Joi.object({
  id: uuid.required(),
  submissionId: uuid.required(),
});

const handleBodyValidation = (req, res, next, validationResult) => {
  if (!validationResult.isValid) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: validationResult.errors,
    });
  }
  req.body = validationResult.value;
  next();
};

export const validateCreateTender = (req, res, next) => {
  const result = validate(createTenderSchema, req.body);
  return handleBodyValidation(req, res, next, result);
};

export const validateSubmitOffer = (req, res, next) => {
  const result = validate(submitOfferSchema, req.body);
  return handleBodyValidation(req, res, next, result);
};

export const validateEvaluateSubmission = (req, res, next) => {
  const result = validate(evaluateSubmissionSchema, req.body);
  return handleBodyValidation(req, res, next, result);
};

export const validateAwardTender = (req, res, next) => {
  const result = validate(awardTenderSchema, req.body);
  return handleBodyValidation(req, res, next, result);
};

export const validateTenderIdParam = (req, res, next) => {
  const result = validate(tenderIdParamSchema, { id: req.params.id });
  if (!result.isValid) {
    return res.status(400).json({
      success: false,
      message: "Invalid tender ID",
      errors: result.errors,
    });
  }
  next();
};

export const validateEvaluateParams = (req, res, next) => {
  const result = validate(evaluateParamSchema, {
    id: req.params.id,
    submissionId: req.params.submissionId,
  });
  if (!result.isValid) {
    return res.status(400).json({
      success: false,
      message: "Invalid tender or submission ID",
      errors: result.errors,
    });
  }
  next();
};
