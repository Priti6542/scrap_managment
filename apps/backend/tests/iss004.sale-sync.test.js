import test from 'node:test';
import assert from 'node:assert/strict';

import prisma from '../src/core/lib/prisma.js';
import {
  createQuotation,
  acceptQuotation,
  rejectQuotation,
  getQuotations,
  getQuotationById,
} from '../src/modules/marketplace/quotation/quotation.service.js';
import { validateGetQuotations } from '../src/modules/marketplace/quotation/quotation.validation.js';
import { closeAuction } from '../src/modules/marketplace/auction/auction.service.js';

/**
 * Isolated in-memory transactional Prisma harness.
 * Concurrent transactions interleave initial reads, serialize row writes via lock,
 * enforce @unique Sale constraints, and roll back completely to pre-tx state on error.
 */
function installTransactionalMock(initialState, options = {}) {
  let state = structuredClone(initialState);
  let seq = 1;
  let txChain = Promise.resolve();

  const originals = {
    $transaction: prisma.$transaction,
    organisation: { ...prisma.organisation },
    quotation: { ...prisma.quotation },
    listing: { ...prisma.listing },
    scrapRecord: { ...prisma.scrapRecord },
    auction: { ...prisma.auction },
    bid: { ...prisma.bid },
    sale: { ...prisma.sale },
  };

  function makeApi(db, txHooks = {}) {
    const matchFilter = (row, where = {}) => {
      for (const [k, v] of Object.entries(where)) {
        if (k === 'OR') {
          if (!v.some((sub) => matchFilter(row, sub))) return false;
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          if ('not' in v && row[k] === v.not) return false;
          if ('in' in v && !v.in.includes(row[k])) return false;
        } else if (row[k] !== v) {
          return false;
        }
      }
      return true;
    };

    const attachQuotationRelations = (q, include) => {
      if (!q) return null;
      const copy = structuredClone(q);
      const pickFields = (obj, select) => {
        if (!obj) return null;
        if (!select) return structuredClone(obj);
        const out = {};
        for (const [k, enabled] of Object.entries(select)) {
          if (enabled && k in obj) out[k] = obj[k];
        }
        return out;
      };
      if (include?.listing) {
        const l = db.listings.find((x) => x.id === q.listingId);
        copy.listing = l ? structuredClone(l) : null;
        const scrapInclude = include.listing.include?.scrapRecord;
        if (copy.listing && scrapInclude) {
          const s = db.scrapRecords.find((x) => x.id === l.scrapRecordId);
          copy.listing.scrapRecord = s ? structuredClone(s) : null;
          if (copy.listing.scrapRecord && typeof scrapInclude === 'object' && scrapInclude.include) {
            if (scrapInclude.include.category) {
              const cat = (db.categories || []).find((c) => c.id === s.categoryId);
              copy.listing.scrapRecord.category = pickFields(
                cat,
                typeof scrapInclude.include.category === 'object' ? scrapInclude.include.category.select : null
              );
            }
            if (scrapInclude.include.owner) {
              const owner = (db.organisations || []).find((o) => o.id === s.ownerId);
              copy.listing.scrapRecord.owner = pickFields(
                owner,
                typeof scrapInclude.include.owner === 'object' ? scrapInclude.include.owner.select : null
              );
            }
          }
        }
      }
      if (include?.buyer) {
        const b = (db.organisations || []).find((o) => o.id === q.buyerId);
        copy.buyer = pickFields(
          b,
          typeof include.buyer === 'object' ? include.buyer.select : null
        );
      }
      if (include?.sale) {
        copy.sale = db.sales.find((x) => x.quotationId === q.id) || null;
      }
      return copy;
    };

    const attachAuctionRelations = (a, include) => {
      if (!a) return null;
      const copy = structuredClone(a);
      if (include?.listing) {
        const l = db.listings.find((x) => x.id === a.listingId);
        copy.listing = l ? structuredClone(l) : null;
        if (copy.listing && include.listing.include?.scrapRecord) {
          const s = db.scrapRecords.find((x) => x.id === l.scrapRecordId);
          copy.listing.scrapRecord = s ? structuredClone(s) : null;
        }
      }
      if (include?.currentHighestBid) {
        copy.currentHighestBid = db.bids.find((b) => b.id === a.currentHighestBidId) || null;
      }
      if (include?.winningBid) {
        copy.winningBid = db.bids.find((b) => b.id === a.winningBidId) || null;
      }
      if (include?.sale) {
        copy.sale = db.sales.find((x) => x.auctionId === a.id) || null;
      }
      return copy;
    };

    return {
      organisation: {
        findUnique: async ({ where, select }) => {
          await Promise.resolve();
          const org = (db.organisations || []).find((o) => o.id === where.id);
          if (!org) return null;
          if (!select) return structuredClone(org);
          const out = {};
          for (const [k, enabled] of Object.entries(select)) {
            if (enabled && k in org) out[k] = org[k];
          }
          return out;
        },
      },
      quotation: {
        create: async ({ data }) => {
          await Promise.resolve();
          const row = {
            id: `q-new-${seq++}`,
            ...data,
            pricePerKg: Number(data.pricePerKg.toString()),
            quantityKg: Number(data.quantityKg.toString()),
            totalValue: Number(data.totalValue.toString()),
            createdAt: new Date(),
          };
          db.quotations.push(row);
          return structuredClone(row);
        },
        findUnique: async ({ where, include }) => {
          await Promise.resolve();
          const row = db.quotations.find((q) => q.id === where.id);
          return attachQuotationRelations(row, include);
        },
        findMany: async ({ where = {}, include } = {}) => {
          await Promise.resolve();
          return db.quotations
            .filter((q) => {
              if (where.buyerId && q.buyerId !== where.buyerId) return false;
              if (where.listingId && q.listingId !== where.listingId) return false;
              if (where.status && q.status !== where.status) return false;
              if (where.buyer?.businessType) {
                const b = (db.organisations || []).find((o) => o.id === q.buyerId);
                if (!b || b.businessType !== where.buyer.businessType) return false;
              }
              if (where.listing?.scrapRecord?.ownerId) {
                const l = db.listings.find((x) => x.id === q.listingId);
                const s = l ? db.scrapRecords.find((x) => x.id === l.scrapRecordId) : null;
                if (!s || s.ownerId !== where.listing.scrapRecord.ownerId) return false;
              }
              return true;
            })
            .map((row) => attachQuotationRelations(row, include));
        },
        updateMany: async ({ where, data }) => {
          await Promise.resolve();
          let count = 0;
          for (const q of db.quotations) {
            if (matchFilter(q, where)) {
              Object.assign(q, structuredClone(data));
              count++;
            }
          }
          return { count };
        },
      },
      listing: {
        findUnique: async ({ where, include }) => {
          await Promise.resolve();
          const l = db.listings.find((x) => x.id === where.id);
          if (!l) return null;
          const copy = structuredClone(l);
          if (include?.scrapRecord) {
            const s = db.scrapRecords.find((x) => x.id === l.scrapRecordId);
            copy.scrapRecord = s ? structuredClone(s) : null;
            if (copy.scrapRecord && typeof include.scrapRecord === 'object' && include.scrapRecord.include?.owner) {
              const owner = (db.organisations || []).find((o) => o.id === s.ownerId);
              copy.scrapRecord.owner = owner ? { id: owner.id, businessType: owner.businessType } : null;
            }
          }
          return copy;
        },
        updateMany: async ({ where, data }) => {
          await Promise.resolve();
          let count = 0;
          for (const l of db.listings) {
            if (matchFilter(l, where)) {
              Object.assign(l, structuredClone(data));
              count++;
            }
          }
          return { count };
        },
        update: async ({ where, data }) => {
          await Promise.resolve();
          const l = db.listings.find((x) => x.id === where.id);
          if (!l) throw new Error('Listing not found');
          Object.assign(l, structuredClone(data));
          return structuredClone(l);
        },
      },
      scrapRecord: {
        findUnique: async ({ where, include }) => {
          await Promise.resolve();
          const s = db.scrapRecords.find((x) => x.id === where.id);
          if (!s) return null;
          const copy = structuredClone(s);
          if (include?.owner) {
            copy.owner = db.organisations.find((o) => o.id === s.ownerId) || null;
          }
          return copy;
        },
        update: async ({ where, data }) => {
          await Promise.resolve();
          if (txHooks.failOnScrapUpdate) {
            throw new Error('Simulated DB write failure during ScrapRecord update');
          }
          const s = db.scrapRecords.find((x) => x.id === where.id);
          if (!s) throw new Error('ScrapRecord not found');
          for (const [k, v] of Object.entries(data)) {
            s[k] = v && typeof v === 'object' && 'toString' in v ? Number(v.toString()) : v;
          }
          return structuredClone(s);
        },
      },
      auction: {
        findUnique: async ({ where, include }) => {
          await Promise.resolve();
          const a = db.auctions.find((x) => x.id === where.id);
          return attachAuctionRelations(a, include);
        },
        updateMany: async ({ where, data }) => {
          await Promise.resolve();
          let count = 0;
          for (const a of db.auctions) {
            if (matchFilter(a, where)) {
              Object.assign(a, structuredClone(data));
              count++;
            }
          }
          return { count };
        },
      },
      bid: {
        findUnique: async ({ where }) => {
          await Promise.resolve();
          const b = db.bids.find((x) => x.id === where.id);
          return b ? structuredClone(b) : null;
        },
        update: async ({ where, data }) => {
          await Promise.resolve();
          const b = db.bids.find((x) => x.id === where.id);
          if (!b) throw new Error('Bid not found');
          Object.assign(b, structuredClone(data));
          return structuredClone(b);
        },
        updateMany: async ({ where, data }) => {
          await Promise.resolve();
          let count = 0;
          for (const b of db.bids) {
            if (matchFilter(b, where)) {
              Object.assign(b, structuredClone(data));
              count++;
            }
          }
          return { count };
        },
      },
      sale: {
        findFirst: async ({ where }) => {
          await Promise.resolve();
          const s = db.sales.find((x) => matchFilter(x, where));
          return s ? structuredClone(s) : null;
        },
        create: async ({ data }) => {
          await Promise.resolve();
          if (db.sales.some((s) => s.listingId === data.listingId)) {
            const err = new Error('Unique constraint failed on Sale.listingId');
            err.code = 'P2002';
            throw err;
          }
          if (data.quotationId && db.sales.some((s) => s.quotationId === data.quotationId)) {
            const err = new Error('Unique constraint failed on Sale.quotationId');
            err.code = 'P2002';
            throw err;
          }
          if (data.auctionId && db.sales.some((s) => s.auctionId === data.auctionId)) {
            const err = new Error('Unique constraint failed on Sale.auctionId');
            err.code = 'P2002';
            throw err;
          }
          if (data.bidId && db.sales.some((s) => s.bidId === data.bidId)) {
            const err = new Error('Unique constraint failed on Sale.bidId');
            err.code = 'P2002';
            throw err;
          }

          const row = {
            id: `sale-${seq++}`,
            ...data,
            quantityKg: Number(data.quantityKg.toString()),
            pricePerKg: Number(data.pricePerKg.toString()),
            totalValue: Number(data.totalValue.toString()),
          };
          db.sales.push(row);

          if (txHooks.failAfterSaleCreate) {
            throw new Error('Simulated failure after Sale.create');
          }

          return structuredClone(row);
        },
      },
    };
  }

  function bindRoot() {
    const rootApi = makeApi(state);
    Object.assign(prisma.organisation, rootApi.organisation);
    Object.assign(prisma.quotation, rootApi.quotation);
    Object.assign(prisma.listing, rootApi.listing);
    Object.assign(prisma.scrapRecord, rootApi.scrapRecord);
    Object.assign(prisma.auction, rootApi.auction);
    Object.assign(prisma.bid, rootApi.bid);
    Object.assign(prisma.sale, rootApi.sale);
  }

  bindRoot();

  // Serializes transaction commit/rollback like PostgreSQL row locks while pre-tx reads run concurrently
  prisma.$transaction = (fn) => {
    const run = txChain.then(async () => {
      const snapshot = structuredClone(state);
      const txApi = makeApi(state, options);
      try {
        const res = await fn(txApi);
        bindRoot();
        return res;
      } catch (err) {
        state = snapshot;
        bindRoot();
        throw err;
      }
    });
    txChain = run.catch(() => {});
    return run;
  };

  return {
    getState: () => state,
    restore: () => {
      prisma.$transaction = originals.$transaction;
      Object.assign(prisma.organisation, originals.organisation);
      Object.assign(prisma.quotation, originals.quotation);
      Object.assign(prisma.listing, originals.listing);
      Object.assign(prisma.scrapRecord, originals.scrapRecord);
      Object.assign(prisma.auction, originals.auction);
      Object.assign(prisma.bid, originals.bid);
      Object.assign(prisma.sale, originals.sale);
    },
  };
}

