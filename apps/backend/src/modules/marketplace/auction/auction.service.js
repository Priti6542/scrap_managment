import prisma from '../../../core/lib/prisma.js';
import { Prisma } from '@prisma/client';
import { reconcileScrapOnSale } from '../../scrap/scrap.service.js';

const httpError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/** Acquire PostgreSQL row-level lock inside interactive transaction when supported. */
const lockAuctionRow = async (tx, auctionId) => {
  if (typeof tx.$queryRaw === 'function') {
    await tx.$queryRaw`SELECT id FROM "Auction" WHERE id = ${auctionId} FOR UPDATE`;
  }
};

/**
 * Redact private reserve prices and competitor bidder identities for non-owners/non-admins.
 */
const sanitizeAuctionForViewer = (auction, viewerOrganisationId, viewerRole) => {
  if (!auction) return auction;
  const ownerId = auction.listing?.scrapRecord?.ownerId;
  const isOwnerOrAdmin =
    viewerRole === 'SUPER_ADMIN' ||
    (viewerOrganisationId && ownerId === viewerOrganisationId);

  if (isOwnerOrAdmin) {
    return auction;
  }

  const hasReservePrice =
    auction.reservePricePerKg !== null && auction.reservePricePerKg !== undefined;
  const highestPrice = auction.currentHighestBid?.pricePerKg;
  const reserveMet = hasReservePrice
    ? highestPrice !== null &&
      highestPrice !== undefined &&
      Number(highestPrice) >= Number(auction.reservePricePerKg)
    : true;

  const { reservePricePerKg: _hiddenReserve, ...rest } = auction;

  const sanitizedHighest = rest.currentHighestBid
    ? {
        id: rest.currentHighestBid.id,
        pricePerKg: rest.currentHighestBid.pricePerKg,
        isOwnBid:
          Boolean(viewerOrganisationId) &&
          rest.currentHighestBid.bidderId === viewerOrganisationId,
      }
    : null;

  const sanitizedBids = Array.isArray(rest.bids)
    ? rest.bids.map((b) => {
        const isOwnBid =
          Boolean(viewerOrganisationId) && b.bidderId === viewerOrganisationId;
        return {
          id: b.id,
          pricePerKg: b.pricePerKg,
          totalValue: b.totalValue,
          sequence: b.sequence,
          status: b.status,
          placedAt: b.placedAt,
          isOwnBid,
          bidderLabel: isOwnBid ? 'Your organisation' : `Bidder #${b.sequence}`,
        };
      })
    : rest.bids;

  return {
    ...rest,
    hasReservePrice,
    reserveMet,
    currentHighestBid: sanitizedHighest,
    ...(sanitizedBids !== undefined ? { bids: sanitizedBids } : {}),
  };
};

