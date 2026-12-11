import test from 'node:test';
import assert from 'node:assert/strict';

import prisma from '../src/core/lib/prisma.js';
import * as scrapService from '../src/modules/scrap/scrap.service.js';
import * as scrapController from '../src/modules/scrap/scrap.controller.js';
import {
  getListingsService,
  getListingByIdService,
} from '../src/modules/marketplace/listings/listing.service.js';
import {
  getAuctions as getAuctionsService,
  getAuctionById as getAuctionByIdService,
} from '../src/modules/marketplace/auction/auction.service.js';
import { allowRoles } from '../src/core/middlewares/role.middleware.js';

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

const SAMPLE_LISTINGS = [
  {
    id: 'lst-draft-ind-a',
    scrapRecordId: 'scr-ind-a',
    sellingMode: 'QUOTATION',
    status: 'DRAFT',
    quantityKg: 500,
    scrapRecord: {
      id: 'scr-ind-a',
      ownerId: 'org-ind-a',
      categoryId: 'cat-steel',
      owner: { id: 'org-ind-a', businessType: 'INDUSTRY' },
    },
  },
  {
    id: 'lst-pub-ind-a',
    scrapRecordId: 'scr-ind-a',
    sellingMode: 'QUOTATION',
    status: 'PUBLISHED',
    quantityKg: 300,
    scrapRecord: {
      id: 'scr-ind-a',
      ownerId: 'org-ind-a',
      categoryId: 'cat-steel',
      owner: { id: 'org-ind-a', businessType: 'INDUSTRY' },
    },
  },
  {
    id: 'lst-pub-dlr-1',
    scrapRecordId: 'scr-dlr-1',
    sellingMode: 'AUCTION',
    status: 'PUBLISHED',
    quantityKg: 200,
    scrapRecord: {
      id: 'scr-dlr-1',
      ownerId: 'org-dlr-1',
      categoryId: 'cat-copper',
      owner: { id: 'org-dlr-1', businessType: 'DEALER' },
    },
  },
];

function matchesWhere(item, where = {}) {
  if (where.status) {
    if (typeof where.status === 'string' && item.status !== where.status) return false;
    if (where.status.not && item.status === where.status.not) return false;
  }
  if (where.sellingMode && item.sellingMode !== where.sellingMode) return false;
  if (where.scrapRecord) {
    if (where.scrapRecord.ownerId && item.scrapRecord.ownerId !== where.scrapRecord.ownerId) return false;
    if (where.scrapRecord.categoryId && item.scrapRecord.categoryId !== where.scrapRecord.categoryId) return false;
    if (where.scrapRecord.owner?.businessType && item.scrapRecord.owner?.businessType !== where.scrapRecord.owner.businessType) return false;
  }
  if (where.OR) {
    const any = where.OR.some((clause) => matchesWhere(item, clause));
    if (!any) return false;
  }
  return true;
}

test('ISS-003 Scrap API: cross-org ownership isolation & missing org guard', async () => {
  const origFindUnique = prisma.scrapRecord.findUnique;
  prisma.scrapRecord.findUnique = async ({ where }) => {
    if (where.id === 'scr-ind-b') {
      return { id: 'scr-ind-b', ownerId: 'org-ind-b', description: 'Industry B steel' };
    }
    if (where.id === 'scr-ind-a') {
      return { id: 'scr-ind-a', ownerId: 'org-ind-a', description: 'Industry A copper' };
    }
    return null;
  };

  try {
    // Industry A accessing own scrap -> allowed
    const ownScrap = await scrapService.getScrapById('scr-ind-a', 'org-ind-a');
    assert.equal(ownScrap.id, 'scr-ind-a');

    // Industry A accessing Industry B's scrap -> 403
    await assert.rejects(
      () => scrapService.getScrapById('scr-ind-b', 'org-ind-a'),
      (err) => err.statusCode === 403
    );

    // Non-existent scrap -> 404
    await assert.rejects(
      () => scrapService.getScrapById('scr-missing', 'org-ind-a'),
      (err) => err.statusCode === 404
    );

    // Missing organisationId on controller -> 403
    const reqNoOrg = { params: { id: 'scr-ind-b' }, user: { id: 'u1', role: 'INDUSTRY', organisationId: null } };
    const resNoOrg = makeRes();
    await scrapController.getScrapById(reqNoOrg, resNoOrg);
    assert.equal(resNoOrg.statusCode, 403);

    // BUYER rejected by allowRoles on GET /api/scrap
    const buyerRes = makeRes();
    let buyerNext = false;
    allowRoles('INDUSTRY', 'DEALER')({ user: { role: 'BUYER' } }, buyerRes, () => { buyerNext = true; });
    assert.equal(buyerNext, false);
    assert.equal(buyerRes.statusCode, 403);
  } finally {
    prisma.scrapRecord.findUnique = origFindUnique;
  }
});