function baseQuotationFixture() {
  return {
    organisations: [
      { id: 'org-ind-1', businessType: 'INDUSTRY' },
      { id: 'org-dlr-1', businessType: 'DEALER' },
      { id: 'org-dlr-2', businessType: 'DEALER' },
    ],
    scrapRecords: [
      {
        id: 'scrap-1',
        ownerId: 'org-ind-1',
        totalQuantityKg: 1000,
        listedQuantityKg: 600,
        soldQuantityKg: 0,
        availableQuantityKg: 400,
        status: 'PARTIALLY_LISTED',
      },
    ],
    listings: [
      {
        id: 'lst-1',
        scrapRecordId: 'scrap-1',
        sellingMode: 'QUOTATION',
        quantityKg: 600,
        status: 'PUBLISHED',
      },
    ],
    quotations: [
      {
        id: 'q-1',
        listingId: 'lst-1',
        buyerId: 'org-dlr-1',
        pricePerKg: 55,
        quantityKg: 600,
        totalValue: 33000,
        status: 'SUBMITTED',
        validUntil: null,
      },
      {
        id: 'q-2',
        listingId: 'lst-1',
        buyerId: 'org-dlr-2',
        pricePerKg: 50,
        quantityKg: 600,
        totalValue: 30000,
        status: 'SUBMITTED',
        validUntil: null,
      },
    ],
    auctions: [],
    bids: [],
    sales: [],
  };
}