export const createAuction = async (data, organisationId) => {
  const listing = await prisma.listing.findUnique({
    where: { id: data.listingId },
    include: { scrapRecord: true },
  });

  if (!listing) throw httpError('Listing not found', 404);
  if (listing.scrapRecord.ownerId !== organisationId) {
    throw httpError('Unauthorized to create auction for this listing', 403);
  }
  if (listing.sellingMode !== 'AUCTION') {
    throw httpError('Listing selling mode is not AUCTION', 400);
  }
  if (!['DRAFT', 'PUBLISHED'].includes(listing.status)) {
    throw httpError('Listing is not eligible for auction creation', 400);
  }
  if (Number(listing.quantityKg) <= 0) {
    throw httpError('Listing quantity must be greater than 0', 400);
  }

  const startsAt = new Date(data.startsAt);
  const endsAt = new Date(data.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw httpError('Invalid auction start or end time', 400);
  }
  const now = new Date();
  if (endsAt <= now) {
    throw httpError('Auction end time must be in the future', 400);
  }
  if (endsAt <= startsAt) {
    throw httpError('Auction end time must be after start time', 400);
  }

  const startingPrice = Number(data.startingPricePerKg);
  const minIncrement = Number(data.minIncrement);
  if (!Number.isFinite(startingPrice) || startingPrice <= 0) {
    throw httpError('Starting price must be greater than 0', 400);
  }
  if (!Number.isFinite(minIncrement) || minIncrement <= 0) {
    throw httpError('Minimum increment must be greater than 0', 400);
  }

  if (data.reservePricePerKg !== undefined && data.reservePricePerKg !== null) {
    const reservePrice = Number(data.reservePricePerKg);
    if (!Number.isFinite(reservePrice) || reservePrice <= 0) {
      throw httpError('Reserve price must be greater than 0', 400);
    }
    if (reservePrice < startingPrice) {
      throw httpError('Reserve price cannot be less than starting price', 400);
    }
  }

  const existingAuction = await prisma.auction.findUnique({
    where: { listingId: data.listingId },
  });
  if (existingAuction) {
    throw httpError('Auction already exists for this listing', 400);
  }

  return await prisma.auction.create({
    data: {
      listingId: data.listingId,
      startsAt,
      endsAt,
      startingPricePerKg: data.startingPricePerKg,
      reservePricePerKg: data.reservePricePerKg ?? null,
      minIncrement: data.minIncrement,
      extensionWindowMin: data.extensionWindowMin ?? 5,
      extensionMinutes: data.extensionMinutes ?? 5,
      status: 'SCHEDULED',
    },
    include: {
      listing: {
        include: {
          scrapRecord: {
            include: {
              category: true,
              owner: { select: { companyName: true } },
            },
          },
        },
      },
    },
  });
};

export const getAuctions = async (filters = {}) => {
  const where = {};
  if (filters.status) {
    const statuses = String(filters.status)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
  }
  if (filters.listingId) where.listingId = filters.listingId;

  if (filters.mine && filters.viewerOrganisationId) {
    where.listing = {
      scrapRecord: { ownerId: filters.viewerOrganisationId },
    };
  } else if (filters.viewerRole !== 'SUPER_ADMIN') {
    where.listing = filters.viewerOrganisationId
      ? {
          OR: [
            { status: { not: 'DRAFT' } },
            { scrapRecord: { ownerId: filters.viewerOrganisationId } },
          ],
        }
      : { status: { not: 'DRAFT' } };
  }

  const auctions = await prisma.auction.findMany({
    where,
    include: {
      listing: {
        include: {
          scrapRecord: {
            include: {
              category: true,
              owner: { select: { companyName: true } },
            },
          },
        },
      },
      currentHighestBid: {
        select: {
          id: true,
          pricePerKg: true,
          bidderId: true,
          bidder: { select: { companyName: true } },
        },
      },
      winningBid: {
        select: {
          id: true,
          pricePerKg: true,
          bidderId: true,
          bidder: { select: { companyName: true } },
        },
      },
    },
    orderBy: { startsAt: 'desc' },
  });

  return auctions.map((auc) =>
    sanitizeAuctionForViewer(auc, filters.viewerOrganisationId, filters.viewerRole)
  );
};