test('ISS-003 Listings: DRAFT hidden from marketplace search/pagination & cross-org access; visible to owner & SUPER_ADMIN', async () => {
  const origTransaction = prisma.$transaction;
  const origFindMany = prisma.listing.findMany;
  const origCount = prisma.listing.count;
  const origFindUnique = prisma.listing.findUnique;

  prisma.listing.findMany = async ({ where, skip = 0, take = 10 }) => {
    return SAMPLE_LISTINGS.filter((l) => matchesWhere(l, where)).slice(skip, skip + take);
  };
  prisma.listing.count = async ({ where }) => {
    return SAMPLE_LISTINGS.filter((l) => matchesWhere(l, where)).length;
  };
  prisma.$transaction = async (ops) => Promise.all(ops);
  prisma.listing.findUnique = async ({ where }) => {
    return SAMPLE_LISTINGS.find((l) => l.id === where.id) || null;
  };

  try {
    // 1. Public/cross-org marketplace browse -> excludes DRAFT, enforces Industry->Dealer->Buyer listing visibility
    const buyerBrowse = await getListingsService({
      viewerOrganisationId: 'org-buyer-1',
      viewerRole: 'BUYER',
      page: 1,
      limit: 10,
    });
    assert.equal(buyerBrowse.pagination.total, 1);
    assert.equal(buyerBrowse.listings[0].id, 'lst-pub-dlr-1');
    assert.equal(buyerBrowse.listings.some((l) => l.status === 'DRAFT'), false);

    const dealerBrowse = await getListingsService({
      viewerOrganisationId: 'org-dlr-1',
      viewerRole: 'DEALER',
      page: 1,
      limit: 10,
    });
    assert.equal(dealerBrowse.pagination.total, 1);
    assert.equal(dealerBrowse.listings[0].id, 'lst-pub-ind-a');
    assert.equal(dealerBrowse.listings.some((l) => l.status === 'DRAFT'), false);

    // 2. Attacker passing status=DRAFT without mine=true -> 0 DRAFT listings returned
    const draftFilterAttempt = await getListingsService({
      status: 'DRAFT',
      viewerOrganisationId: 'org-buyer-1',
      viewerRole: 'BUYER',
      page: 1,
      limit: 10,
    });
    assert.equal(draftFilterAttempt.pagination.total, 0);
    assert.deepEqual(draftFilterAttempt.listings, []);

    // 3. Even token without orgId cannot bypass status=DRAFT
    const noOrgDraftAttempt = await getListingsService({
      status: 'DRAFT',
      viewerOrganisationId: null,
      viewerRole: 'DEALER',
    });
    assert.equal(noOrgDraftAttempt.pagination.total, 0);

    // 4. Existing marketplace filters (sellingMode / categoryId / pagination) still work cleanly
    const filteredPub = await getListingsService({
      sellingMode: 'AUCTION',
      categoryId: 'cat-copper',
      viewerOrganisationId: 'org-buyer-1',
      viewerRole: 'BUYER',
      page: 1,
      limit: 1,
    });
    assert.equal(filteredPub.pagination.total, 1);
    assert.equal(filteredPub.listings[0].id, 'lst-pub-dlr-1');

    // 5. Owner accessing own listings via mine=true receives own DRAFT + PUBLISHED
    const ownerMine = await getListingsService({
      ownerId: 'org-ind-a',
      viewerOrganisationId: 'org-ind-a',
      viewerRole: 'INDUSTRY',
    });
    assert.equal(ownerMine.pagination.total, 2);
    assert.equal(ownerMine.listings.some((l) => l.id === 'lst-draft-ind-a' && l.status === 'DRAFT'), true);

    // 6. SUPER_ADMIN marketplace view sees all including DRAFT per admin rules
    const adminView = await getListingsService({
      viewerOrganisationId: 'org-platform',
      viewerRole: 'SUPER_ADMIN',
    });
    assert.equal(adminView.pagination.total, 3);

    // 7. Single-listing IDOR: cross-org GET /:id on DRAFT -> 403
    await assert.rejects(
      () => getListingByIdService('lst-draft-ind-a', 'org-dlr-1', 'DEALER'),
      (err) => err.statusCode === 403
    );

    // 8. Owner GET /:id on own DRAFT -> 200 (succeeds)
    const ownerDraft = await getListingByIdService('lst-draft-ind-a', 'org-ind-a', 'INDUSTRY');
    assert.equal(ownerDraft.id, 'lst-draft-ind-a');

    // 9. Any authenticated user GET /:id on PUBLISHED -> succeeds
    const buyerPub = await getListingByIdService('lst-pub-ind-a', 'org-buyer-1', 'BUYER');
    assert.equal(buyerPub.id, 'lst-pub-ind-a');
  } finally {
    prisma.$transaction = origTransaction;
    prisma.listing.findMany = origFindMany;
    prisma.listing.count = origCount;
    prisma.listing.findUnique = origFindUnique;
  }
});