function baseAuctionFixture() {
  return {
    organisations: [
      { id: 'org-ind-1', businessType: 'INDUSTRY' },
      { id: 'org-dlr-1', businessType: 'DEALER' },
      { id: 'org-dlr-2', businessType: 'DEALER' },
    ],
    scrapRecords: [
      {
        id: 'scrap-auc-1',
        ownerId: 'org-ind-1',
        totalQuantityKg: 1000,
        listedQuantityKg: 700,
        soldQuantityKg: 0,
        availableQuantityKg: 300,
        status: 'PARTIALLY_LISTED',
      },
    ],
    listings: [
      {
        id: 'lst-auc-1',
        scrapRecordId: 'scrap-auc-1',
        sellingMode: 'AUCTION',
        quantityKg: 700,
        status: 'PUBLISHED',
      },
    ],
    quotations: [],
    auctions: [
      {
        id: 'auc-1',
        listingId: 'lst-auc-1',
        status: 'LIVE',
        currentHighestBidId: 'bid-2',
        winningBidId: null,
      },
    ],
    bids: [
      { id: 'bid-1', auctionId: 'auc-1', bidderId: 'org-dlr-1', pricePerKg: 50, status: 'OUTBID' },
      { id: 'bid-2', auctionId: 'auc-1', bidderId: 'org-dlr-2', pricePerKg: 60, status: 'PLACED' },
    ],
    sales: [],
  };
}