export const getMyBids = async (organisationId, filters = {}) => {
  const where = { bidderId: organisationId };
  if (filters.status) {
    where.status = filters.status;
  }

  return await prisma.bid.findMany({
    where,
    include: {
      auction: {
        select: {
          id: true,
          status: true,
          startsAt: true,
          endsAt: true,
          startingPricePerKg: true,
          minIncrement: true,
          bidCount: true,
          bidderCount: true,
          currentHighestBidId: true,
          winningBidId: true,
          closedAt: true,
          currentHighestBid: {
            select: { id: true, pricePerKg: true },
          },
          listing: {
            include: {
              scrapRecord: {
                include: {
                  category: true,
                  owner: { select: { companyName: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { placedAt: 'desc' },
  });
};

export const getWonAuctions = async (organisationId) => {
  return await prisma.auction.findMany({
    where: {
      status: 'CLOSED_WITH_WINNER',
      winningBid: {
        bidderId: organisationId,
      },
    },
    include: {
      listing: {
        include: {
          scrapRecord: {
            include: {
              category: true,
              owner: { select: { companyName: true } },
            },
          },
        },
      },
      winningBid: {
        select: {
          id: true,
          pricePerKg: true,
          totalValue: true,
          sequence: true,
          status: true,
          placedAt: true,
        },
      },
      sale: {
        select: {
          id: true,
          status: true,
          quantityKg: true,
          pricePerKg: true,
          totalValue: true,
          createdAt: true,
        },
      },
    },
    orderBy: { closedAt: 'desc' },
  });
};

export const getAuctionById = async (id, viewerOrganisationId, viewerRole) => {
  const auction = await prisma.auction.findUnique({
    where: { id },
    include: {
      listing: {
        include: {
          scrapRecord: {
            include: {
              category: true,
              owner: { select: { companyName: true } },
            },
          },
        },
      },
      currentHighestBid: {
        select: {
          id: true,
          pricePerKg: true,
          bidderId: true,
          bidder: { select: { companyName: true } },
        },
      },
      winningBid: {
        select: {
          id: true,
          pricePerKg: true,
          bidderId: true,
          bidder: { select: { companyName: true } },
        },
      },
      bids: {
        orderBy: { placedAt: 'desc' },
        include: { bidder: { select: { companyName: true } } },
      },
      sale: true,
    },
  });
  if (!auction) throw httpError('Auction not found', 404);

  if (
    auction.listing?.status === 'DRAFT' &&
    viewerRole !== 'SUPER_ADMIN' &&
    auction.listing?.scrapRecord?.ownerId !== viewerOrganisationId
  ) {
    throw httpError('You do not have permission to view this draft auction', 403);
  }

  return sanitizeAuctionForViewer(auction, viewerOrganisationId, viewerRole);
};

export const startAuction = async (id, organisationId) => {
  const now = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockAuctionRow(tx, id);

    const auction = await tx.auction.findUnique({
      where: { id },
      include: { listing: { include: { scrapRecord: true } } },
    });

    if (!auction) throw httpError('Auction not found', 404);
    if (auction.listing.scrapRecord.ownerId !== organisationId) {
      throw httpError('Unauthorized', 403);
    }
    if (auction.status !== 'SCHEDULED') {
      throw httpError('Can only start SCHEDULED auctions', 400);
    }
    if (!['DRAFT', 'PUBLISHED'].includes(auction.listing.status)) {
      throw httpError('Listing is not eligible to start auction', 400);
    }
    if (now >= new Date(auction.endsAt)) {
      throw httpError('Cannot start an auction whose end time has already passed', 400);
    }

    if (auction.listing.status === 'DRAFT') {
      await tx.listing.update({
        where: { id: auction.listingId },
        data: { status: 'PUBLISHED', publishedAt: now },
      });
    }

    return await tx.auction.update({
      where: { id },
      data: { status: 'LIVE' },
    });
  });
};

export const closeAuction = async (id, organisationId, userId = null) => {
  const closedAt = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockAuctionRow(tx, id);

    const auction = await tx.auction.findUnique({
      where: { id },
      include: {
        listing: { include: { scrapRecord: true } },
        currentHighestBid: true,
      },
    });

    if (!auction) {
      throw httpError('Auction not found', 404);
    }

    if (auction.listing.scrapRecord.ownerId !== organisationId) {
      throw httpError('Unauthorized', 403);
    }

    if (!['LIVE', 'EXTENDED'].includes(auction.status)) {
      throw httpError('Auction is not active', 400);
    }

    const existingSale = await tx.sale.findFirst({
      where: {
        OR: [
          { listingId: auction.listingId },
          { auctionId: auction.id },
        ],
      },
    });

    if (existingSale) {
      throw httpError('Sale already exists for this auction', 400);
    }

    // No winning bid: close without winner and do not create a Sale or change soldQuantityKg
    if (!auction.currentHighestBidId) {
      const closed = await tx.auction.updateMany({
        where: { id, status: { in: ['LIVE', 'EXTENDED'] } },
        data: {
          status: 'CLOSED_NO_WINNER',
          winningBidId: null,
          closedAt,
        },
      });

      if (closed.count === 0) {
        throw httpError('Auction is not active', 400);
      }

      return tx.auction.findUnique({ where: { id } });
    }

    const winningBid =
      auction.currentHighestBid ||
      (await tx.bid.findUnique({ where: { id: auction.currentHighestBidId } }));

    if (!winningBid) {
      throw httpError('Winning bid not found', 404);
    }

    if (winningBid.auctionId !== auction.id) {
      throw httpError('Selected winning bid does not belong to this auction', 400);
    }

    if (!winningBid.bidderId || winningBid.bidderId === organisationId) {
      throw httpError('Invalid winning bidder', 400);
    }

    const winningPrice = new Prisma.Decimal(winningBid.pricePerKg);
    const winningQty = new Prisma.Decimal(auction.listing.quantityKg);

    if (winningPrice.lessThanOrEqualTo(0) || winningQty.lessThanOrEqualTo(0)) {
      throw httpError('Winning bid price and quantity must be greater than 0', 400);
    }

    // Reserve price check: if highest bid fails to meet reserve, close with NO winner and NO Sale
    if (
      auction.reservePricePerKg !== null &&
      auction.reservePricePerKg !== undefined
    ) {
      const reservePrice = new Prisma.Decimal(auction.reservePricePerKg);
      if (winningPrice.lessThan(reservePrice)) {
        const closed = await tx.auction.updateMany({
          where: { id, status: { in: ['LIVE', 'EXTENDED'] } },
          data: {
            status: 'CLOSED_NO_WINNER',
            winningBidId: null,
            closedAt,
          },
        });

        if (closed.count === 0) {
          throw httpError('Auction is not active', 400);
        }

        await tx.bid.updateMany({
          where: {
            auctionId: auction.id,
            status: { in: ['PLACED', 'OUTBID', 'WINNING'] },
          },
          data: { status: 'LOST' },
        });

        return tx.auction.findUnique({
          where: { id },
          include: { sale: true, winningBid: true },
        });
      }
    }

    const existingBidSale = await tx.sale.findFirst({
      where: { bidId: winningBid.id },
    });

    if (existingBidSale) {
      throw httpError('Sale already exists for this bid', 400);
    }

    // Atomically close auction only if still active
    const closed = await tx.auction.updateMany({
      where: { id, status: { in: ['LIVE', 'EXTENDED'] } },
      data: {
        status: 'CLOSED_WITH_WINNER',
        winningBidId: winningBid.id,
        closedAt,
      },
    });

    if (closed.count === 0) {
      throw httpError('Auction is not active', 400);
    }

    const { sellerType } = await reconcileScrapOnSale(
      tx,
      auction.listing.scrapRecordId,
      winningQty,
      winningQty
    );

    await tx.bid.update({
      where: { id: winningBid.id },
      data: { status: 'WON' },
    });

    await tx.bid.updateMany({
      where: {
        auctionId: auction.id,
        id: { not: winningBid.id },
        status: { in: ['PLACED', 'OUTBID', 'WINNING'] },
      },
      data: { status: 'LOST' },
    });

    await tx.listing.update({
      where: { id: auction.listingId },
      data: { status: 'BIDDING_CLOSED', closedAt },
    });

    const totalValue = winningPrice.mul(winningQty);

    await tx.sale.create({
      data: {
        listingId: auction.listingId,
        auctionId: auction.id,
        bidId: winningBid.id,
        sellerId: organisationId,
        buyerId: winningBid.bidderId,
        sellerType,
        quantityKg: winningQty,
        pricePerKg: winningPrice,
        totalValue,
        status: 'ACCEPTED',
        acceptedByUserId: userId || null,
      },
    });

    return tx.auction.findUnique({
      where: { id },
      include: { sale: true, winningBid: true },
    });
  });
};

export const cancelAuction = async (id, organisationId) => {
  const closedAt = new Date();

  return await prisma.$transaction(async (tx) => {
    await lockAuctionRow(tx, id);

    const auction = await tx.auction.findUnique({
      where: { id },
      include: {
        listing: { include: { scrapRecord: true } },
      },
    });

    if (!auction) {
      throw httpError('Auction not found', 404);
    }

    if (auction.listing.scrapRecord.ownerId !== organisationId) {
      throw httpError('Unauthorized', 403);
    }

    if (auction.status !== 'SCHEDULED') {
      throw httpError('Only SCHEDULED auctions can be cancelled', 400);
    }

    const existingSale = await tx.sale.findFirst({
      where: {
        OR: [
          { listingId: auction.listingId },
          { auctionId: auction.id },
        ],
      },
    });

    if (existingSale) {
      throw httpError('Sale already exists for this auction', 400);
    }

    const cancelled = await tx.auction.updateMany({
      where: { id, status: 'SCHEDULED' },
      data: {
        status: 'CANCELLED',
        closedAt,
      },
    });

    if (cancelled.count === 0) {
      throw httpError('Only SCHEDULED auctions can be cancelled', 400);
    }

    const cancelledListing = await tx.listing.updateMany({
      where: {
        id: auction.listingId,
        status: { in: ['DRAFT', 'PUBLISHED'] },
      },
      data: {
        status: 'CANCELLED',
        closedAt,
      },
    });

    if (cancelledListing.count > 0) {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "ScrapRecord" WHERE id = ${auction.listing.scrapRecordId} FOR UPDATE`;
      }

      const scrap = await tx.scrapRecord.findUnique({
        where: { id: auction.listing.scrapRecordId },
      });

      if (!scrap) {
        throw httpError('Scrap record not found', 404);
      }

      const qty = new Prisma.Decimal(auction.listing.quantityKg);
      const total = new Prisma.Decimal(scrap.totalQuantityKg);
      const currentListed = new Prisma.Decimal(scrap.listedQuantityKg || 0);
      const currentSold = new Prisma.Decimal(scrap.soldQuantityKg || 0);
      const rawListed = currentListed.sub(qty);
      const newListed = rawListed.lessThan(0) ? new Prisma.Decimal(0) : rawListed;
      const newAvailable = total.sub(newListed).sub(currentSold);

      if (newAvailable.lessThan(0)) {
        throw httpError('Invalid scrap inventory state during quantity release', 409);
      }

      let newStatus = 'AVAILABLE';
      if (newAvailable.equals(0) && newListed.equals(0)) newStatus = 'SOLD_OUT';
      else if (newAvailable.equals(0) && newListed.greaterThan(0)) newStatus = 'FULLY_LISTED';
      else if (newListed.greaterThan(0)) newStatus = 'PARTIALLY_LISTED';

      await tx.scrapRecord.update({
        where: { id: scrap.id },
        data: {
          listedQuantityKg: newListed,
          availableQuantityKg: newAvailable,
          status: newStatus,
        },
      });
    }

    return tx.auction.findUnique({
      where: { id },
      include: {
        listing: {
          include: {
            scrapRecord: {
              include: { category: true },
            },
          },
        },
      },
    });
  });
};

export const placeBid = async (auctionId, data, userId, organisationId) => {
  return await prisma.$transaction(async (tx) => {
    await lockAuctionRow(tx, auctionId);

    const auction = await tx.auction.findUnique({
      where: { id: auctionId },
      include: {
        listing: {
          include: { scrapRecord: true },
        },
      },
    });

    if (!auction) throw httpError('Auction not found', 404);

    if (auction.listing?.scrapRecord?.ownerId === organisationId) {
      throw httpError('Cannot place a bid on your own auction', 403);
    }

    if (auction.listing?.status !== 'PUBLISHED') {
      throw httpError('Auction listing is not published', 400);
    }

    if (!['LIVE', 'EXTENDED'].includes(auction.status)) {
      throw httpError('Auction is not currently active', 400);
    }

    const now = new Date();
    const endsAt = new Date(auction.endsAt);
    if (now >= endsAt) {
      throw httpError('Auction has expired', 400);
    }

    const bidPrice = new Prisma.Decimal(data.pricePerKg);
    if (bidPrice.lessThanOrEqualTo(0)) {
      throw httpError('Bid price must be greater than 0', 400);
    }

    const startingPrice = new Prisma.Decimal(auction.startingPricePerKg);
    if (bidPrice.lessThan(startingPrice)) {
      throw httpError(
        `Bid must be at least the starting price of ${auction.startingPricePerKg}`,
        400
      );
    }

    if (auction.currentHighestBidId) {
      const highestBid = await tx.bid.findUnique({
        where: { id: auction.currentHighestBidId },
      });
      if (highestBid) {
        const minRequired = new Prisma.Decimal(highestBid.pricePerKg).add(
          new Prisma.Decimal(auction.minIncrement)
        );
        if (bidPrice.lessThan(minRequired)) {
          throw httpError(
            `Bid must be at least ${minRequired.toString()} (current highest + min increment)`,
            400
          );
        }
      }
    }

    // Preserve existing auto-extension policy
    const timeRemainingMs = endsAt.getTime() - now.getTime();
    const extensionWindowMs = (auction.extensionWindowMin ?? 5) * 60 * 1000;
    const extensionDurationMs = (auction.extensionMinutes ?? 5) * 60 * 1000;

    let newEndsAt = endsAt;
    let newExtensionCount = auction.extensionCount ?? 0;
    let newStatus = auction.status;

    if (
      extensionWindowMs > 0 &&
      extensionDurationMs > 0 &&
      timeRemainingMs > 0 &&
      timeRemainingMs <= extensionWindowMs
    ) {
      newEndsAt = new Date(endsAt.getTime() + extensionDurationMs);
      newExtensionCount += 1;
      newStatus = 'EXTENDED';
    }

    const lastBid = await tx.bid.findFirst({
      where: { auctionId },
      orderBy: { sequence: 'desc' },
      select: { sequence: true },
    });
    const nextSequence = (lastBid?.sequence ?? auction.bidCount ?? 0) + 1;

    const totalValue = bidPrice.mul(new Prisma.Decimal(auction.listing.quantityKg));

    // Mark previous highest bid as OUTBID
    if (auction.currentHighestBidId) {
      await tx.bid.update({
        where: { id: auction.currentHighestBidId },
        data: { status: 'OUTBID' },
      });
    }

    const newBid = await tx.bid.create({
      data: {
        auctionId,
        bidderId: organisationId,
        pricePerKg: bidPrice,
        totalValue,
        sequence: nextSequence,
        status: 'WINNING',
        placedByUserId: userId || null,
      },
    });

    const distinctBidders = await tx.bid.findMany({
      where: { auctionId },
      select: { bidderId: true },
      distinct: ['bidderId'],
    });
    const distinctBidderCount = new Set(distinctBidders.map((b) => b.bidderId)).size;

    await tx.auction.update({
      where: { id: auctionId },
      data: {
        currentHighestBidId: newBid.id,
        bidCount: { increment: 1 },
        bidderCount: distinctBidderCount,
        endsAt: newEndsAt,
        extensionCount: newExtensionCount,
        status: newStatus,
      },
    });

    return newBid;
  });
};