test('ISS-003 Auctions: DRAFT listing not leaked via getAuctions or getAuctionById', async () => {
  const origFindMany = prisma.auction.findMany;
  const origFindUnique = prisma.auction.findUnique;

  prisma.auction.findMany = async ({ where }) => {
    assert.ok(where.listing, 'Expected listing DRAFT guard on auction query for non-admin');
    return [];
  };
  prisma.auction.findUnique = async () => ({
    id: 'auc-draft-1',
    listing: {
      id: 'lst-draft-ind-a',
      status: 'DRAFT',
      scrapRecord: { ownerId: 'org-ind-a' },
    },
  });

  try {
    const listRes = await getAuctionsService({
      viewerOrganisationId: 'org-dlr-1',
      viewerRole: 'DEALER',
    });
    assert.deepEqual(listRes, []);

    await assert.rejects(
      () => getAuctionByIdService('auc-draft-1', 'org-dlr-1', 'DEALER'),
      (err) => err.statusCode === 403
    );

    const ownerAuction = await getAuctionByIdService('auc-draft-1', 'org-ind-a', 'INDUSTRY');
    assert.equal(ownerAuction.id, 'auc-draft-1');
  } finally {
    prisma.auction.findMany = origFindMany;
    prisma.auction.findUnique = origFindUnique;
  }
});

test('ISS-010 Listing queries include safe scrapRecord.owner projection alongside category & images', async () => {
  const origTransaction = prisma.$transaction;
  const origFindMany = prisma.listing.findMany;
  const origCount = prisma.listing.count;
  const origFindUnique = prisma.listing.findUnique;

  const capturedIncludes = [];
  const sampleOwner = {
    id: 'org-dlr-1',
    companyName: 'Green Loop Dealers',
    businessType: 'DEALER',
    city: 'Thane',
    state: 'Maharashtra',
  };

  prisma.$transaction = async (ops) => Promise.all(ops);
  prisma.listing.findMany = async ({ include }) => {
    capturedIncludes.push({ fn: 'findMany', include });
    return [
      {
        id: 'lst-dlr-pub',
        status: 'PUBLISHED',
        sellingMode: 'QUOTATION',
        quantityKg: 250,
        scrapRecord: {
          id: 'scr-dlr-1',
          ownerId: 'org-dlr-1',
          category: { id: 'cat-copper', name: 'Copper' },
          images: [],
          owner: sampleOwner,
        },
      },
    ];
  };
  prisma.listing.count = async () => 1;
  prisma.listing.findUnique = async ({ where, include }) => {
    capturedIncludes.push({ fn: 'findUnique', include });
    if (where.id === 'lst-draft-ind-a') {
      return {
        id: 'lst-draft-ind-a',
        status: 'DRAFT',
        scrapRecord: { ownerId: 'org-ind-a', category: { id: 'cat-s', name: 'Steel' }, images: [], owner: { ...sampleOwner, id: 'org-ind-a', businessType: 'INDUSTRY' } },
      };
    }
    return {
      id: 'lst-dlr-pub',
      status: 'PUBLISHED',
      scrapRecord: {
        id: 'scr-dlr-1',
        ownerId: 'org-dlr-1',
        category: { id: 'cat-copper', name: 'Copper' },
        images: [],
        owner: sampleOwner,
      },
    };
  };

  try {
    const listRes = await getListingsService({
      status: 'PUBLISHED',
      viewerOrganisationId: 'org-buyer-1',
      viewerRole: 'BUYER',
    });
    assert.equal(listRes.listings[0].scrapRecord.owner.businessType, 'DEALER');
    assert.equal(listRes.listings[0].scrapRecord.category.name, 'Copper');

    const detailRes = await getListingByIdService('lst-dlr-pub', 'org-buyer-1', 'BUYER');
    assert.equal(detailRes.scrapRecord.owner.companyName, 'Green Loop Dealers');
    assert.equal(detailRes.scrapRecord.owner.businessType, 'DEALER');

    // DRAFT isolation still enforced
    await assert.rejects(
      () => getListingByIdService('lst-draft-ind-a', 'org-buyer-1', 'BUYER'),
      (err) => err.statusCode === 403
    );

    // Assert exact safe projection on both Prisma queries
    assert.equal(capturedIncludes.length, 3); // findMany + 2x findUnique
    for (const entry of capturedIncludes) {
      assert.equal(entry.include.scrapRecord.include.category, true);
      assert.equal(entry.include.scrapRecord.include.images, true);
      assert.deepEqual(entry.include.scrapRecord.include.owner.select, {
        id: true,
        companyName: true,
        businessType: true,
        city: true,
        state: true,
      });
    }
  } finally {
    prisma.$transaction = origTransaction;
    prisma.listing.findMany = origFindMany;
    prisma.listing.count = origCount;
    prisma.listing.findUnique = origFindUnique;
  }
});