test('ISS-004 A1: Valid quotation acceptance creates 1 Sale, updates soldQuantityKg, statuses & rejects repeated accept', async () => {
  const mock = installTransactionalMock(baseQuotationFixture());
  try {
    const res = await acceptQuotation('q-1', 'org-ind-1', 'user-ind-1');
    const st = mock.getState();

    assert.equal(res.status, 'ACCEPTED');
    assert.equal(st.sales.length, 1);
    assert.equal(st.sales[0].quotationId, 'q-1');
    assert.equal(st.sales[0].listingId, 'lst-1');
    assert.equal(st.sales[0].sellerId, 'org-ind-1');
    assert.equal(st.sales[0].buyerId, 'org-dlr-1');
    assert.equal(st.sales[0].sellerType, 'INDUSTRY');
    assert.equal(st.sales[0].quantityKg, 600);
    assert.equal(st.sales[0].pricePerKg, 55);
    assert.equal(st.sales[0].totalValue, 33000);
    assert.equal(st.sales[0].acceptedByUserId, 'user-ind-1');

    assert.equal(st.scrapRecords[0].soldQuantityKg, 600);
    assert.equal(st.scrapRecords[0].listedQuantityKg, 0);
    assert.equal(st.scrapRecords[0].availableQuantityKg, 400);
    assert.equal(st.scrapRecords[0].status, 'AVAILABLE');
    assert.equal(st.listings[0].status, 'OFFER_ACCEPTED');
    assert.equal(st.quotations.find((q) => q.id === 'q-2').status, 'REJECTED');

    await assert.rejects(() => acceptQuotation('q-1', 'org-ind-1', 'user-ind-1'));
    assert.equal(st.sales.length, 1);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 600);
  } finally {
    mock.restore();
  }
});

test('ISS-004 A2: Partial quotation sale reconciles sold & remaining available quantities accurately', async () => {
  const fixture = baseQuotationFixture();
  fixture.quotations[0].quantityKg = 450;
  fixture.quotations[0].totalValue = 24750;
  const mock = installTransactionalMock(fixture);
  try {
    await acceptQuotation('q-1', 'org-ind-1');
    const st = mock.getState();
    assert.equal(st.sales.length, 1);
    assert.equal(st.sales[0].quantityKg, 450);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 450);
    assert.equal(st.scrapRecords[0].listedQuantityKg, 0);
    assert.equal(st.scrapRecords[0].availableQuantityKg, 550);
  } finally {
    mock.restore();
  }
});

test('ISS-004 A3: Invalid quotation status, invalid quantity, or excessive quantity creates zero Sales', async () => {
  let fixture = baseQuotationFixture();
  fixture.quotations[0].status = 'REJECTED';
  let mock = installTransactionalMock(fixture);
  try {
    await assert.rejects(() => acceptQuotation('q-1', 'org-ind-1'));
    assert.equal(mock.getState().sales.length, 0);
    assert.equal(mock.getState().scrapRecords[0].soldQuantityKg, 0);
  } finally {
    mock.restore();
  }

  fixture = baseQuotationFixture();
  fixture.quotations[0].quantityKg = 0;
  mock = installTransactionalMock(fixture);
  try {
    await assert.rejects(() => acceptQuotation('q-1', 'org-ind-1'));
    assert.equal(mock.getState().sales.length, 0);
  } finally {
    mock.restore();
  }

  fixture = baseQuotationFixture();
  fixture.scrapRecords[0].soldQuantityKg = 500;
  fixture.quotations[0].quantityKg = 600;
  mock = installTransactionalMock(fixture);
  try {
    await assert.rejects(() => acceptQuotation('q-1', 'org-ind-1'));
    assert.equal(mock.getState().sales.length, 0);
    assert.equal(mock.getState().scrapRecords[0].soldQuantityKg, 500);
    assert.equal(mock.getState().quotations[0].status, 'SUBMITTED');
  } finally {
    mock.restore();
  }
});

test('ISS-004 B1: Valid auction closure creates 1 Sale, updates soldQuantityKg, statuses & rejects repeat', async () => {
  const mock = installTransactionalMock(baseAuctionFixture());
  try {
    const res = await closeAuction('auc-1', 'org-ind-1', 'user-ind-1');
    const st = mock.getState();

    assert.equal(res.status, 'CLOSED_WITH_WINNER');
    assert.equal(st.sales.length, 1);
    assert.equal(st.sales[0].auctionId, 'auc-1');
    assert.equal(st.sales[0].bidId, 'bid-2');
    assert.equal(st.sales[0].listingId, 'lst-auc-1');
    assert.equal(st.sales[0].sellerId, 'org-ind-1');
    assert.equal(st.sales[0].buyerId, 'org-dlr-2');
    assert.equal(st.sales[0].sellerType, 'INDUSTRY');
    assert.equal(st.sales[0].quantityKg, 700);
    assert.equal(st.sales[0].pricePerKg, 60);
    assert.equal(st.sales[0].totalValue, 42000);

    assert.equal(st.scrapRecords[0].soldQuantityKg, 700);
    assert.equal(st.scrapRecords[0].listedQuantityKg, 0);
    assert.equal(st.scrapRecords[0].availableQuantityKg, 300);
    assert.equal(st.bids.find((b) => b.id === 'bid-2').status, 'WON');
    assert.equal(st.bids.find((b) => b.id === 'bid-1').status, 'LOST');
    assert.equal(st.listings[0].status, 'BIDDING_CLOSED');

    await assert.rejects(() => closeAuction('auc-1', 'org-ind-1', 'user-ind-1'));
    assert.equal(st.sales.length, 1);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 700);
  } finally {
    mock.restore();
  }
});

