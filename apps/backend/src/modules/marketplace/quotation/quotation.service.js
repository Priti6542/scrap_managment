import prisma from '../../../core/lib/prisma.js';
import { Prisma } from '@prisma/client';
import { reconcileScrapOnSale } from '../../scrap/scrap.service.js';

const notFoundError = (message = 'Quotation not found') => {
  const error = new Error(message);
  error.statusCode = 404;
  return error;
};

const forbiddenError = (message) => {
  const error = new Error(message);
  error.statusCode = 403;
  return error;
};

const assertNotTenderListing = (listing) => {
  if (!listing) {
    throw notFoundError('Listing not found');
  }
  if (listing.sellingMode === 'TENDER') {
    const error = new Error('Tender listings cannot accept standard quotations');
    error.statusCode = 400;
    throw error;
  }
};

const ALLOWED_QUOTATION_SUBMITTER_BY_SELLER = {
  INDUSTRY: 'DEALER',
  DEALER: 'BUYER',
};

export const createQuotation = async (data, userId, organisationId) => {
  // Validate that the listing exists and is active
  const listing = await prisma.listing.findUnique({
    where: { id: data.listingId },
    include: {
      scrapRecord: {
        include: {
          owner: { select: { id: true, businessType: true } }
        }
      }
    }
  });

  if (!listing) {
    throw notFoundError('Listing not found');
  }

  if (listing.status !== 'PUBLISHED') {
    throw new Error('Can only submit quotations for PUBLISHED listings');
  }

  assertNotTenderListing(listing);

  if (listing.scrapRecord.ownerId === organisationId) {
    throw forbiddenError('Cannot submit a quotation on your own listing');
  }

  const buyerOrganisation = await prisma.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true, businessType: true }
  });

  if (!buyerOrganisation) {
    throw forbiddenError('User organisation not found');
  }

  const sellerBusinessType = listing.scrapRecord.owner?.businessType;
  const requiredBuyerType = ALLOWED_QUOTATION_SUBMITTER_BY_SELLER[sellerBusinessType];
  if (!requiredBuyerType) {
    throw forbiddenError('Quotations are not permitted for BUYER-owned listings');
  }

  if (buyerOrganisation.businessType !== requiredBuyerType) {
    throw forbiddenError(
      `Only ${requiredBuyerType} organisations can submit quotations on ${sellerBusinessType} listings`
    );
  }

  // Use Decimal for exact financial arithmetic (avoids floating-point drift)
  const totalValue = new Prisma.Decimal(data.pricePerKg).mul(
    new Prisma.Decimal(data.quantityKg)
  );

  return await prisma.quotation.create({
    data: {
      listingId: data.listingId,
      buyerId: organisationId,
      pricePerKg: data.pricePerKg,
      quantityKg: data.quantityKg,
      totalValue,
      paymentTerms: data.paymentTerms,
      note: data.note,
      isSealed: data.isSealed || false,
      validUntil: data.validUntil,
      status: 'SUBMITTED',
      submittedByUserId: userId
    }
  });
};

const QUOTATION_INCLUDE = {
  listing: {
    include: {
      scrapRecord: {
        include: {
          category: { select: { id: true, name: true } },
          owner: {
            select: {
              id: true,
              companyName: true,
              businessType: true,
              city: true,
              state: true
            }
          }
        }
      }
    }
  },
  buyer: {
    select: { companyName: true, contactName: true, contactPhone: true, businessType: true }
  }
};

export const getQuotations = async (filters = {}, organisationId, role) => {
  if (!organisationId) {
    throw forbiddenError('User must belong to an organisation');
  }

  const where = {};

  if (role === 'INDUSTRY') {
    where.listing = {
      scrapRecord: { ownerId: organisationId }
    };
    where.buyer = { businessType: 'DEALER' };
  } else if (role === 'DEALER') {
    if (filters.scope === 'received') {
      where.listing = {
        scrapRecord: { ownerId: organisationId }
      };
      where.buyer = { businessType: 'BUYER' };
    } else {
      where.buyerId = organisationId;
    }
  } else {
    where.buyerId = organisationId;
  }

  if (filters.listingId) {
    where.listingId = filters.listingId;
  }
  if (filters.status) {
    where.status = filters.status;
  }

  return await prisma.quotation.findMany({
    where,
    include: QUOTATION_INCLUDE,
    orderBy: { createdAt: 'desc' }
  });
};

export const getQuotationById = async (id, organisationId, role) => {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: QUOTATION_INCLUDE
  });

  if (!quotation) {
    throw notFoundError();
  }

  // Auth check: either they submitted it (buyer), or they own the listing (industry)
  const isOwner = quotation.buyerId === organisationId;
  const isListingOwner = quotation.listing.scrapRecord.ownerId === organisationId;

  if (!isOwner && !isListingOwner) {
    throw forbiddenError('Unauthorized to view this quotation');
  }

  return quotation;
};

