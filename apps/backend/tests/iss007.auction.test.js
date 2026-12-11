import test from 'node:test';
import assert from 'node:assert/strict';

import prisma from '../src/core/lib/prisma.js';
import { Prisma } from '@prisma/client';
import * as auctionService from '../src/modules/marketplace/auction/auction.service.js';

function cloneData(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (val instanceof Date) return new Date(val.getTime());
  if (Prisma.Decimal.isDecimal(val)) return new Prisma.Decimal(val.toString());
  if (Array.isArray(val)) return val.map(cloneData);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = cloneData(v);
  }
  return out;
}
import * as auctionController from '../src/modules/marketplace/auction/auction.controller.js';
import {
  validateCreateAuction,
  validatePlaceBid,
  validateAuctionIdParam,
} from '../src/modules/marketplace/auction/auction.validation.js';
import { allowRoles } from '../src/core/middlewares/role.middleware.js';
import auctionRoutes from '../src/modules/marketplace/auction/auction.routes.js';

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

/**
 * Isolated in-memory transactional Prisma harness for ISS-007.
 * Supports row-level locks (`tx.$queryRaw` FOR UPDATE per auctionId),
 * @@unique([auctionId, sequence]) and @unique Sale constraints, and rollback.
 */
function installAuctionHarness(initialState, options = {}) {
  let state = cloneData(initialState);
  let seq = 1;
  const rowLocks = new Map();

  const originals = {
    $transaction: prisma.$transaction,
    listing: { ...prisma.listing },
    scrapRecord: { ...prisma.scrapRecord },
    organisation: { ...prisma.organisation },
    auction: { ...prisma.auction },
    bid: { ...prisma.bid },
    sale: { ...prisma.sale },
  };

  function matchWhere(row, where = {}) {
    for (const [k, v] of Object.entries(where)) {
      if (k === 'OR') {
        if (!v.some((sub) => matchWhere(row, sub))) return false;
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('not' in v && row[k] === v.not) return false;
        if ('in' in v && !v.in.includes(row[k])) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function buildDbOps(db, heldLocks) {
    const attachListing = (l) => {
      if (!l) return null;
      const copy = cloneData(l);
      const scrap = db.scrapRecords.find((s) => s.id === l.scrapRecordId);
      if (scrap) {
        copy.scrapRecord = cloneData(scrap);
        const org = db.organisations.find((o) => o.id === scrap.ownerId);
        copy.scrapRecord.owner = org ? { companyName: org.companyName } : null;
      }
      return copy;
    };

    const attachBid = (b) => {
      if (!b) return null;
      const copy = cloneData(b);
      const bidder = db.organisations.find((o) => o.id === b.bidderId);
      copy.bidder = bidder ? { companyName: bidder.companyName } : null;
      return copy;
    };

    const attachAuction = (a) => {
      if (!a) return null;
      const copy = cloneData(a);
      const listing = db.listings.find((l) => l.id === a.listingId);
      copy.listing = attachListing(listing);
      copy.currentHighestBid = a.currentHighestBidId
        ? attachBid(db.bids.find((b) => b.id === a.currentHighestBidId))
        : null;
      copy.winningBid = a.winningBidId
        ? attachBid(db.bids.find((b) => b.id === a.winningBidId))
        : null;
      copy.bids = db.bids
        .filter((b) => b.auctionId === a.id)
        .sort((x, y) => new Date(y.placedAt) - new Date(x.placedAt))
        .map(attachBid);
      copy.sale = db.sales.find((s) => s.auctionId === a.id) || null;
      return copy;
    };

    return {
      $queryRaw: async (_strings, auctionId) => {
        if (!auctionId) return [];
        const prev = rowLocks.get(auctionId) || Promise.resolve();
        let release;
        const gate = new Promise((res) => {
          release = res;
        });
        rowLocks.set(auctionId, prev.then(() => gate));
        await prev;
        heldLocks.push(() => {
          release();
          if (rowLocks.get(auctionId) === gate) rowLocks.delete(auctionId);
        });
        return [{ id: auctionId }];
      },

      organisation: {
        findUnique: async ({ where }) => {
          const row = db.organisations.find((o) => o.id === where.id);
          return row ? cloneData(row) : null;
        },
      },

      scrapRecord: {
        findUnique: async ({ where }) => {
          const row = db.scrapRecords.find((s) => s.id === where.id);
          return row ? cloneData(row) : null;
        },
        update: async ({ where, data }) => {
          const row = db.scrapRecords.find((s) => s.id === where.id);
          if (!row) throw new Error('ScrapRecord not found');
          Object.assign(row, cloneData(data));
          return cloneData(row);
        },
      },

      listing: {
        findUnique: async ({ where }) => {
          const row = db.listings.find((l) => l.id === where.id);
          return attachListing(row);
        },
        update: async ({ where, data }) => {
          const row = db.listings.find((l) => l.id === where.id);
          if (!row) throw new Error('Listing not found');
          Object.assign(row, cloneData(data));
          return cloneData(row);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const l of db.listings) {
            if (matchWhere(l, where)) {
              Object.assign(l, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      auction: {
        findUnique: async ({ where }) => {
          const row = db.auctions.find((a) =>
            where.id ? a.id === where.id : a.listingId === where.listingId
          );
          return attachAuction(row);
        },
        findMany: async ({ where = {} } = {}) => {
          return db.auctions
            .filter((a) => {
              if (where.listingId && a.listingId !== where.listingId) return false;
              if (where.status) {
                if (typeof where.status === 'string' && a.status !== where.status) return false;
                if (where.status.in && !where.status.in.includes(a.status)) return false;
              }
              if (where.winningBid?.bidderId) {
                const wb = db.bids.find((b) => b.id === a.winningBidId);
                if (!wb || wb.bidderId !== where.winningBid.bidderId) return false;
              }
              return true;
            })
            .map(attachAuction);
        },
        create: async ({ data }) => {
          if (db.auctions.some((a) => a.listingId === data.listingId)) {
            throw new Error('Unique constraint failed on listingId');
          }
          const created = {
            id: `auc-${seq++}`,
            extensionCount: 0,
            currentHighestBidId: null,
            winningBidId: null,
            bidCount: 0,
            bidderCount: 0,
            closedAt: null,
            createdAt: new Date(),
            ...cloneData(data),
          };
          db.auctions.push(created);
          return attachAuction(created);
        },
        update: async ({ where, data }) => {
          const row = db.auctions.find((a) => a.id === where.id);
          if (!row) throw new Error('Auction not found');
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && 'increment' in v) {
              row[k] = Number(row[k] || 0) + Number(v.increment);
            } else {
              row[k] = cloneData(v);
            }
          }
          return attachAuction(row);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const a of db.auctions) {
            if (matchWhere(a, where)) {
              Object.assign(a, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      bid: {
        findUnique: async ({ where }) => {
          const row = db.bids.find((b) => b.id === where.id);
          return row ? attachBid(row) : null;
        },
        findFirst: async ({ where = {}, orderBy } = {}) => {
          let list = db.bids.filter((b) => matchWhere(b, where));
          if (orderBy?.sequence === 'desc') {
            list = list.sort((x, y) => Number(y.sequence) - Number(x.sequence));
          }
          return list[0] ? attachBid(list[0]) : null;
        },
        findMany: async ({ where = {}, distinct } = {}) => {
          let list = db.bids.filter((b) => matchWhere(b, where)).map((b) => {
            const attached = attachBid(b);
            const auc = db.auctions.find((a) => a.id === b.auctionId);
            attached.auction = auc ? attachAuction(auc) : null;
            return attached;
          });
          if (Array.isArray(distinct) && distinct.includes('bidderId')) {
            const seen = new Set();
            list = list.filter((b) => {
              if (seen.has(b.bidderId)) return false;
              seen.add(b.bidderId);
              return true;
            });
          }
          return list;
        },
        create: async ({ data }) => {
          if (
            db.bids.some(
              (b) => b.auctionId === data.auctionId && Number(b.sequence) === Number(data.sequence)
            )
          ) {
            throw new Error('Unique constraint failed on (auctionId, sequence)');
          }
          const created = {
            id: `bid-${seq++}`,
            placedAt: new Date(),
            ...cloneData(data),
          };
          db.bids.push(created);
          return attachBid(created);
        },
        update: async ({ where, data }) => {
          const row = db.bids.find((b) => b.id === where.id);
          if (!row) throw new Error('Bid not found');
          Object.assign(row, cloneData(data));
          return attachBid(row);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const b of db.bids) {
            if (matchWhere(b, where)) {
              Object.assign(b, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      sale: {
        findFirst: async ({ where }) => {
          const row = db.sales.find((s) => matchWhere(s, where));
          return row ? cloneData(row) : null;
        },
        create: async ({ data }) => {
          if (options.failOnSaleCreate) {
            throw new Error('Simulated DB error in Sale.create');
          }
          if (
            db.sales.some(
              (s) =>
                s.listingId === data.listingId ||
                (data.auctionId && s.auctionId === data.auctionId) ||
                (data.bidId && s.bidId === data.bidId)
            )
          ) {
            throw new Error('Unique constraint failed on Sale');
          }
          const created = { id: `sale-${seq++}`, createdAt: new Date(), ...cloneData(data) };
          db.sales.push(created);
          return created;
        },
      },
    };
  }

  const topOps = buildDbOps(state, []);
  Object.assign(prisma.organisation, topOps.organisation);
  Object.assign(prisma.scrapRecord, topOps.scrapRecord);
  Object.assign(prisma.listing, topOps.listing);
  Object.assign(prisma.auction, topOps.auction);
  Object.assign(prisma.bid, topOps.bid);
  Object.assign(prisma.sale, topOps.sale);

  prisma.$transaction = async (fn) => {
    const heldLocks = [];
    let txDb = null;
    const getTxDb = () => {
      if (!txDb) txDb = cloneData(state);
      return txDb;
    };

    const stagedProxy = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === '$queryRaw') {
            return async (strings, auctionId) => {
              const lockOps = buildDbOps(state, heldLocks);
              return lockOps.$queryRaw(strings, auctionId);
            };
          }
          return buildDbOps(getTxDb(), heldLocks)[prop];
        },
      }
    );

    try {
      const result = await fn(stagedProxy);
      if (txDb) Object.assign(state, txDb);
      return result;
    } finally {
      while (heldLocks.length > 0) {
        const release = heldLocks.shift();
        release();
      }
    }
  };

  return {
    getState: () => state,
    restore: () => {
      prisma.$transaction = originals.$transaction;
      Object.assign(prisma.organisation, originals.organisation);
      Object.assign(prisma.scrapRecord, originals.scrapRecord);
      Object.assign(prisma.listing, originals.listing);
      Object.assign(prisma.auction, originals.auction);
      Object.assign(prisma.bid, originals.bid);
      Object.assign(prisma.sale, originals.sale);
    },
  };
}

function baseFixture() {
  const now = Date.now();
  return {
    organisations: [
      { id: 'org-ind-1', companyName: 'Bharat Steel Works', businessType: 'INDUSTRY' },
      { id: 'org-ind-2', companyName: 'Other Foundry', businessType: 'INDUSTRY' },
      { id: 'org-dlr-a', companyName: 'Metro Dealers A', businessType: 'DEALER' },
      { id: 'org-dlr-b', companyName: 'Green Loop Dealers B', businessType: 'DEALER' },
      { id: 'org-dlr-c', companyName: 'National Scrap Dealers C', businessType: 'DEALER' },
    ],
    scrapRecords: [
      {
        id: 'scr-1',
        ownerId: 'org-ind-1',
        description: 'Steel Turnings',
        totalQuantityKg: 1000,
        listedQuantityKg: 500,
        availableQuantityKg: 500,
        soldQuantityKg: 0,
        status: 'AVAILABLE',
      },
    ],
    listings: [
      {
        id: 'lst-1',
        scrapRecordId: 'scr-1',
        sellingMode: 'AUCTION',
        quantityKg: 500,
        status: 'PUBLISHED',
      },
      {
        id: 'lst-zero',
        scrapRecordId: 'scr-1',
        sellingMode: 'AUCTION',
        quantityKg: 0,
        status: 'PUBLISHED',
      },
    ],
    auctions: [
      {
        id: 'auc-live-1',
        listingId: 'lst-1',
        startsAt: new Date(now - 600_000),
        endsAt: new Date(now + 3_600_000),
        startingPricePerKg: 50,
        reservePricePerKg: 60,
        minIncrement: 2,
        extensionWindowMin: 5,
        extensionMinutes: 5,
        extensionCount: 0,
        status: 'LIVE',
        currentHighestBidId: null,
        winningBidId: null,
        bidCount: 0,
        bidderCount: 0,
        closedAt: null,
      },
    ],
    bids: [],
    sales: [],
  };
}

test('ISS-007 (1,2,3): Auction creation validates valid input, rejects zero qty, invalid times/reserve, and enforces ownership/RBAC', async () => {
  const fixture = baseFixture();
  fixture.auctions = [];
  const harness = installAuctionHarness(fixture);

  try {
    const start = new Date(Date.now() + 60_000).toISOString();
    const end = new Date(Date.now() + 3_600_000).toISOString();

    // 1. Valid creation
    const created = await auctionService.createAuction(
      {
        listingId: 'lst-1',
        startsAt: start,
        endsAt: end,
        startingPricePerKg: 50,
        reservePricePerKg: 65,
        minIncrement: 2,
        extensionWindowMin: 0,
      },
      'org-ind-1'
    );
    assert.equal(created.status, 'SCHEDULED');
    assert.equal(created.extensionWindowMin, 0);

    // 2a. Reject invalid quantity (listing qty <= 0)
    await assert.rejects(
      () =>
        auctionService.createAuction(
          {
            listingId: 'lst-zero',
            startsAt: start,
            endsAt: end,
            startingPricePerKg: 50,
            minIncrement: 2,
          },
          'org-ind-1'
        ),
      /greater than 0/
    );

    // 2b. Reject reserve < startingPricePerKg
    await assert.rejects(
      () =>
        auctionService.createAuction(
          {
            listingId: 'lst-1',
            startsAt: start,
            endsAt: end,
            startingPricePerKg: 50,
            reservePricePerKg: 40,
            minIncrement: 2,
          },
          'org-ind-1'
        ),
      /Reserve price cannot be less/
    );

    // 3a. Reject wrong organisation (403)
    await assert.rejects(
      () =>
        auctionService.createAuction(
          {
            listingId: 'lst-1',
            startsAt: start,
            endsAt: end,
            startingPricePerKg: 50,
            minIncrement: 2,
          },
          'org-ind-2'
        ),
      (err) => err.statusCode === 403
    );

    // 3b. RBAC middleware rejects DEALER/BUYER from creating auction
    const resDealer = makeRes();
    let passed = false;
    allowRoles('INDUSTRY', 'SUPER_ADMIN')({ user: { role: 'DEALER' } }, resDealer, () => {
      passed = true;
    });
    assert.equal(passed, false);
    assert.equal(resDealer.statusCode, 403);
  } finally {
    harness.restore();
  }
});

test('ISS-007 (4,5,6,7): Bid submission enforces endsAt expiry, active status, minimum amounts, and blocks self-bidding', async () => {
  const fixture = baseFixture();
  const harness = installAuctionHarness(fixture);

  try {
    // 7. Reject self-bidding
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-ind', 'org-ind-1'),
      (err) => err.statusCode === 403
    );

    // 6. Reject below startingPricePerKg
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 49 }, 'u-da', 'org-dlr-a'),
      /starting price/
    );

    // Place valid first bid at 50
    const bid1 = await auctionService.placeBid('auc-live-1', { pricePerKg: 50 }, 'u-da', 'org-dlr-a');
    assert.equal(bid1.sequence, 1);

    // 6b. Reject below currentHighest + minIncrement (50 + 2 = 52)
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 51 }, 'u-db', 'org-dlr-b'),
      /at least 52/
    );

    // 4. Reject bid after endsAt expiry
    harness.getState().auctions[0].endsAt = new Date(Date.now() - 10_000);
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-db', 'org-dlr-b'),
      /expired/i
    );

    // 5. Reject bid on closed auction
    harness.getState().auctions[0].endsAt = new Date(Date.now() + 600_000);
    harness.getState().auctions[0].status = 'CLOSED_WITH_WINNER';
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-db', 'org-dlr-b'),
      /not currently active/
    );
  } finally {
    harness.restore();
  }
});