test('ISS-004 B2: Auction without winning bid, mismatched bid, or excessive qty creates zero Sales', async () => {
  let fixture = baseAuctionFixture();
  fixture.auctions[0].currentHighestBidId = null;
  let mock = installTransactionalMock(fixture);
  try {
    const res = await closeAuction('auc-1', 'org-ind-1');
    assert.equal(res.status, 'CLOSED_NO_WINNER');
    assert.equal(mock.getState().sales.length, 0);
    assert.equal(mock.getState().scrapRecords[0].soldQuantityKg, 0);
  } finally {
    mock.restore();
  }

  fixture = baseAuctionFixture();
  fixture.bids[1].auctionId = 'other-auction';
  mock = installTransactionalMock(fixture);
  try {
    await assert.rejects(() => closeAuction('auc-1', 'org-ind-1'), /does not belong to this auction/);
    assert.equal(mock.getState().sales.length, 0);
    assert.equal(mock.getState().auctions[0].status, 'LIVE');
  } finally {
    mock.restore();
  }

  fixture = baseAuctionFixture();
  fixture.scrapRecords[0].soldQuantityKg = 400;
  mock = installTransactionalMock(fixture);
  try {
    await assert.rejects(() => closeAuction('auc-1', 'org-ind-1'));
    assert.equal(mock.getState().sales.length, 0);
    assert.equal(mock.getState().scrapRecords[0].soldQuantityKg, 400);
    assert.equal(mock.getState().auctions[0].status, 'LIVE');
  } finally {
    mock.restore();
  }
});

test('ISS-004 C: Atomicity rollback leaves zero partial Sale, zero soldQuantityKg change, and original statuses', async () => {
  const qMock = installTransactionalMock(baseQuotationFixture(), { failAfterSaleCreate: true });
  try {
    await assert.rejects(() => acceptQuotation('q-1', 'org-ind-1'), /Simulated failure after Sale.create/);
    const st = qMock.getState();
    assert.equal(st.sales.length, 0);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 0);
    assert.equal(st.scrapRecords[0].listedQuantityKg, 600);
    assert.equal(st.quotations[0].status, 'SUBMITTED');
    assert.equal(st.quotations[1].status, 'SUBMITTED');
    assert.equal(st.listings[0].status, 'PUBLISHED');
  } finally {
    qMock.restore();
  }

  const aMock = installTransactionalMock(baseAuctionFixture(), { failAfterSaleCreate: true });
  try {
    await assert.rejects(() => closeAuction('auc-1', 'org-ind-1'), /Simulated failure after Sale.create/);
    const st = aMock.getState();
    assert.equal(st.sales.length, 0);
    assert.equal(st.scrapRecords[0].soldQuantityKg, 0);
    assert.equal(st.auctions[0].status, 'LIVE');
    assert.equal(st.auctions[0].winningBidId, null);
    assert.equal(st.bids[1].status, 'PLACED');
    assert.equal(st.listings[0].status, 'PUBLISHED');
  } finally {
    aMock.restore();
  }
});

test('ISS-004 D: Concurrent quotation acceptances and concurrent auction closures create at most 1 Sale', async () => {
  const qMockSame = installTransactionalMock(baseQuotationFixture());
  try {
    const outcomes = await Promise.allSettled([
      acceptQuotation('q-1', 'org-ind-1', 'u1'),
      acceptQuotation('q-1', 'org-ind-1', 'u1'),
    ]);
    const okCount = outcomes.filter((r) => r.status === 'fulfilled').length;
    assert.equal(okCount, 1);
    assert.equal(qMockSame.getState().sales.length, 1);
    assert.equal(qMockSame.getState().scrapRecords[0].soldQuantityKg, 600);
  } finally {
    qMockSame.restore();
  }

  const qMockDiff = installTransactionalMock(baseQuotationFixture());
  try {
    const outcomes = await Promise.allSettled([
      acceptQuotation('q-1', 'org-ind-1', 'u1'),
      acceptQuotation('q-2', 'org-ind-1', 'u1'),
    ]);
    const okCount = outcomes.filter((r) => r.status === 'fulfilled').length;
    assert.equal(okCount, 1);
    assert.equal(qMockDiff.getState().sales.length, 1);
    assert.equal(qMockDiff.getState().scrapRecords[0].soldQuantityKg, 600);
  } finally {
    qMockDiff.restore();
  }

  const aMockSame = installTransactionalMock(baseAuctionFixture());
  try {
    const outcomes = await Promise.allSettled([
      closeAuction('auc-1', 'org-ind-1', 'u1'),
      closeAuction('auc-1', 'org-ind-1', 'u1'),
    ]);
    const okCount = outcomes.filter((r) => r.status === 'fulfilled').length;
    assert.equal(okCount, 1);
    assert.equal(aMockSame.getState().sales.length, 1);
    assert.equal(aMockSame.getState().scrapRecords[0].soldQuantityKg, 700);
  } finally {
    aMockSame.restore();
  }
});