// Accept quotation (Industry / Dealer listing owner action)
export const acceptQuotation = async (id, organisationId, userId = null) => {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: { listing: { include: { scrapRecord: true } } }
  });

  if (!quotation) throw notFoundError();
  if (!quotation.listing) throw notFoundError('Listing not found');

  if (quotation.listing.scrapRecord?.ownerId !== organisationId) {
    throw forbiddenError('Unauthorized to accept this quotation');
  }

  assertNotTenderListing(quotation.listing);

  if (quotation.status !== 'SUBMITTED') {
    throw new Error('Quotation is not in SUBMITTED state');
  }

  if (quotation.listing.status !== 'PUBLISHED') {
    throw new Error('Can only accept quotations for PUBLISHED listings');
  }

  if (quotation.validUntil && new Date(quotation.validUntil) < new Date()) {
    await prisma.quotation.updateMany({
      where: { id, status: 'SUBMITTED' },
      data: { status: 'EXPIRED' }
    });
    throw new Error('Quotation has expired and cannot be accepted');
  }

  const acceptedQty = new Prisma.Decimal(quotation.quantityKg);
  const acceptedPrice = new Prisma.Decimal(quotation.pricePerKg);
  const listingQty = new Prisma.Decimal(quotation.listing.quantityKg);

  if (acceptedQty.lessThanOrEqualTo(0) || acceptedPrice.lessThanOrEqualTo(0)) {
    throw new Error('Quotation quantity and price must be greater than 0');
  }

  if (acceptedQty.greaterThan(listingQty)) {
    throw new Error('Quotation quantity exceeds listing quantity');
  }

  return await prisma.$transaction(async (tx) => {
    // Atomically accept only if still SUBMITTED, closing the race window
    const accepted = await tx.quotation.updateMany({
      where: { id, status: 'SUBMITTED' },
      data: { status: 'ACCEPTED' }
    });

    if (accepted.count === 0) {
      throw new Error('Quotation is not in SUBMITTED state');
    }

    // Atomically transition listing only if still PUBLISHED
    const closedListing = await tx.listing.updateMany({
      where: { id: quotation.listingId, status: 'PUBLISHED' },
      data: { status: 'OFFER_ACCEPTED', closedAt: new Date() }
    });

    if (closedListing.count === 0) {
      throw new Error('Listing is no longer open for quotation acceptance');
    }

    const existingSale = await tx.sale.findFirst({
      where: {
        OR: [
          { listingId: quotation.listingId },
          { quotationId: quotation.id }
        ]
      }
    });

    if (existingSale) {
      throw new Error('Sale already exists for this listing or quotation');
    }

    // Reconcile ScrapRecord inventory ledger atomically before creating the Sale
    const { sellerType } = await reconcileScrapOnSale(
      tx,
      quotation.listing.scrapRecordId,
      listingQty,
      acceptedQty
    );

    // Reject sibling quotations on the same listing so only one can ever be accepted
    await tx.quotation.updateMany({
      where: {
        listingId: quotation.listingId,
        id: { not: id },
        status: 'SUBMITTED'
      },
      data: { status: 'REJECTED' }
    });

    const totalValue = acceptedPrice.mul(acceptedQty);

    await tx.sale.create({
      data: {
        listingId: quotation.listingId,
        quotationId: quotation.id,
        sellerId: organisationId,
        buyerId: quotation.buyerId,
        sellerType,
        quantityKg: acceptedQty,
        pricePerKg: acceptedPrice,
        totalValue,
        status: 'ACCEPTED',
        acceptedByUserId: userId || null
      }
    });

    return tx.quotation.findUnique({
      where: { id },
      include: { sale: true }
    });
  });
};

// Reject quotation (Industry action)
export const rejectQuotation = async (id, organisationId) => {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: { listing: { include: { scrapRecord: true } } }
  });

  if (!quotation) throw notFoundError();
  if (!quotation.listing) throw notFoundError('Listing not found');

  if (quotation.listing.scrapRecord?.ownerId !== organisationId) {
    throw forbiddenError('Unauthorized to reject this quotation');
  }

  assertNotTenderListing(quotation.listing);

  const result = await prisma.quotation.updateMany({
    where: { id, status: 'SUBMITTED' },
    data: { status: 'REJECTED' }
  });

  if (result.count === 0) {
    throw new Error('Can only reject SUBMITTED quotations');
  }

  return prisma.quotation.findUnique({ where: { id } });
};

// Withdraw quotation (Buyer action)
export const withdrawQuotation = async (id, organisationId) => {
  const quotation = await prisma.quotation.findUnique({
    where: { id },
    include: { listing: true }
  });

  if (!quotation) throw notFoundError();

  if (quotation.buyerId !== organisationId) {
    throw forbiddenError('Unauthorized to withdraw this quotation');
  }

  assertNotTenderListing(quotation.listing);

  const result = await prisma.quotation.updateMany({
    where: { id, status: 'SUBMITTED' },
    data: { status: 'WITHDRAWN' }
  });

  if (result.count === 0) {
    throw new Error('Can only withdraw SUBMITTED quotations');
  }

  return prisma.quotation.findUnique({ where: { id } });
};