test('ISS-007 (8,9): Distinct bidderCount counts unique organisations accurately for single & multiple bidders', async () => {
  const harness = installAuctionHarness(baseFixture());

  try {
    // Dealer A places 3 escalating bids -> bidCount=3, bidderCount=1
    await auctionService.placeBid('auc-live-1', { pricePerKg: 50 }, 'u-da', 'org-dlr-a');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 52 }, 'u-da', 'org-dlr-a');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 54 }, 'u-da', 'org-dlr-a');

    let auc = harness.getState().auctions[0];
    assert.equal(auc.bidCount, 3);
    assert.equal(auc.bidderCount, 1);

    // Dealer B places 2 bids, Dealer C places 1 bid -> bidCount=6, bidderCount=3
    await auctionService.placeBid('auc-live-1', { pricePerKg: 56 }, 'u-db', 'org-dlr-b');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 58 }, 'u-da', 'org-dlr-a'); // wait: A doesn't increase distinct count
    await auctionService.placeBid('auc-live-1', { pricePerKg: 60 }, 'u-db', 'org-dlr-b');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 62 }, 'u-dc', 'org-dlr-c');

    auc = harness.getState().auctions[0];
    assert.equal(auc.bidCount, 7);
    assert.equal(auc.bidderCount, 3);
  } finally {
    harness.restore();
  }
});

