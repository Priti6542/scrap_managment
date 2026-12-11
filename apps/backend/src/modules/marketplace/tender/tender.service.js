import crypto from "node:crypto";
import prisma from "../../../core/lib/prisma.js";
import { Prisma } from "@prisma/client";
import { reconcileScrapOnSale } from "../../scrap/scrap.service.js";

const httpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const computeScrapStatus = (total, listed, available) => {
  if (available.equals(0) && listed.equals(0)) return "SOLD_OUT";
  if (available.equals(0) && listed.greaterThan(0)) return "FULLY_LISTED";
  if (listed.greaterThan(0)) return "PARTIALLY_LISTED";
  return "AVAILABLE";
};

const lockScrapRow = async (tx, scrapId) => {
  if (typeof tx.$queryRaw === "function") {
    await tx.$queryRaw`SELECT id FROM "ScrapRecord" WHERE id = ${scrapId} FOR UPDATE`;
  }
};

const lockTenderRow = async (tx, tenderId) => {
  if (typeof tx.$queryRaw === "function") {
    await tx.$queryRaw`SELECT id FROM "Tender" WHERE id = ${tenderId} FOR UPDATE`;
  }
};

const releaseReservedScrap = async (tx, scrapId, qtyDecimal) => {
  await lockScrapRow(tx, scrapId);
  const scrap = await tx.scrapRecord.findUnique({ where: { id: scrapId } });
  if (!scrap) {
    throw httpError("Scrap record not found", 404);
  }

  const total = new Prisma.Decimal(scrap.totalQuantityKg);
  const currentListed = new Prisma.Decimal(scrap.listedQuantityKg || 0);
  const currentSold = new Prisma.Decimal(scrap.soldQuantityKg || 0);

  const rawListed = currentListed.sub(qtyDecimal);
  const newListed = rawListed.lessThan(0) ? new Prisma.Decimal(0) : rawListed;
  const newAvailable = total.sub(newListed).sub(currentSold);

  if (newAvailable.lessThan(0)) {
    throw httpError("Invalid scrap inventory state during quantity release", 409);
  }

  const newStatus = computeScrapStatus(total, newListed, newAvailable);

  return await tx.scrapRecord.update({
    where: { id: scrap.id },
    data: {
      listedQuantityKg: newListed,
      availableQuantityKg: newAvailable,
      status: newStatus,
    },
  });
};

const CLOSED_TENDER_STATUSES = [
  "CLOSED",
  "UNDER_EVALUATION",
  "AWARDED",
  "UNSUCCESSFUL",
  "CANCELLED",
];

/**
 * Redact reserve price, competitor submissions, and internal evaluation fields based on caller role and Tender status.
 */
const sanitizeTenderForViewer = (tender, viewerOrganisationId, viewerRole) => {
  if (!tender) return tender;

  const isOwner = Boolean(viewerOrganisationId && tender.ownerId === viewerOrganisationId);
  const isAdmin = viewerRole === "SUPER_ADMIN";
  const isSealedOpen = ["DRAFT", "SCHEDULED", "OPEN"].includes(tender.status);

  const hasReservePrice =
    tender.reservePricePerKg !== null && tender.reservePricePerKg !== undefined;

  const submissionCount =
    tender._count?.submissions ??
    (Array.isArray(tender.submissions) ? tender.submissions.length : 0);

  const base = { ...tender, submissionCount };
  delete base._count;

  if (!isOwner && !isAdmin) {
    delete base.reservePricePerKg;
    base.hasReservePrice = hasReservePrice;
  }

  const allSubs = Array.isArray(tender.submissions) ? tender.submissions : [];

  if (isOwner || isAdmin) {
    if (isSealedOpen) {
      base.submissions = [];
      base.isSealed = true;
    } else {
      base.submissions = allSubs;
      base.isSealed = false;
    }
    return base;
  }

  // DEALER view: never expose other dealers' submissions or internal evaluation notes
  const ownSub = allSubs.find((s) => s.dealerId === viewerOrganisationId) || null;
  base.mySubmission = ownSub
    ? {
        id: ownSub.id,
        tenderId: ownSub.tenderId,
        dealerId: ownSub.dealerId,
        pricePerKg: ownSub.pricePerKg,
        totalValue: ownSub.totalValue,
        paymentTerms: ownSub.paymentTerms,
        note: ownSub.note,
        status: ownSub.status,
        disqualificationReason:
          ownSub.status === "DISQUALIFIED" ? ownSub.disqualificationReason : undefined,
        createdAt: ownSub.createdAt,
      }
    : null;
  base.submissions = [];
  base.isSealed = isSealedOpen;

  if (base.award) {
    const wonByViewer = Boolean(
      viewerOrganisationId && base.award.dealerId === viewerOrganisationId
    );
    base.award = {
      id: base.award.id,
      dealerId: wonByViewer ? base.award.dealerId : undefined,
      isWinner: wonByViewer,
      winnerName: base.award.dealer?.companyName || undefined,
      quantityKg: base.award.quantityKg,
      awardedAt: base.award.awardedAt,
      ...(wonByViewer
        ? {
            finalPricePerKg: base.award.finalPricePerKg,
            finalTotalValue: base.award.finalTotalValue,
            paymentTerms: base.award.paymentTerms,
            paymentStatus: base.award.paymentStatus,
            transferStatus: base.award.transferStatus,
          }
        : {}),
    };
  }

  return base;
};