function dealerBuyerQuotationFixture() {
  return {
    organisations: [
      { id: 'org-ind-1', companyName: 'Apex Steel', businessType: 'INDUSTRY', city: 'Pune', state: 'MH', gstNumber: 'SECRET-GST-IND', contactName: 'Ind Contact', contactPhone: '9000000001' },
      { id: 'org-dlr-1', companyName: 'Metro Dealers', businessType: 'DEALER', city: 'Mumbai', state: 'MH', gstNumber: 'SECRET-GST-D1', contactName: 'Dealer 1', contactPhone: '9000000002' },
      { id: 'org-dlr-2', companyName: 'Green Loop Dealers', businessType: 'DEALER', city: 'Thane', state: 'MH', gstNumber: 'SECRET-GST-D2', contactName: 'Dealer 2', contactPhone: '9000000003' },
      { id: 'org-buy-1', companyName: 'Eco Foundries', businessType: 'BUYER', city: 'Surat', state: 'GJ', gstNumber: 'SECRET-GST-B1', contactName: 'Buyer One', contactPhone: '9888877777' },
    ],
    categories: [
      { id: 'cat-steel', name: 'Steel', isActive: true },
      { id: 'cat-copper', name: 'Copper', isActive: true },
    ],
    scrapRecords: [
      { id: 'scr-ind', ownerId: 'org-ind-1', categoryId: 'cat-steel', description: 'Industry Steel', totalQuantityKg: 1000, listedQuantityKg: 500, soldQuantityKg: 0, availableQuantityKg: 500, status: 'PARTIALLY_LISTED' },
      { id: 'scr-d1', ownerId: 'org-dlr-1', categoryId: 'cat-copper', description: 'Dealer 1 Copper', totalQuantityKg: 800, listedQuantityKg: 400, soldQuantityKg: 0, availableQuantityKg: 400, status: 'PARTIALLY_LISTED' },
      { id: 'scr-d2', ownerId: 'org-dlr-2', categoryId: 'cat-copper', description: 'Dealer 2 Copper', totalQuantityKg: 600, listedQuantityKg: 300, soldQuantityKg: 0, availableQuantityKg: 300, status: 'PARTIALLY_LISTED' },
    ],
    listings: [
      { id: 'lst-ind', scrapRecordId: 'scr-ind', sellingMode: 'QUOTATION', quantityKg: 500, status: 'PUBLISHED' },
      { id: 'lst-d1', scrapRecordId: 'scr-d1', sellingMode: 'QUOTATION', quantityKg: 400, status: 'PUBLISHED' },
      { id: 'lst-d2', scrapRecordId: 'scr-d2', sellingMode: 'QUOTATION', quantityKg: 300, status: 'PUBLISHED' },
    ],
    quotations: [
      // Submitted by DEALER 1 to INDUSTRY
      { id: 'q-d1-to-ind', listingId: 'lst-ind', buyerId: 'org-dlr-1', pricePerKg: 55, quantityKg: 500, totalValue: 27500, status: 'SUBMITTED', validUntil: null },
      // Submitted by DEALER 2 to INDUSTRY
      { id: 'q-d2-to-ind', listingId: 'lst-ind', buyerId: 'org-dlr-2', pricePerKg: 58, quantityKg: 500, totalValue: 29000, status: 'SUBMITTED', validUntil: null },
      // Submitted by BUYER 1 to DEALER 1 (received offer for Dealer 1)
      { id: 'q-buy-to-d1', listingId: 'lst-d1', buyerId: 'org-buy-1', pricePerKg: 95, quantityKg: 400, totalValue: 38000, status: 'SUBMITTED', validUntil: null },
      // Submitted by BUYER 1 to DEALER 1 (second offer, e.g. for reject/withdrawn checks)
      { id: 'q-buy-to-d1-alt', listingId: 'lst-d1', buyerId: 'org-buy-1', pricePerKg: 90, quantityKg: 400, totalValue: 36000, status: 'SUBMITTED', validUntil: null },
      // Submitted by BUYER 1 to DEALER 2 (received offer for Dealer 2)
      { id: 'q-buy-to-d2', listingId: 'lst-d2', buyerId: 'org-buy-1', pricePerKg: 92, quantityKg: 300, totalValue: 27600, status: 'SUBMITTED', validUntil: null },
    ],
    auctions: [],
    bids: [],
    sales: [],
  };
}