test('ISS-007 (10,11,12,13,14): Reserve price enforcement, WON/LOST transitions, invalid winning bid, and no-bid closure', async () => {
  // 11. Reserve price NOT met (highest bid 55 < reservePricePerKg 60)
  const f1 = baseFixture();
  const h1 = installAuctionHarness(f1);
  try {
    await auctionService.placeBid('auc-live-1', { pricePerKg: 52 }, 'u-da', 'org-dlr-a');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-db', 'org-dlr-b');

    const closedUnmet = await auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1');
    const st = h1.getState();

    assert.equal(closedUnmet.status, 'CLOSED_NO_WINNER');
    assert.equal(closedUnmet.winningBidId, null);
    assert.equal(st.sales.length, 0);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 0);
    assert.equal(st.bids.length, 2); // bid history preserved
    assert.ok(st.bids.every((b) => b.status === 'LOST'));
  } finally {
    h1.restore();
  }

  // 12 & 13. Reserve price MET (65 >= 60) -> CLOSED_WITH_WINNER, Sale created, WON & LOST bid statuses
  const f2 = baseFixture();
  const h2 = installAuctionHarness(f2);
  try {
    const b1 = await auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-da', 'org-dlr-a');
    const b2 = await auctionService.placeBid('auc-live-1', { pricePerKg: 65 }, 'u-db', 'org-dlr-b');

    const closedMet = await auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1');
    const st = h2.getState();

    assert.equal(closedMet.status, 'CLOSED_WITH_WINNER');
    assert.equal(closedMet.winningBidId, b2.id);
    assert.equal(st.sales.length, 1);
    assert.equal(st.sales[0].buyerId, 'org-dlr-b');
    assert.equal(st.sales[0].totalValue.toString(), '32500');
    assert.equal(Number(st.scrapRecords[0].soldQuantityKg), 500);
    assert.equal(st.bids.find((b) => b.id === b2.id).status, 'WON');
    assert.equal(st.bids.find((b) => b.id === b1.id).status, 'LOST');
  } finally {
    h2.restore();
  }

  // 10. Reject mismatched winning bid belonging to another auction
  const f3 = baseFixture();
  const h3 = installAuctionHarness(f3);
  try {
    h3.getState().bids.push({
      id: 'bid-foreign',
      auctionId: 'auc-other',
      bidderId: 'org-dlr-a',
      pricePerKg: 70,
      totalValue: 35000,
      sequence: 1,
      status: 'WINNING',
      placedAt: new Date(),
    });
    h3.getState().auctions[0].currentHighestBidId = 'bid-foreign';

    await assert.rejects(
      () => auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1'),
      /does not belong to this auction/
    );
    assert.equal(h3.getState().sales.length, 0);
  } finally {
    h3.restore();
  }

  // 14. Close auction with no bids without Sale
  const f4 = baseFixture();
  const h4 = installAuctionHarness(f4);
  try {
    const res = await auctionService.closeAuction('auc-live-1', 'org-ind-1');
    assert.equal(res.status, 'CLOSED_NO_WINNER');
    assert.equal(h4.getState().sales.length, 0);
    assert.equal(h4.getState().scrapRecords[0].soldQuantityKg, 0);
  } finally {
    h4.restore();
  }
});