export const createTender = async (data, organisationId, userId = null) => {
  const qty = new Prisma.Decimal(data.quantityKg);
  if (qty.lessThanOrEqualTo(0)) {
    throw httpError("Quantity must be greater than 0", 400);
  }

  const now = new Date();
  const closesAt = new Date(data.closesAt);
  if (Number.isNaN(closesAt.getTime()) || closesAt <= now) {
    throw httpError("Closing date must be a valid future timestamp", 400);
  }

  let opensAt = null;
  if (data.opensAt !== undefined && data.opensAt !== null && data.opensAt !== "") {
    opensAt = new Date(data.opensAt);
    if (Number.isNaN(opensAt.getTime())) {
      throw httpError("Invalid opening date", 400);
    }
    if (closesAt <= opensAt) {
      throw httpError("Closing date must be after opening date", 400);
    }
  }

  let reservePrice = null;
  if (
    data.reservePricePerKg !== undefined &&
    data.reservePricePerKg !== null &&
    data.reservePricePerKg !== ""
  ) {
    reservePrice = new Prisma.Decimal(data.reservePricePerKg);
    if (reservePrice.lessThanOrEqualTo(0)) {
      throw httpError("Reserve price must be greater than 0", 400);
    }
  }

  const ref = `TND-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  return await prisma.$transaction(async (tx) => {
    await lockScrapRow(tx, data.scrapRecordId);

    const scrap = await tx.scrapRecord.findUnique({
      where: { id: data.scrapRecordId },
    });

    if (!scrap) {
      throw httpError("Scrap record not found", 404);
    }

    if (scrap.ownerId !== organisationId) {
      throw httpError("Unauthorized to create tender for this scrap record", 403);
    }

    const available = new Prisma.Decimal(scrap.availableQuantityKg || 0);
    if (scrap.status === "SOLD_OUT" || available.lessThanOrEqualTo(0)) {
      throw httpError("Scrap record is not available for tender creation", 400);
    }

    if (qty.greaterThan(available)) {
      throw httpError(
        `Requested quantity cannot exceed available scrap quantity (${available.toString()} kg)`,
        400
      );
    }

    const total = new Prisma.Decimal(scrap.totalQuantityKg);
    const newListed = new Prisma.Decimal(scrap.listedQuantityKg || 0).add(qty);
    const newAvailable = available.sub(qty);
    const newStatus = computeScrapStatus(total, newListed, newAvailable);

    await tx.scrapRecord.update({
      where: { id: scrap.id },
      data: {
        listedQuantityKg: newListed,
        availableQuantityKg: newAvailable,
        status: newStatus,
      },
    });

    return await tx.tender.create({
      data: {
        ref,
        ownerId: organisationId,
        scrapRecordId: scrap.id,
        title: data.title,
        description: data.description || null,
        terms: data.terms || null,
        quantityKg: qty,
        reservePricePerKg: reservePrice,
        locationLabel: data.locationLabel || scrap.locationLabel || null,
        opensAt,
        closesAt,
        status: "DRAFT",
        createdByUserId: userId || null,
      },
      include: {
        scrapRecord: { include: { category: true } },
        owner: { select: { id: true, companyName: true } },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export const publishTender = async (id, organisationId) => {
  const now = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, id);

    const tender = await tx.tender.findUnique({ where: { id } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to publish this tender", 403);
    }

    if (tender.status !== "DRAFT") {
      throw httpError("Only DRAFT tenders can be published", 409);
    }

    if (new Date(tender.closesAt) <= now) {
      throw httpError("Cannot publish tender after its closing date", 400);
    }

    const nextStatus =
      tender.opensAt && new Date(tender.opensAt) > now ? "SCHEDULED" : "OPEN";

    return await tx.tender.update({
      where: { id },
      data: {
        status: nextStatus,
        publishedAt: now,
      },
      include: {
        scrapRecord: { include: { category: true } },
        owner: { select: { id: true, companyName: true } },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export const startTender = async (id, organisationId) => {
  const now = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, id);

    const tender = await tx.tender.findUnique({ where: { id } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to start this tender", 403);
    }

    if (tender.status !== "SCHEDULED") {
      throw httpError("Only SCHEDULED tenders can be started", 409);
    }

    if (tender.opensAt && now < new Date(tender.opensAt)) {
      throw httpError("Tender opening time has not arrived yet", 400);
    }

    if (new Date(tender.closesAt) <= now) {
      throw httpError(
        "Tender closing deadline has already passed; cancel the tender to release reserved scrap",
        409
      );
    }

    const updated = await tx.tender.updateMany({
      where: {
        id,
        status: "SCHEDULED",
      },
      data: {
        status: "OPEN",
      },
    });
    if (updated.count === 0) {
      throw httpError("Tender is no longer in SCHEDULED state", 409);
    }

    return await tx.tender.findUnique({
      where: { id },
      include: {
        scrapRecord: { include: { category: true } },
        owner: { select: { id: true, companyName: true } },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export const getTenders = async (filters = {}) => {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const skip = (page - 1) * limit;

  const where = {};

  if (filters.status) {
    const statuses = String(filters.status)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
  }

  if (filters.search) {
    const q = String(filters.search).trim();
    if (q) {
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { ref: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { locationLabel: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  const viewerOrg = filters.viewerOrganisationId;
  const viewerRole = filters.viewerRole;

  if (filters.mine) {
    if (!viewerOrg) {
      throw httpError("User must belong to an organisation", 403);
    }
    where.ownerId = viewerOrg;
  } else if (viewerRole === "DEALER") {
    if (filters.status === "DRAFT") {
      return {
        tenders: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      };
    }
    if (!where.status) {
      where.status = { notIn: ["DRAFT", "CANCELLED"] };
    } else if (typeof where.status === "object" && where.status.in) {
      where.status.in = where.status.in.filter((s) => s !== "DRAFT");
      if (where.status.in.length === 0) {
        return {
          tenders: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        };
      }
    }
  } else if (viewerRole !== "SUPER_ADMIN") {
    if (filters.status === "DRAFT") {
      where.ownerId = viewerOrg || "__none__";
    } else {
      const visibilityClause = viewerOrg
        ? [{ ownerId: viewerOrg }, { status: { not: "DRAFT" } }]
        : [{ status: { not: "DRAFT" } }];
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: visibilityClause }];
        delete where.OR;
      } else {
        where.OR = visibilityClause;
      }
    }
  }

  const includeSubmissions =
    viewerRole === "DEALER" && viewerOrg
      ? { where: { dealerId: viewerOrg } }
      : false;

  const [rows, total] = await prisma.$transaction([
    prisma.tender.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        scrapRecord: { include: { category: true } },
        owner: { select: { id: true, companyName: true } },
        award: {
          include: {
            dealer: { select: { id: true, companyName: true } },
          },
        },
        _count: { select: { submissions: true } },
        ...(includeSubmissions ? { submissions: includeSubmissions } : {}),
      },
    }),
    prisma.tender.count({ where }),
  ]);

  return {
    tenders: rows.map((t) => sanitizeTenderForViewer(t, viewerOrg, viewerRole)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getTenderById = async (id, viewerOrganisationId, viewerRole) => {
  const tender = await prisma.tender.findUnique({
    where: { id },
    include: {
      scrapRecord: { include: { category: true } },
      owner: { select: { id: true, companyName: true } },
      award: {
        include: {
          dealer: { select: { id: true, companyName: true } },
        },
      },
      _count: { select: { submissions: true } },
      submissions: {
        orderBy: { createdAt: "desc" },
        include: {
          dealer: { select: { id: true, companyName: true, city: true, state: true } },
        },
      },
    },
  });

  if (!tender) {
    throw httpError("Tender not found", 404);
  }

  if (
    tender.status === "DRAFT" &&
    viewerRole !== "SUPER_ADMIN" &&
    tender.ownerId !== viewerOrganisationId
  ) {
    throw httpError("You do not have permission to view this draft tender", 403);
  }

  return sanitizeTenderForViewer(tender, viewerOrganisationId, viewerRole);
};

export const submitOffer = async (tenderId, data, userId, organisationId) => {
  const pricePerKg = new Prisma.Decimal(data.pricePerKg);
  if (pricePerKg.lessThanOrEqualTo(0)) {
    throw httpError("Offer price per kg must be greater than 0", 400);
  }

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, tenderId);

    const tender = await tx.tender.findUnique({ where: { id: tenderId } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId === organisationId) {
      throw httpError("Tender owner cannot submit an offer on their own tender", 403);
    }

    if (tender.status !== "OPEN") {
      throw httpError("Tender is not currently OPEN for submissions", 409);
    }

    const now = new Date();
    if (tender.opensAt && now < new Date(tender.opensAt)) {
      throw httpError("Tender submission window has not opened yet", 400);
    }

    if (now > new Date(tender.closesAt)) {
      throw httpError("Tender submission deadline has passed", 400);
    }

    const existing = await tx.tenderSubmission.findUnique({
      where: {
        tenderId_dealerId: {
          tenderId,
          dealerId: organisationId,
        },
      },
    });

    if (existing) {
      throw httpError(
        "Your organisation has already submitted an offer for this tender",
        409
      );
    }

    const totalValue = pricePerKg.mul(new Prisma.Decimal(tender.quantityKg));

    try {
      return await tx.tenderSubmission.create({
        data: {
          tenderId,
          dealerId: organisationId,
          pricePerKg,
          totalValue,
          note: data.note || null,
          paymentTerms: data.paymentTerms || null,
          status: "SUBMITTED",
          submittedByUserId: userId || null,
        },
        select: {
          id: true,
          tenderId: true,
          dealerId: true,
          pricePerKg: true,
          totalValue: true,
          paymentTerms: true,
          note: true,
          status: true,
          createdAt: true,
        },
      });
    } catch (err) {
      if (err?.code === "P2002") {
        throw httpError(
          "Your organisation has already submitted an offer for this tender",
          409
        );
      }
      throw err;
    }
  });
};

export const getMySubmissions = async (organisationId) => {
  if (!organisationId) {
    throw httpError("User must belong to an organisation", 403);
  }

  const submissions = await prisma.tenderSubmission.findMany({
    where: { dealerId: organisationId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      tenderId: true,
      dealerId: true,
      pricePerKg: true,
      totalValue: true,
      note: true,
      paymentTerms: true,
      status: true,
      disqualificationReason: true,
      createdAt: true,
      tender: {
        select: {
          id: true,
          ref: true,
          title: true,
          quantityKg: true,
          locationLabel: true,
          opensAt: true,
          closesAt: true,
          status: true,
          closedAt: true,
          owner: { select: { companyName: true } },
          scrapRecord: {
            select: {
              description: true,
              category: { select: { id: true, name: true } },
            },
          },
          award: {
            select: {
              id: true,
              dealerId: true,
              quantityKg: true,
              awardedAt: true,
              finalPricePerKg: true,
              finalTotalValue: true,
            },
          },
        },
      },
    },
  });

  return submissions.map((s) => {
    const isOwnWin = s.tender?.award?.dealerId === organisationId;
    return {
      ...s,
      disqualificationReason:
        s.status === "DISQUALIFIED" ? s.disqualificationReason : undefined,
      tender: s.tender
        ? {
            ...s.tender,
            award: s.tender.award
              ? {
                  id: s.tender.award.id,
                  isWinner: isOwnWin,
                  awardedAt: s.tender.award.awardedAt,
                  quantityKg: s.tender.award.quantityKg,
                  ...(isOwnWin
                    ? {
                        finalPricePerKg: s.tender.award.finalPricePerKg,
                        finalTotalValue: s.tender.award.finalTotalValue,
                      }
                    : {}),
                }
              : null,
          }
        : null,
    };
  });
};

export const closeTender = async (id, organisationId) => {
  const closedAt = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, id);

    const tender = await tx.tender.findUnique({ where: { id } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to close this tender", 403);
    }

    if (tender.status !== "OPEN") {
      throw httpError("Only OPEN tenders can be closed", 409);
    }

    const submissionCount = await tx.tenderSubmission.count({
      where: { tenderId: id },
    });

    if (submissionCount === 0) {
      const updated = await tx.tender.updateMany({
        where: { id, status: "OPEN" },
        data: {
          status: "UNSUCCESSFUL",
          closedAt,
        },
      });
      if (updated.count === 0) {
        throw httpError("Tender is no longer OPEN", 409);
      }

      await releaseReservedScrap(
        tx,
        tender.scrapRecordId,
        new Prisma.Decimal(tender.quantityKg)
      );

      return await tx.tender.findUnique({
        where: { id },
        include: {
          scrapRecord: { include: { category: true } },
          _count: { select: { submissions: true } },
        },
      });
    }

    const updated = await tx.tender.updateMany({
      where: { id, status: "OPEN" },
      data: {
        status: "UNDER_EVALUATION",
        closedAt,
        evaluationStartedAt: closedAt,
      },
    });
    if (updated.count === 0) {
      throw httpError("Tender is no longer OPEN", 409);
    }

    return await tx.tender.findUnique({
      where: { id },
      include: {
        scrapRecord: { include: { category: true } },
        submissions: {
          orderBy: { createdAt: "desc" },
          include: { dealer: { select: { id: true, companyName: true, city: true, state: true } } },
        },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export const evaluateSubmission = async (tenderId, submissionId, data, organisationId) => {
  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, tenderId);

    const tender = await tx.tender.findUnique({ where: { id: tenderId } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to evaluate submissions for this tender", 403);
    }

    if (!["CLOSED", "UNDER_EVALUATION"].includes(tender.status)) {
      throw httpError("Tender is not in a closed/evaluation state", 409);
    }

    const existingAward = await tx.tenderAward.findUnique({
      where: { tenderId },
    });
    if (existingAward) {
      throw httpError("Tender has already been awarded", 409);
    }

    const submission = await tx.tenderSubmission.findUnique({
      where: { id: submissionId },
    });
    if (!submission) {
      throw httpError("Submission not found", 404);
    }

    if (submission.tenderId !== tenderId) {
      throw httpError("Submission does not belong to this tender", 400);
    }

    if (["SELECTED", "NOT_SELECTED"].includes(submission.status)) {
      throw httpError("Cannot re-evaluate a finalized submission", 409);
    }

    if (
      data.status === "DISQUALIFIED" &&
      (!data.disqualificationReason || !String(data.disqualificationReason).trim())
    ) {
      throw httpError("Disqualification reason is required when disqualifying a submission", 400);
    }

    if (tender.status === "CLOSED") {
      await tx.tender.update({
        where: { id: tenderId },
        data: { status: "UNDER_EVALUATION", evaluationStartedAt: new Date() },
      });
    }

    return await tx.tenderSubmission.update({
      where: { id: submissionId },
      data: {
        status: data.status,
        disqualificationReason:
          data.status === "DISQUALIFIED"
            ? String(data.disqualificationReason).trim()
            : null,
        evaluationNote:
          data.evaluationNote !== undefined
            ? data.evaluationNote || null
            : submission.evaluationNote,
      },
      include: {
        dealer: { select: { id: true, companyName: true, city: true, state: true } },
      },
    });
  });
};

export const awardTender = async (tenderId, data, organisationId, userId = null) => {
  const awardedAt = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, tenderId);

    const tender = await tx.tender.findUnique({ where: { id: tenderId } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to award this tender", 403);
    }

    if (!["CLOSED", "UNDER_EVALUATION"].includes(tender.status)) {
      throw httpError("Tender must be closed or under evaluation before awarding", 409);
    }

    const existingAward = await tx.tenderAward.findUnique({
      where: { tenderId },
    });
    if (existingAward) {
      throw httpError("Tender has already been awarded", 409);
    }

    const submission = await tx.tenderSubmission.findUnique({
      where: { id: data.submissionId },
    });
    if (!submission) {
      throw httpError("Selected submission not found", 404);
    }

    if (submission.tenderId !== tenderId) {
      throw httpError("Selected submission does not belong to this tender", 400);
    }

    if (submission.status === "DISQUALIFIED") {
      throw httpError("Disqualified submission cannot be awarded", 400);
    }

    if (["SUBMITTED", "UNDER_REVIEW"].includes(submission.status)) {
      throw httpError(
        "Selected submission must be evaluated and marked ELIGIBLE before awarding",
        400
      );
    }

    if (submission.status !== "ELIGIBLE") {
      throw httpError("Selected submission is not eligible for award", 409);
    }

    const finalPrice = new Prisma.Decimal(submission.pricePerKg);
    if (
      tender.reservePricePerKg !== null &&
      tender.reservePricePerKg !== undefined &&
      finalPrice.lessThan(new Prisma.Decimal(tender.reservePricePerKg))
    ) {
      throw httpError("Selected offer does not meet the configured reserve price", 400);
    }

    const qty = new Prisma.Decimal(tender.quantityKg);
    const finalTotal = finalPrice.mul(qty);

    const transitioned = await tx.tender.updateMany({
      where: {
        id: tenderId,
        status: { in: ["CLOSED", "UNDER_EVALUATION"] },
      },
      data: {
        status: "AWARDED",
      },
    });
    if (transitioned.count === 0) {
      throw httpError("Tender is no longer eligible for awarding", 409);
    }

    await lockScrapRow(tx, tender.scrapRecordId);
    await reconcileScrapOnSale(tx, tender.scrapRecordId, qty, qty);

    await tx.tenderSubmission.update({
      where: { id: submission.id },
      data: { status: "SELECTED" },
    });

    await tx.tenderSubmission.updateMany({
      where: {
        tenderId,
        id: { not: submission.id },
        status: { in: ["SUBMITTED", "UNDER_REVIEW", "ELIGIBLE"] },
      },
      data: { status: "NOT_SELECTED" },
    });

    await tx.tenderAward.create({
      data: {
        tenderId,
        submissionId: submission.id,
        dealerId: submission.dealerId,
        finalPricePerKg: finalPrice,
        finalTotalValue: finalTotal,
        quantityKg: qty,
        selectionReason: String(data.selectionReason).trim(),
        awardedByUserId: userId || null,
        awardedAt,
        paymentTerms: submission.paymentTerms || null,
      },
    });

    return await tx.tender.findUnique({
      where: { id: tenderId },
      include: {
        scrapRecord: { include: { category: true } },
        award: {
          include: { dealer: { select: { id: true, companyName: true } } },
        },
        submissions: {
          orderBy: { createdAt: "desc" },
          include: { dealer: { select: { id: true, companyName: true, city: true, state: true } } },
        },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export const cancelTender = async (id, organisationId) => {
  const cancelledAt = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockTenderRow(tx, id);

    const tender = await tx.tender.findUnique({ where: { id } });
    if (!tender) {
      throw httpError("Tender not found", 404);
    }

    if (tender.ownerId !== organisationId) {
      throw httpError("Unauthorized to cancel this tender", 403);
    }

    if (tender.status === "AWARDED") {
      throw httpError("Awarded tender cannot be cancelled", 409);
    }

    if (["CANCELLED", "UNSUCCESSFUL"].includes(tender.status)) {
      throw httpError("Tender is already cancelled or closed as unsuccessful", 409);
    }

    const existingAward = await tx.tenderAward.findUnique({
      where: { tenderId: id },
    });
    if (existingAward) {
      throw httpError("Awarded tender cannot be cancelled", 409);
    }

    const updated = await tx.tender.updateMany({
      where: {
        id,
        status: { in: ["DRAFT", "SCHEDULED", "OPEN", "CLOSED", "UNDER_EVALUATION"] },
      },
      data: {
        status: "CANCELLED",
        cancelledAt,
      },
    });
    if (updated.count === 0) {
      throw httpError("Tender cannot be cancelled in its current state", 409);
    }

    await releaseReservedScrap(
      tx,
      tender.scrapRecordId,
      new Prisma.Decimal(tender.quantityKg)
    );

    await tx.tenderSubmission.updateMany({
      where: {
        tenderId: id,
        status: { in: ["SUBMITTED", "UNDER_REVIEW", "ELIGIBLE"] },
      },
      data: { status: "NOT_SELECTED" },
    });

    return await tx.tender.findUnique({
      where: { id },
      include: {
        scrapRecord: { include: { category: true } },
        _count: { select: { submissions: true } },
      },
    });
  });
};

export { CLOSED_TENDER_STATUSES };
