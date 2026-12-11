import Joi from "joi";
import { uuid, positiveNumber, validate } from "../../../core/utils/validation.js";

const createAuctionSchema = Joi.object({
  listingId: uuid.required(),
  startsAt: Joi.date().iso().required(),
  endsAt: Joi.date().iso().greater(Joi.ref('startsAt')).required(),
  startingPricePerKg: positiveNumber.required(),
  reservePricePerKg: Joi.number().greater(0).allow(null).optional(),
  minIncrement: positiveNumber.required(),
  extensionWindowMin: Joi.number().integer().min(0).max(120).optional(),
  extensionMinutes: Joi.number().integer().min(0).max(120).optional()
});

const placeBidSchema = Joi.object({
  pricePerKg: positiveNumber.required()
});

const auctionIdParamSchema = Joi.object({
  id: uuid.required()
});

const handleValidation = (req, res, next, validationResult) => {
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

export const validateCreateAuction = (req, res, next) => {
  const result = validate(createAuctionSchema, req.body);
  return handleValidation(req, res, next, result);
};

export const validatePlaceBid = (req, res, next) => {
  const result = validate(placeBidSchema, req.body);
  return handleValidation(req, res, next, result);
};

export const validateAuctionIdParam = (req, res, next) => {
  const result = validate(auctionIdParamSchema, { id: req.params.id });
  if (!result.isValid) {
    return res.status(400).json({
      success: false,
      message: "Invalid auction ID",
      errors: result.errors,
    });
  }
  next();
};