test('ISS-007 (15,16,17): Duplicate closure prevention, rollback on failure, and concurrent bid sequence uniqueness', async () => {
  // 15. Duplicate closure creates max 1 Sale
  const f1 = baseFixture();
  const h1 = installAuctionHarness(f1);
  try {
    await auctionService.placeBid('auc-live-1', { pricePerKg: 65 }, 'u-da', 'org-dlr-a');
    const results = await Promise.allSettled([
      auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1'),
      auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1'),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(h1.getState().sales.length, 1);
  } finally {
    h1.restore();
  }

  // 16. Rollback when Sale creation fails
  const f2 = baseFixture();
  const h2 = installAuctionHarness(f2, { failOnSaleCreate: true });
  try {
    await auctionService.placeBid('auc-live-1', { pricePerKg: 65 }, 'u-da', 'org-dlr-a');
    await assert.rejects(
      () => auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1'),
      /Simulated DB error/
    );
    const st = h2.getState();
    assert.equal(st.sales.length, 0);
    assert.equal(st.auctions[0].status, 'LIVE');
    assert.equal(st.scrapRecords[0].soldQuantityKg, 0);
    assert.equal(st.bids[0].status, 'WINNING');
  } finally {
    h2.restore();
  }

  // 17. Concurrent bid attempts serialize under row lock -> strictly unique sequence numbers (1..3)
  const f3 = baseFixture();
  const h3 = installAuctionHarness(f3);
  try {
    const outcomes = await Promise.allSettled([
      auctionService.placeBid('auc-live-1', { pricePerKg: 50 }, 'u-da', 'org-dlr-a'),
      auctionService.placeBid('auc-live-1', { pricePerKg: 54 }, 'u-db', 'org-dlr-b'),
      auctionService.placeBid('auc-live-1', { pricePerKg: 58 }, 'u-dc', 'org-dlr-c'),
    ]);
    assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 3);
    const st = h3.getState();
    const seqs = st.bids.map((b) => b.sequence).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3]);
    assert.equal(st.auctions[0].bidCount, 3);
    assert.equal(st.auctions[0].bidderCount, 3);
  } finally {
    h3.restore();
  }
});