test('ISS-010 Quotation Relations, Validation & Dealer Scope API', async () => {
  const makeValRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (p) => { res.body = p; return res; };
    return res;
  };

  // Validation: sent, received, omitted accepted; invalid rejected (400)
  for (const q of [{ scope: 'sent' }, { scope: 'received' }, {}]) {
    let passed = false;
    const req = { query: q };
    validateGetQuotations(req, makeValRes(), () => { passed = true; });
    assert.equal(passed, true);
  }
  const badRes = makeValRes();
  let badPassed = false;
  validateGetQuotations({ query: { scope: 'all' } }, badRes, () => { badPassed = true; });
  assert.equal(badPassed, false);
  assert.equal(badRes.statusCode, 400);

  const mock = installTransactionalMock(dealerBuyerQuotationFixture());
  try {
    // 1. Dealer omitted scope defaults to sent
    const d1Omitted = await getQuotations({}, 'org-dlr-1', 'DEALER');
    assert.deepEqual(d1Omitted.map((q) => q.id), ['q-d1-to-ind']);

    // 2. Dealer scope=sent returns only own submitted quotations + safe owner/category relations
    const d1Sent = await getQuotations({ scope: 'sent' }, 'org-dlr-1', 'DEALER');
    assert.deepEqual(d1Sent.map((q) => q.id), ['q-d1-to-ind']);
    assert.equal(d1Sent[0].listing.scrapRecord.category.name, 'Steel');
    assert.equal(d1Sent[0].listing.scrapRecord.owner.companyName, 'Apex Steel');
    assert.equal(d1Sent[0].listing.scrapRecord.owner.businessType, 'INDUSTRY');
    assert.equal(d1Sent[0].listing.scrapRecord.owner.gstNumber, undefined);

    // 3. Dealer scope=received returns ONLY Buyer quotations on own listings (isolated from Dealer 2)
    const d1Received = await getQuotations({ scope: 'received' }, 'org-dlr-1', 'DEALER');
    assert.deepEqual(d1Received.map((q) => q.id), ['q-buy-to-d1', 'q-buy-to-d1-alt']);
    assert.equal(d1Received[0].listing.scrapRecord.category.name, 'Copper');
    assert.equal(d1Received[0].listing.scrapRecord.owner.companyName, 'Metro Dealers');
    assert.equal(d1Received[0].buyer.companyName, 'Eco Foundries');
    assert.equal(d1Received[0].buyer.contactPhone, '9888877777');

    // 4. getQuotationById includes category, owner, buyer without sensitive fields
    const detail = await getQuotationById('q-buy-to-d1', 'org-dlr-1', 'DEALER');
    assert.equal(detail.listing.scrapRecord.category.name, 'Copper');
    assert.equal(detail.listing.scrapRecord.owner.companyName, 'Metro Dealers');
    assert.equal(detail.listing.scrapRecord.owner.gstNumber, undefined);
    assert.equal(detail.buyer.companyName, 'Eco Foundries');

    // 5. Industry and Buyer behavior unchanged (including Buyer passing scope=received cannot see Dealer-received offers)
    const indQuotes = await getQuotations({}, 'org-ind-1', 'INDUSTRY');
    assert.deepEqual(indQuotes.map((q) => q.id), ['q-d1-to-ind', 'q-d2-to-ind']);

    const buyerQuotes = await getQuotations({ scope: 'received' }, 'org-buy-1', 'BUYER');
    assert.deepEqual(buyerQuotes.map((q) => q.id), ['q-buy-to-d1', 'q-buy-to-d1-alt', 'q-buy-to-d2']);
  } finally {
    mock.restore();
  }
});