test('ISS-007 Scoped dealer endpoints, privacy masking, and invalid UUID param handling', async () => {
  const harness = installAuctionHarness(baseFixture());
  try {
    await auctionService.placeBid('auc-live-1', { pricePerKg: 55 }, 'u-da', 'org-dlr-a');
    await auctionService.placeBid('auc-live-1', { pricePerKg: 65 }, 'u-db', 'org-dlr-b');

    // Privacy check: Dealer A inspecting live auction cannot see Dealer B's company name or secret reserve
    const detailForDealerA = await auctionService.getAuctionById('auc-live-1', 'org-dlr-a', 'DEALER');
    assert.equal(detailForDealerA.reservePricePerKg, undefined);
    assert.equal(detailForDealerA.hasReservePrice, true);
    assert.equal(detailForDealerA.reserveMet, true);
    const competitorBid = detailForDealerA.bids.find((b) => !b.isOwnBid);
    assert.ok(competitorBid.bidderLabel.startsWith('Bidder #'));
    assert.equal(competitorBid.bidder, undefined);

    // Dealer A my-bids returns only Dealer A's bids
    const reqMyBids = { user: { organisationId: 'org-dlr-a', role: 'DEALER' }, query: {} };
    const resMyBids = makeRes();
    await auctionController.getMyBids(reqMyBids, resMyBids);
    assert.equal(resMyBids.statusCode, 200);
    assert.equal(resMyBids.body.data.length, 1);
    assert.equal(resMyBids.body.data[0].bidderId, 'org-dlr-a');

    // Close auction -> Dealer B won, Dealer A did not
    await auctionService.closeAuction('auc-live-1', 'org-ind-1', 'u-ind-1');

    const resWonA = makeRes();
    await auctionController.getWonAuctions({ user: { organisationId: 'org-dlr-a' } }, resWonA);
    assert.equal(resWonA.body.data.length, 0);

    const resWonB = makeRes();
    await auctionController.getWonAuctions({ user: { organisationId: 'org-dlr-b' } }, resWonB);
    assert.equal(resWonB.body.data.length, 1);
    assert.equal(resWonB.body.data[0].id, 'auc-live-1');

    // Invalid UUID rejection returns 400
    const resInvalidId = makeRes();
    let nextCalled = false;
    validateAuctionIdParam({ params: { id: 'not-a-uuid' } }, resInvalidId, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resInvalidId.statusCode, 400);

    // Invalid CreateAuction / PlaceBid validation returns 400
    const resBadBid = makeRes();
    validatePlaceBid({ body: { pricePerKg: -5 } }, resBadBid, () => {
      nextCalled = true;
    });
    assert.equal(resBadBid.statusCode, 400);

    const resBadAuc = makeRes();
    validateCreateAuction(
      {
        body: {
          listingId: '11111111-1111-4111-8111-111111111111',
          startsAt: '2026-10-10T10:00:00Z',
          endsAt: '2026-10-10T10:00:00Z',
          startingPricePerKg: 50,
          minIncrement: 2,
        },
      },
      resBadAuc,
      () => {}
    );
    assert.equal(resBadAuc.statusCode, 400);
  } finally {
    harness.restore();
  }
});