test('ISS-010 Dealer Accept & Reject Received Buyer Quotations: Sale sync, cross-dealer block & concurrency', async () => {
  const mock = installTransactionalMock(dealerBuyerQuotationFixture());
  try {
    // 1. Dealer 1 cannot accept/reject Dealer 2 quotation (403)
    await assert.rejects(
      () => acceptQuotation('q-buy-to-d2', 'org-dlr-1', 'u-d1'),
      (err) => err.statusCode === 403
    );
    await assert.rejects(
      () => rejectQuotation('q-buy-to-d2', 'org-dlr-1'),
      (err) => err.statusCode === 403
    );

    // 2. Dealer 1 rejects alternate offer cleanly
    const rejected = await rejectQuotation('q-buy-to-d1-alt', 'org-dlr-1');
    assert.equal(rejected.status, 'REJECTED');
    await assert.rejects(
      () => acceptQuotation('q-buy-to-d1-alt', 'org-dlr-1', 'u-d1'),
      /not in SUBMITTED state/
    );

    // 3. Concurrent Dealer 1 acceptances of q-buy-to-d1 create max 1 Sale & reconcile inventory once
    const race = await Promise.allSettled([
      acceptQuotation('q-buy-to-d1', 'org-dlr-1', 'u-d1'),
      acceptQuotation('q-buy-to-d1', 'org-dlr-1', 'u-d1'),
    ]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(race.filter((r) => r.status === 'rejected').length, 1);

    const st = mock.getState();
    assert.equal(st.sales.length, 1);
    assert.equal(st.sales[0].sellerId, 'org-dlr-1');
    assert.equal(st.sales[0].buyerId, 'org-buy-1');
    assert.equal(st.sales[0].sellerType, 'DEALER');
    assert.equal(st.sales[0].totalValue.toString(), '38000');

    const scrD1 = st.scrapRecords.find((s) => s.id === 'scr-d1');
    assert.equal(Number(scrD1.soldQuantityKg), 400);
    assert.equal(Number(scrD1.listedQuantityKg), 0);
    assert.equal(Number(scrD1.availableQuantityKg), 400);
  } finally {
    mock.restore();
  }
});

test('ISS-010 Final Business Flow: Industry -> Dealer -> Buyer quotation rules & received offer filtering', async () => {
  const fixture = dealerBuyerQuotationFixture();
  fixture.scrapRecords.push({
    id: 'scr-buy-1',
    ownerId: 'org-buy-1',
    categoryId: 'cat-copper',
    description: 'Buyer Owned Scrap',
    totalQuantityKg: 300,
    listedQuantityKg: 100,
    soldQuantityKg: 0,
    availableQuantityKg: 200,
    status: 'PARTIALLY_LISTED',
  });
  fixture.listings.push({
    id: 'lst-buy-1',
    scrapRecordId: 'scr-buy-1',
    sellingMode: 'QUOTATION',
    quantityKg: 100,
    status: 'PUBLISHED',
  });
  // Legacy/stale mismatched rows to confirm backend getQuotations filters strictly by buyer businessType
  fixture.quotations.push(
    { id: 'q-stale-dlr-to-d1', listingId: 'lst-d1', buyerId: 'org-dlr-2', pricePerKg: 99, quantityKg: 100, totalValue: 9900, status: 'SUBMITTED', validUntil: null },
    { id: 'q-stale-buy-to-ind', listingId: 'lst-ind', buyerId: 'org-buy-1', pricePerKg: 60, quantityKg: 100, totalValue: 6000, status: 'SUBMITTED', validUntil: null }
  );

  const mock = installTransactionalMock(fixture);
  try {
    // Allowed: DEALER submits quotation on INDUSTRY listing
    const dToInd = await createQuotation(
      { listingId: 'lst-ind', pricePerKg: 57, quantityKg: 200, paymentTerms: 'ADVANCE' },
      'u-d1',
      'org-dlr-1'
    );
    assert.equal(dToInd.buyerId, 'org-dlr-1');

    // Blocked (403): BUYER cannot submit quotation on INDUSTRY listing
    await assert.rejects(
      () => createQuotation({ listingId: 'lst-ind', pricePerKg: 62, quantityKg: 200 }, 'u-b1', 'org-buy-1'),
      (err) => err.statusCode === 403 && /Only DEALER/i.test(err.message)
    );

    // Allowed: BUYER submits quotation on DEALER listing
    const bToDlr = await createQuotation(
      { listingId: 'lst-d1', pricePerKg: 96, quantityKg: 100, paymentTerms: 'ON_PICKUP' },
      'u-b1',
      'org-buy-1'
    );
    assert.equal(bToDlr.buyerId, 'org-buy-1');

    // Blocked (403): DEALER cannot submit quotation on another DEALER listing
    await assert.rejects(
      () => createQuotation({ listingId: 'lst-d1', pricePerKg: 97, quantityKg: 100 }, 'u-d2', 'org-dlr-2'),
      (err) => err.statusCode === 403 && /Only BUYER/i.test(err.message)
    );

    // Blocked (403): BUYER-owned listing cannot receive quotations from DEALER or INDUSTRY
    await assert.rejects(
      () => createQuotation({ listingId: 'lst-buy-1', pricePerKg: 80, quantityKg: 50 }, 'u-d1', 'org-dlr-1'),
      (err) => err.statusCode === 403 && /BUYER-owned/i.test(err.message)
    );
    await assert.rejects(
      () => createQuotation({ listingId: 'lst-buy-1', pricePerKg: 80, quantityKg: 50 }, 'u-i1', 'org-ind-1'),
      (err) => err.statusCode === 403 && /BUYER-owned/i.test(err.message)
    );

    // Blocked (403): Self-quotation remains forbidden
    await assert.rejects(
      () => createQuotation({ listingId: 'lst-d1', pricePerKg: 95, quantityKg: 100 }, 'u-d1', 'org-dlr-1'),
      (err) => err.statusCode === 403 && /own listing/i.test(err.message)
    );

    // DEALER scope=received returns ONLY BUYER quotations (excludes q-stale-dlr-to-d1)
    const d1Received = await getQuotations({ scope: 'received' }, 'org-dlr-1', 'DEALER');
    assert.equal(d1Received.some((q) => q.id === 'q-stale-dlr-to-d1'), false);
    assert.equal(d1Received.every((q) => q.buyer?.businessType === 'BUYER'), true);
    assert.equal(d1Received.some((q) => q.id === bToDlr.id), true);

    // INDUSTRY getQuotations returns ONLY DEALER quotations (excludes q-stale-buy-to-ind)
    const indReceived = await getQuotations({}, 'org-ind-1', 'INDUSTRY');
    assert.equal(indReceived.some((q) => q.id === 'q-stale-buy-to-ind'), false);
    assert.equal(indReceived.every((q) => q.buyer?.businessType === 'DEALER'), true);

    // INDUSTRY accepts DEALER quotation -> creates Sale & syncs inventory
    const acceptedInd = await acceptQuotation('q-d1-to-ind', 'org-ind-1', 'u-i1');
    assert.equal(acceptedInd.status, 'ACCEPTED');
    const indScrap = mock.getState().scrapRecords.find((s) => s.id === 'scr-ind');
    assert.equal(Number(indScrap.soldQuantityKg), 500);
    assert.equal(Number(indScrap.listedQuantityKg), 0);
  } finally {
    mock.restore();
  }
});