test('ISS-009 Expiry Boundary & Creation Validation (simulated harness + mock timers)', async (t) => {
  const fixedNow = Date.UTC(2026, 9, 10, 12, 0, 0);
  t.mock.timers.enable({ apis: ['Date'], now: fixedNow });

  const fixture = baseFixture();
  fixture.auctions[0].endsAt = new Date(fixedNow); // exact expiry timestamp = fixedNow
  fixture.auctions[0].extensionWindowMin = 0;
  const harness = installAuctionHarness(fixture);

  try {
    // 1. Bid at exact boundary (now === endsAt) -> rejected
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 52 }, 'u-da', 'org-dlr-a'),
      (err) => err.statusCode === 400 && /expired/i.test(err.message)
    );

    // 2. Bid after endsAt (now > endsAt) -> rejected
    t.mock.timers.tick(1000);
    await assert.rejects(
      () => auctionService.placeBid('auc-live-1', { pricePerKg: 52 }, 'u-da', 'org-dlr-a'),
      (err) => err.statusCode === 400 && /expired/i.test(err.message)
    );

    // 3. Bid immediately before endsAt (now === endsAt - 1ms) -> accepted
    harness.getState().auctions[0].endsAt = new Date(Date.now() + 1);
    const validBid = await auctionService.placeBid('auc-live-1', { pricePerKg: 52 }, 'u-da', 'org-dlr-a');
    assert.equal(validBid.sequence, 1);

    // 4 & 5. Creation with past or exact-now endsAt rejected (400) before DB writes
    harness.getState().auctions = [];
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const startPastIso = new Date(Date.now() - 120_000).toISOString();
    await assert.rejects(
      () =>
        auctionService.createAuction(
          {
            listingId: 'lst-1',
            startsAt: startPastIso,
            endsAt: pastIso,
            startingPricePerKg: 50,
            minIncrement: 2,
          },
          'org-ind-1'
        ),
      (err) => err.statusCode === 400 && /in the future/i.test(err.message)
    );

    const exactNowIso = new Date(Date.now()).toISOString();
    await assert.rejects(
      () =>
        auctionService.createAuction(
          {
            listingId: 'lst-1',
            startsAt: startPastIso,
            endsAt: exactNowIso,
            startingPricePerKg: 50,
            minIncrement: 2,
          },
          'org-ind-1'
        ),
      (err) => err.statusCode === 400 && /in the future/i.test(err.message)
    );
    assert.equal(harness.getState().auctions.length, 0);

    // 6. Creation with valid future endsAt succeeds
    const created = await auctionService.createAuction(
      {
        listingId: 'lst-1',
        startsAt: new Date(Date.now() + 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3_600_000).toISOString(),
        startingPricePerKg: 50,
        minIncrement: 2,
      },
      'org-ind-1'
    );
    assert.equal(created.status, 'SCHEDULED');
  } finally {
    t.mock.timers.reset();
    harness.restore();
  }
});

test('ISS-009 Cancel Scheduled Auction & Inventory Release + Concurrency (simulated harness)', async () => {
  const f1 = baseFixture();
  f1.auctions[0].status = 'SCHEDULED';
  f1.auctions[0].endsAt = new Date(Date.now() - 60_000); // expired scheduled
  const h1 = installAuctionHarness(f1);

  try {
    // Unauthorized org rejected (403)
    await assert.rejects(
      () => auctionService.cancelAuction('auc-live-1', 'org-ind-2'),
      (err) => err.statusCode === 403
    );

    // Owner cancels expired SCHEDULED -> CANCELLED, Listing -> CANCELLED, stock released
    const cancelled = await auctionService.cancelAuction('auc-live-1', 'org-ind-1');
    const st = h1.getState();
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(st.listings[0].status, 'CANCELLED');
    assert.equal(Number(st.scrapRecords[0].listedQuantityKg), 0);
    assert.equal(Number(st.scrapRecords[0].availableQuantityKg), 1000);
    assert.equal(st.scrapRecords[0].status, 'AVAILABLE');

    // Repeated cancel rejected without double-releasing stock
    await assert.rejects(
      () => auctionService.cancelAuction('auc-live-1', 'org-ind-1'),
      (err) => err.statusCode === 400
    );
    assert.equal(Number(st.scrapRecords[0].availableQuantityKg), 1000);
  } finally {
    h1.restore();
  }

  // LIVE auction cannot be cancelled via cancelAuction
  const f2 = baseFixture();
  const h2 = installAuctionHarness(f2);
  try {
    await assert.rejects(
      () => auctionService.cancelAuction('auc-live-1', 'org-ind-1'),
      (err) => err.statusCode === 400
    );
  } finally {
    h2.restore();
  }

  // Concurrent startAuction + cancelAuction serialize -> only 1 succeeds
  const f3 = baseFixture();
  f3.auctions[0].status = 'SCHEDULED';
  const h3 = installAuctionHarness(f3);
  try {
    const race = await Promise.allSettled([
      auctionService.startAuction('auc-live-1', 'org-ind-1'),
      auctionService.cancelAuction('auc-live-1', 'org-ind-1'),
    ]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(race.filter((r) => r.status === 'rejected').length, 1);
  } finally {
    h3.restore();
  }
});

test('ISS-009 Route & Role Authorization Coverage (requireAuth + allowRoles)', async () => {
  // 1. Unauthenticated request blocked by requireAuth layer on auctionRoutes (401)
  const authLayer = auctionRoutes.stack[0];
  const unauthRes = makeRes();
  let authPassed = false;
  await authLayer.handle({ headers: {} }, unauthRes, () => {
    authPassed = true;
  });
  assert.equal(authPassed, false);
  assert.equal(unauthRes.statusCode, 401);

  const findRouteRoleMiddleware = (method, path) => {
    const layer = auctionRoutes.stack.find(
      (l) => l.route && l.route.path === path && l.route.methods[method]
    );
    assert.ok(layer, `Expected route ${method.toUpperCase()} ${path}`);
    return layer.route.stack[0].handle;
  };

  // 2. Dealer-scoped routes allow DEALER & BUYER, reject INDUSTRY & SUPER_ADMIN (403)
  for (const [method, path] of [
    ['get', '/my-bids'],
    ['get', '/won'],
    ['post', '/:id/bid'],
  ]) {
    const mw = findRouteRoleMiddleware(method, path);

    for (const allowedRole of ['DEALER', 'BUYER']) {
      let ok = false;
      const r = makeRes();
      mw({ user: { role: allowedRole } }, r, () => {
        ok = true;
      });
      assert.equal(ok, true, `${allowedRole} should be allowed on ${method.toUpperCase()} ${path}`);
    }

    for (const deniedRole of ['INDUSTRY', 'SUPER_ADMIN']) {
      let ok = false;
      const r = makeRes();
      mw({ user: { role: deniedRole } }, r, () => {
        ok = true;
      });
      assert.equal(ok, false, `${deniedRole} should be denied on ${method.toUpperCase()} ${path}`);
      assert.equal(r.statusCode, 403);
    }
  }

  // 3. Cancel route allows INDUSTRY & SUPER_ADMIN at route layer, rejects DEALER & BUYER (403)
  const cancelMw = findRouteRoleMiddleware('patch', '/:id/cancel');
  for (const allowedRole of ['INDUSTRY', 'SUPER_ADMIN']) {
    let ok = false;
    cancelMw({ user: { role: allowedRole } }, makeRes(), () => {
      ok = true;
    });
    assert.equal(ok, true);
  }
  for (const deniedRole of ['DEALER', 'BUYER']) {
    let ok = false;
    const r = makeRes();
    cancelMw({ user: { role: deniedRole } }, r, () => {
      ok = true;
    });
    assert.equal(ok, false);
    assert.equal(r.statusCode, 403);
  }
});
