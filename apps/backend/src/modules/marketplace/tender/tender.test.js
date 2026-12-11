import test from "node:test";
import assert from "node:assert/strict";

import prisma from "../../../core/lib/prisma.js";
import { Prisma } from "@prisma/client";
import * as tenderService from "./tender.service.js";
import * as tenderController from "./tender.controller.js";
import {
  validateCreateTender,
  validateSubmitOffer,
  validateEvaluateSubmission,
  validateAwardTender,
  validateTenderIdParam,
  validateEvaluateParams,
} from "./tender.validation.js";
import {
  createQuotation,
  acceptQuotation,
  rejectQuotation,
  withdrawQuotation,
} from "../quotation/quotation.service.js";
import { allowRoles } from "../../../core/middlewares/role.middleware.js";

function cloneData(val) {
  if (val === null || val === undefined || typeof val !== "object") return val;
  if (val instanceof Date) return new Date(val.getTime());
  if (Prisma.Decimal.isDecimal(val)) return new Prisma.Decimal(val.toString());
  if (Array.isArray(val)) return val.map(cloneData);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = cloneData(v);
  }
  return out;
}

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

function installTenderHarness(initialState, options = {}) {
  const state = cloneData(initialState);
  let seq = 1;
  const rowLocks = new Map();

  const originals = {
    $transaction: prisma.$transaction,
    organisation: { ...prisma.organisation },
    scrapRecord: { ...prisma.scrapRecord },
    listing: { ...prisma.listing },
    quotation: { ...prisma.quotation },
    sale: { ...prisma.sale },
    tender: { ...prisma.tender },
    tenderSubmission: { ...prisma.tenderSubmission },
    tenderAward: { ...prisma.tenderAward },
  };

  function matchWhere(row, where = {}) {
    for (const [k, v] of Object.entries(where)) {
      if (k === "OR") {
        if (!v.some((sub) => matchWhere(row, sub))) return false;
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        if ("not" in v && row[k] === v.not) return false;
        if ("in" in v && !v.in.includes(row[k])) return false;
        if ("notIn" in v && v.notIn.includes(row[k])) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  }

  function buildDbOps(db, heldLocks) {
    const attachOrg = (orgId) => {
      const o = db.organisations.find((x) => x.id === orgId);
      return o ? { id: o.id, companyName: o.companyName, city: o.city, state: o.state } : null;
    };

    const attachSubmission = (s, include = {}) => {
      if (!s) return null;
      const copy = cloneData(s);
      if (include?.dealer) copy.dealer = attachOrg(s.dealerId);
      if (include?.tender) {
        const t = db.tenders.find((x) => x.id === s.tenderId);
        copy.tender = t ? attachTender(t, include.tender.select || include.tender.include || {}) : null;
      }
      return copy;
    };

    const attachAward = (a, include = {}) => {
      if (!a) return null;
      const copy = cloneData(a);
      if (include?.dealer) copy.dealer = attachOrg(a.dealerId);
      return copy;
    };

    const attachTender = (t, include = {}) => {
      if (!t) return null;
      const copy = cloneData(t);
      const scrap = db.scrapRecords.find((s) => s.id === t.scrapRecordId);
      if (include?.scrapRecord !== false) {
        copy.scrapRecord = scrap ? cloneData(scrap) : null;
      }
      if (include?.owner !== false) {
        copy.owner = attachOrg(t.ownerId);
      }
      const subs = db.tenderSubmissions.filter((s) => s.tenderId === t.id);
      if (include?._count) {
        copy._count = { submissions: subs.length };
      }
      if (include?.submissions) {
        const whereSub = include.submissions.where || {};
        copy.submissions = subs
          .filter((s) => matchWhere(s, whereSub))
          .map((s) => attachSubmission(s, include.submissions.include || { dealer: true }));
      }
      const aw = db.tenderAwards.find((a) => a.tenderId === t.id);
      if (include?.award) {
        copy.award = aw ? attachAward(aw, include.award.include || { dealer: true }) : null;
      } else if (aw) {
        copy.award = attachAward(aw, { dealer: true });
      }
      return copy;
    };

    return {
      $queryRaw: async (_strings, rowId) => {
        if (!rowId) return [];
        const prev = rowLocks.get(rowId) || Promise.resolve();
        let release;
        const gate = new Promise((res) => {
          release = res;
        });
        rowLocks.set(rowId, prev.then(() => gate));
        await prev;
        heldLocks.push(() => {
          release();
          if (rowLocks.get(rowId) === gate) rowLocks.delete(rowId);
        });
        return [{ id: rowId }];
      },

      organisation: {
        findUnique: async ({ where }) => {
          const o = db.organisations.find((x) => x.id === where.id);
          return o ? cloneData(o) : null;
        },
      },

      scrapRecord: {
        findUnique: async ({ where }) => {
          const s = db.scrapRecords.find((x) => x.id === where.id);
          if (!s) return null;
          const copy = cloneData(s);
          const owner = db.organisations.find((o) => o.id === s.ownerId);
          copy.owner = owner ? { businessType: owner.businessType } : null;
          return copy;
        },
        update: async ({ where, data }) => {
          const s = db.scrapRecords.find((x) => x.id === where.id);
          if (!s) throw new Error("ScrapRecord not found");
          Object.assign(s, cloneData(data));
          return cloneData(s);
        },
        findMany: async () => [],
      },

      listing: {
        findUnique: async ({ where }) => {
          const l = db.listings.find((x) => x.id === where.id);
          if (!l) return null;
          const copy = cloneData(l);
          const scrap = cloneData(db.scrapRecords.find((s) => s.id === l.scrapRecordId));
          if (scrap) {
            const owner = db.organisations.find((o) => o.id === scrap.ownerId);
            scrap.owner = owner ? { id: owner.id, businessType: owner.businessType } : null;
          }
          copy.scrapRecord = scrap;
          return copy;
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

      quotation: {
        findUnique: async ({ where, include }) => {
          const q = (db.quotations || []).find((x) => x.id === where.id);
          if (!q) return null;
          const copy = cloneData(q);
          if (include?.listing) {
            const l = db.listings.find((x) => x.id === q.listingId);
            copy.listing = l ? cloneData(l) : null;
            if (copy.listing && include.listing.include?.scrapRecord) {
              copy.listing.scrapRecord = cloneData(
                db.scrapRecords.find((s) => s.id === l.scrapRecordId)
              );
            }
          }
          if (include?.sale) {
            copy.sale = cloneData((db.sales || []).find((x) => x.quotationId === q.id)) || null;
          }
          return copy;
        },
        create: async ({ data }) => {
          db.quotations ??= [];
          const created = { id: `qot-${seq++}`, createdAt: new Date(), ...cloneData(data) };
          db.quotations.push(created);
          return cloneData(created);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const q of db.quotations || []) {
            if (matchWhere(q, where)) {
              Object.assign(q, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      sale: {
        findFirst: async ({ where }) => {
          const found = (db.sales || []).find((s) => matchWhere(s, where));
          return found ? cloneData(found) : null;
        },
        create: async ({ data }) => {
          db.sales ??= [];
          const created = { id: `sal-${seq++}`, createdAt: new Date(), ...cloneData(data) };
          db.sales.push(created);
          return cloneData(created);
        },
      },

      tender: {
        findUnique: async ({ where, include }) => {
          const t = db.tenders.find((x) =>
            where.id ? x.id === where.id : x.ref === where.ref
          );
          return attachTender(t, include || {});
        },
        findMany: async ({ where = {}, skip = 0, take = 20, include = {} } = {}) => {
          return db.tenders
            .filter((t) => matchWhere(t, where))
            .slice(skip, skip + take)
            .map((t) => attachTender(t, include));
        },
        count: async ({ where = {} } = {}) => {
          return db.tenders.filter((t) => matchWhere(t, where)).length;
        },
        create: async ({ data, include }) => {
          const created = {
            id: `tnd-${seq++}`,
            publishedAt: null,
            closedAt: null,
            evaluationStartedAt: null,
            cancelledAt: null,
            createdAt: new Date(),
            ...cloneData(data),
          };
          db.tenders.push(created);
          return attachTender(created, include || {});
        },
        update: async ({ where, data, include }) => {
          const t = db.tenders.find((x) => x.id === where.id);
          if (!t) throw new Error("Tender not found");
          Object.assign(t, cloneData(data));
          return attachTender(t, include || {});
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const t of db.tenders) {
            if (matchWhere(t, where)) {
              Object.assign(t, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      tenderSubmission: {
        findUnique: async ({ where, include }) => {
          let row = null;
          if (where.id) {
            row = db.tenderSubmissions.find((s) => s.id === where.id);
          } else if (where.tenderId_dealerId) {
            row = db.tenderSubmissions.find(
              (s) =>
                s.tenderId === where.tenderId_dealerId.tenderId &&
                s.dealerId === where.tenderId_dealerId.dealerId
            );
          }
          return attachSubmission(row, include || {});
        },
        findMany: async ({ where = {} } = {}) => {
          return db.tenderSubmissions
            .filter((s) => matchWhere(s, where))
            .map((s) => attachSubmission(s, { dealer: true, tender: true }));
        },
        count: async ({ where = {} } = {}) => {
          return db.tenderSubmissions.filter((s) => matchWhere(s, where)).length;
        },
        create: async ({ data }) => {
          if (
            db.tenderSubmissions.some(
              (s) => s.tenderId === data.tenderId && s.dealerId === data.dealerId
            )
          ) {
            const err = new Error("Unique constraint failed on (tenderId, dealerId)");
            err.code = "P2002";
            throw err;
          }
          const created = {
            id: `sub-${seq++}`,
            disqualificationReason: null,
            evaluationNote: null,
            createdAt: new Date(),
            ...cloneData(data),
          };
          db.tenderSubmissions.push(created);
          return cloneData(created);
        },
        update: async ({ where, data, include }) => {
          const s = db.tenderSubmissions.find((x) => x.id === where.id);
          if (!s) throw new Error("Submission not found");
          Object.assign(s, cloneData(data));
          return attachSubmission(s, include || {});
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const s of db.tenderSubmissions) {
            if (matchWhere(s, where)) {
              Object.assign(s, cloneData(data));
              count++;
            }
          }
          return { count };
        },
      },

      tenderAward: {
        findUnique: async ({ where }) => {
          const aw = db.tenderAwards.find((a) =>
            where.tenderId ? a.tenderId === where.tenderId : a.id === where.id
          );
          return aw ? cloneData(aw) : null;
        },
        create: async ({ data }) => {
          if (options.failOnAwardCreate) {
            throw new Error("Simulated failure creating TenderAward");
          }
          if (
            db.tenderAwards.some(
              (a) => a.tenderId === data.tenderId || a.submissionId === data.submissionId
            )
          ) {
            throw new Error("Unique constraint failed on TenderAward");
          }
          const created = { id: `aw-${seq++}`, ...cloneData(data) };
          db.tenderAwards.push(created);
          return cloneData(created);
        },
      },
    };
  }

  const topOps = buildDbOps(state, []);
  Object.assign(prisma.organisation, topOps.organisation);
  Object.assign(prisma.scrapRecord, topOps.scrapRecord);
  Object.assign(prisma.listing, topOps.listing);
  Object.assign(prisma.quotation, topOps.quotation);
  Object.assign(prisma.sale, topOps.sale);
  Object.assign(prisma.tender, topOps.tender);
  Object.assign(prisma.tenderSubmission, topOps.tenderSubmission);
  Object.assign(prisma.tenderAward, topOps.tenderAward);

  prisma.$transaction = async (input) => {
    if (Array.isArray(input)) {
      return Promise.all(input);
    }
    const heldLocks = [];
    let txDb = null;
    const getTxDb = () => {
      if (!txDb) txDb = cloneData(state);
      return txDb;
    };

    const proxy = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "$queryRaw") {
            return async (strings, rowId) => {
              return buildDbOps(state, heldLocks).$queryRaw(strings, rowId);
            };
          }
          return buildDbOps(getTxDb(), heldLocks)[prop];
        },
      }
    );

    try {
      const result = await input(proxy);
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
      Object.assign(prisma.quotation, originals.quotation);
      Object.assign(prisma.sale, originals.sale);
      Object.assign(prisma.tender, originals.tender);
      Object.assign(prisma.tenderSubmission, originals.tenderSubmission);
      Object.assign(prisma.tenderAward, originals.tenderAward);
    },
  };
}

function baseFixture() {
  return {
    organisations: [
      { id: "org-ind-1", companyName: "Apex Steel Mills", businessType: "INDUSTRY", city: "Pune", state: "MH" },
      { id: "org-ind-2", companyName: "Beta Metals", businessType: "INDUSTRY", city: "Nashik", state: "MH" },
      { id: "org-dlr-1", companyName: "Metro Recyclers", businessType: "DEALER", city: "Mumbai", state: "MH" },
      { id: "org-dlr-2", companyName: "Green Loop Scrap", businessType: "DEALER", city: "Thane", state: "MH" },
      { id: "org-dlr-3", companyName: "National Alloys", businessType: "DEALER", city: "Surat", state: "GJ" },
    ],
    scrapRecords: [
      {
        id: "scr-1",
        ownerId: "org-ind-1",
        description: "High-grade copper turnings",
        locationLabel: "Pune Plant",
        totalQuantityKg: new Prisma.Decimal(1000),
        listedQuantityKg: new Prisma.Decimal(0),
        soldQuantityKg: new Prisma.Decimal(0),
        availableQuantityKg: new Prisma.Decimal(1000),
        status: "AVAILABLE",
      },
      {
        id: "scr-2",
        ownerId: "org-ind-2",
        description: "Other org steel",
        locationLabel: "Nashik",
        totalQuantityKg: new Prisma.Decimal(500),
        listedQuantityKg: new Prisma.Decimal(0),
        soldQuantityKg: new Prisma.Decimal(0),
        availableQuantityKg: new Prisma.Decimal(500),
        status: "AVAILABLE",
      },
    ],
    listings: [
      {
        id: "lst-tender-mode",
        scrapRecordId: "scr-1",
        sellingMode: "TENDER",
        quantityKg: new Prisma.Decimal(500),
        status: "PUBLISHED",
      },
      {
        id: "lst-quote-mode",
        scrapRecordId: "scr-1",
        sellingMode: "QUOTATION",
        quantityKg: new Prisma.Decimal(200),
        status: "PUBLISHED",
      },
    ],
    quotations: [],
    sales: [],
    tenders: [],
    tenderSubmissions: [],
    tenderAwards: [],
  };
}

test("ISS-008 Creation & Reservation: INDUSTRY creates valid tender, reserves stock atomically, rejects unauthorized/invalid inputs", async () => {
  const harness = installTenderHarness(baseFixture());
  try {
    const closesAt = new Date(Date.now() + 86_400_000).toISOString();
    const t = await tenderService.createTender(
      {
        scrapRecordId: "scr-1",
        title: "Copper Turnings Annual Tender",
        quantityKg: 600,
        reservePricePerKg: 50,
        closesAt,
      },
      "org-ind-1",
      "user-ind-1"
    );

    const st = harness.getState();
    assert.equal(t.status, "DRAFT");
    assert.ok(t.ref.startsWith("TND-"));
    assert.equal(Number(st.scrapRecords[0].listedQuantityKg), 600);
    assert.equal(Number(st.scrapRecords[0].availableQuantityKg), 400);
    assert.equal(st.scrapRecords[0].status, "PARTIALLY_LISTED");

    // RBAC checks
    const denyDealer = makeRes();
    allowRoles("INDUSTRY")({ user: { role: "DEALER" } }, denyDealer, () => {});
    assert.equal(denyDealer.statusCode, 403);

    const denyBuyer = makeRes();
    allowRoles("INDUSTRY")({ user: { role: "BUYER" } }, denyBuyer, () => {});
    assert.equal(denyBuyer.statusCode, 403);

    // Other industry cannot use org-ind-1 scrap
    await assert.rejects(
      () =>
        tenderService.createTender(
          { scrapRecordId: "scr-1", title: "Hijack", quantityKg: 100, closesAt },
          "org-ind-2"
        ),
      (err) => err.statusCode === 403
    );

    // Invalid quantity / exceeding available (only 400 remaining)
    await assert.rejects(
      () =>
        tenderService.createTender(
          { scrapRecordId: "scr-1", title: "Too Much", quantityKg: 450, closesAt },
          "org-ind-1"
        ),
      /cannot exceed available/
    );

    // Concurrent reservations of 300 + 300 when 400 remains -> only 1 succeeds under ScrapRecord row lock!
    const concurrent = await Promise.allSettled([
      tenderService.createTender(
        { scrapRecordId: "scr-1", title: "Lot A", quantityKg: 300, closesAt },
        "org-ind-1"
      ),
      tenderService.createTender(
        { scrapRecordId: "scr-1", title: "Lot B", quantityKg: 300, closesAt },
        "org-ind-1"
      ),
    ]);
    assert.equal(concurrent.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(Number(st.scrapRecords[0].availableQuantityKg), 100);
    assert.equal(Number(st.scrapRecords[0].listedQuantityKg), 900);

    // Past closing date & negative reserve rejected
    await assert.rejects(
      () =>
        tenderService.createTender(
          { scrapRecordId: "scr-1", title: "Past", quantityKg: 50, closesAt: new Date(Date.now() - 1000).toISOString() },
          "org-ind-1"
        ),
      /future/
    );
    await assert.rejects(
      () =>
        tenderService.createTender(
          { scrapRecordId: "scr-1", title: "NegReserve", quantityKg: 50, reservePricePerKg: -5, closesAt },
          "org-ind-1"
        ),
      /greater than 0/
    );
  } finally {
    harness.restore();
  }
});

test("ISS-008 Publishing: DRAFT -> OPEN or SCHEDULED for future opensAt, enforces owner & rejects invalid transitions", async () => {
  const harness = installTenderHarness(baseFixture());
  try {
    const closesAt = new Date(Date.now() + 172_800_000).toISOString();
    const futureOpen = new Date(Date.now() + 86_400_000).toISOString();

    const tOpen = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Immediate Open", quantityKg: 200, closesAt },
      "org-ind-1"
    );
    const pubOpen = await tenderService.publishTender(tOpen.id, "org-ind-1");
    assert.equal(pubOpen.status, "OPEN");

    // Re-publish rejected (409)
    await assert.rejects(
      () => tenderService.publishTender(tOpen.id, "org-ind-1"),
      (err) => err.statusCode === 409
    );

    const tSched = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Scheduled Tender", quantityKg: 200, opensAt: futureOpen, closesAt },
      "org-ind-1"
    );
    // Non-owner cannot publish
    await assert.rejects(
      () => tenderService.publishTender(tSched.id, "org-ind-2"),
      (err) => err.statusCode === 403
    );

    const pubSched = await tenderService.publishTender(tSched.id, "org-ind-1");
    assert.equal(pubSched.status, "SCHEDULED");
  } finally {
    harness.restore();
  }
});

test("ISS-008 Submission & Privacy: DEALER sealed offer, deadline enforcement, self-bid/duplicate blocks, and offer privacy", async () => {
  const harness = installTenderHarness(baseFixture());
  try {
    const closesAt = new Date(Date.now() + 86_400_000).toISOString();
    const created = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Sealed Lot", quantityKg: 500, reservePricePerKg: 50, closesAt },
      "org-ind-1"
    );
    await tenderService.publishTender(created.id, "org-ind-1");

    // Non-DEALER blocked by RBAC
    const resBuyer = makeRes();
    allowRoles("DEALER")({ user: { role: "BUYER" } }, resBuyer, () => {});
    assert.equal(resBuyer.statusCode, 403);
    const resInd = makeRes();
    allowRoles("DEALER")({ user: { role: "INDUSTRY" } }, resInd, () => {});
    assert.equal(resInd.statusCode, 403);

    // Self-bid rejected
    await assert.rejects(
      () => tenderService.submitOffer(created.id, { pricePerKg: 55 }, "u-ind", "org-ind-1"),
      (err) => err.statusCode === 403
    );

    // Server calculates totalValue (ignores client totalValue)
    const sub1 = await tenderService.submitOffer(
      created.id,
      { pricePerKg: 60, totalValue: 999999, paymentTerms: "ADVANCE", note: "Firm offer" },
      "u-d1",
      "org-dlr-1"
    );
    assert.equal(Number(sub1.totalValue), 30000);

    // Duplicate dealer submission rejected (409)
    await assert.rejects(
      () => tenderService.submitOffer(created.id, { pricePerKg: 65 }, "u-d1", "org-dlr-1"),
      (err) => err.statusCode === 409
    );

    // Zero/negative price rejected
    await assert.rejects(
      () => tenderService.submitOffer(created.id, { pricePerKg: 0 }, "u-d2", "org-dlr-2"),
      /greater than 0/
    );

    // Privacy check while OPEN: Dealer 2 sees 0 competitor submissions and NO reservePricePerKg; Owner sees submissionCount=1 & empty submissions[]
    const d2View = await tenderService.getTenderById(created.id, "org-dlr-2", "DEALER");
    assert.equal(d2View.reservePricePerKg, undefined);
    assert.equal(d2View.hasReservePrice, true);
    assert.deepEqual(d2View.submissions, []);
    assert.equal(d2View.mySubmission, null);

    const ownerOpenView = await tenderService.getTenderById(created.id, "org-ind-1", "INDUSTRY");
    assert.equal(ownerOpenView.submissionCount, 1);
    assert.deepEqual(ownerOpenView.submissions, []);
    assert.equal(ownerOpenView.isSealed, true);

    // Expired closesAt rejects submissions even if status is OPEN
    harness.getState().tenders[0].closesAt = new Date(Date.now() - 5000);
    await assert.rejects(
      () => tenderService.submitOffer(created.id, { pricePerKg: 70 }, "u-d2", "org-dlr-2"),
      /deadline has passed/
    );
  } finally {
    harness.restore();
  }
});

test("ISS-008 Close, Evaluation & Manual Winner Award (NO auto-highest), Reserve Check & Rollback", async () => {
  // Part A: No-submission close releases reserved scrap cleanly & prevents double-release
  const hEmpty = installTenderHarness(baseFixture());
  try {
    const tEmpty = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "No Bids Lot", quantityKg: 400, closesAt: new Date(Date.now() + 86_400_000).toISOString() },
      "org-ind-1"
    );
    await tenderService.publishTender(tEmpty.id, "org-ind-1");
    assert.equal(Number(hEmpty.getState().scrapRecords[0].availableQuantityKg), 600);

    const closed = await tenderService.closeTender(tEmpty.id, "org-ind-1");
    assert.equal(closed.status, "UNSUCCESSFUL");
    assert.equal(Number(hEmpty.getState().scrapRecords[0].availableQuantityKg), 1000);
    assert.equal(Number(hEmpty.getState().scrapRecords[0].listedQuantityKg), 0);

    await assert.rejects(
      () => tenderService.closeTender(tEmpty.id, "org-ind-1"),
      (err) => err.statusCode === 409
    );
  } finally {
    hEmpty.restore();
  }

  // Part B: Close -> Evaluate -> Manual Non-Highest Selection (>= reservePrice) -> Award + Reconcile
  const harness = installTenderHarness(baseFixture());
  try {
    const created = await tenderService.createTender(
      {
        scrapRecordId: "scr-1",
        title: "Manual Award Tender",
        quantityKg: 600,
        reservePricePerKg: 50,
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      "org-ind-1"
    );
    await tenderService.publishTender(created.id, "org-ind-1");

    const subLow = await tenderService.submitOffer(created.id, { pricePerKg: 45 }, "u-d1", "org-dlr-1");
    const subMid = await tenderService.submitOffer(created.id, { pricePerKg: 55, paymentTerms: "ADVANCE" }, "u-d2", "org-dlr-2");
    const subHigh = await tenderService.submitOffer(created.id, { pricePerKg: 70, paymentTerms: "DAYS_45" }, "u-d3", "org-dlr-3");

    // Evaluation blocked while OPEN
    await assert.rejects(
      () => tenderService.evaluateSubmission(created.id, subMid.id, { status: "ELIGIBLE" }, "org-ind-1"),
      (err) => err.statusCode === 409
    );

    // Other org cannot close
    await assert.rejects(
      () => tenderService.closeTender(created.id, "org-ind-2"),
      (err) => err.statusCode === 403
    );

    const closed = await tenderService.closeTender(created.id, "org-ind-1");
    assert.equal(closed.status, "UNDER_EVALUATION");
    assert.equal(closed.submissions.length, 3);

    // Strict ELIGIBLE-only winner enforcement: SUBMITTED & UNDER_REVIEW rejected before marking ELIGIBLE
    await assert.rejects(
      () =>
        tenderService.awardTender(
          created.id,
          { submissionId: subMid.id, selectionReason: "Still submitted" },
          "org-ind-1"
        ),
      /marked ELIGIBLE/
    );
    await tenderService.evaluateSubmission(
      created.id,
      subLow.id,
      { status: "UNDER_REVIEW", evaluationNote: "Checking price" },
      "org-ind-1"
    );
    await assert.rejects(
      () =>
        tenderService.awardTender(
          created.id,
          { submissionId: subLow.id, selectionReason: "Still under review" },
          "org-ind-1"
        ),
      /marked ELIGIBLE/
    );

    // Evaluate: disqualify subHigh (e.g. non-compliant terms), mark subLow & subMid eligible to test reserve & award
    await tenderService.evaluateSubmission(
      created.id,
      subHigh.id,
      { status: "DISQUALIFIED", disqualificationReason: "Credit days exceed policy" },
      "org-ind-1"
    );
    await tenderService.evaluateSubmission(
      created.id,
      subLow.id,
      { status: "ELIGIBLE", evaluationNote: "Eligible docs, low bid" },
      "org-ind-1"
    );
    await tenderService.evaluateSubmission(
      created.id,
      subMid.id,
      { status: "ELIGIBLE", evaluationNote: "Preferred advance payment" },
      "org-ind-1"
    );

    // Cannot award disqualified submission
    await assert.rejects(
      () =>
        tenderService.awardTender(
          created.id,
          { submissionId: subHigh.id, selectionReason: "Highest bid" },
          "org-ind-1"
        ),
      /Disqualified submission/
    );

    // Cannot award below reserve price (45 < 50)
    await assert.rejects(
      () =>
        tenderService.awardTender(
          created.id,
          { submissionId: subLow.id, selectionReason: "Testing low bid" },
          "org-ind-1"
        ),
      /reserve price/
    );

    // Award manually to subMid (55/kg, NOT highest price!)
    const awarded = await tenderService.awardTender(
      created.id,
      { submissionId: subMid.id, selectionReason: "ADVANCE payment terms and verified recycler" },
      "org-ind-1",
      "user-ind-1"
    );

    const st = harness.getState();
    assert.equal(awarded.status, "AWARDED");
    assert.equal(awarded.award.dealerId, "org-dlr-2");
    assert.equal(Number(awarded.award.finalPricePerKg), 55);
    assert.equal(Number(awarded.award.finalTotalValue), 33000);
    assert.equal(awarded.award.selectionReason, "ADVANCE payment terms and verified recycler");
    assert.equal(st.tenderSubmissions.find((s) => s.id === subMid.id).status, "SELECTED");
    assert.equal(st.tenderSubmissions.find((s) => s.id === subLow.id).status, "NOT_SELECTED");
    assert.equal(st.tenderSubmissions.find((s) => s.id === subHigh.id).status, "DISQUALIFIED");
    assert.equal(Number(st.scrapRecords[0].soldQuantityKg), 600);
    assert.equal(Number(st.scrapRecords[0].listedQuantityKg), 0);
    assert.equal(Number(st.scrapRecords[0].availableQuantityKg), 400);

    // Duplicate award rejected (409) & awarded tender cannot be cancelled
    await assert.rejects(
      () =>
        tenderService.awardTender(
          created.id,
          { submissionId: subLow.id, selectionReason: "Duplicate" },
          "org-ind-1"
        ),
      (err) => err.statusCode === 409
    );
    await assert.rejects(
      () => tenderService.cancelTender(created.id, "org-ind-1"),
      (err) => err.statusCode === 409
    );

    // Dealer my-submissions isolates only dealer's own records
    const d2Subs = await tenderService.getMySubmissions("org-dlr-2");
    assert.equal(d2Subs.length, 1);
    assert.equal(d2Subs[0].status, "SELECTED");
    assert.equal(d2Subs[0].tender.award.isWinner, true);

    const d1Subs = await tenderService.getMySubmissions("org-dlr-1");
    assert.equal(d1Subs.length, 1);
    assert.equal(d1Subs[0].tender.award.isWinner, false);
    assert.equal(d1Subs[0].tender.award.finalPricePerKg, undefined);
  } finally {
    harness.restore();
  }

  // Part C: Atomicity rollback if TenderAward.create fails -> Tender & ScrapRecord unchanged
  const hFail = installTenderHarness(baseFixture(), { failOnAwardCreate: true });
  try {
    const t = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Rollback Test", quantityKg: 300, closesAt: new Date(Date.now() + 86_400_000).toISOString() },
      "org-ind-1"
    );
    await tenderService.publishTender(t.id, "org-ind-1");
    const sub = await tenderService.submitOffer(t.id, { pricePerKg: 50 }, "u-d1", "org-dlr-1");
    await tenderService.closeTender(t.id, "org-ind-1");
    await tenderService.evaluateSubmission(t.id, sub.id, { status: "ELIGIBLE" }, "org-ind-1");

    await assert.rejects(
      () => tenderService.awardTender(t.id, { submissionId: sub.id, selectionReason: "Valid reason" }, "org-ind-1"),
      /Simulated failure/
    );

    const st = hFail.getState();
    assert.equal(st.tenders[0].status, "UNDER_EVALUATION");
    assert.equal(Number(st.scrapRecords[0].soldQuantityKg), 0);
    assert.equal(Number(st.scrapRecords[0].listedQuantityKg), 300);
    assert.equal(st.tenderAwards.length, 0);
  } finally {
    hFail.restore();
  }
});

test("ISS-008 Cancellation, Quotation Bypass Block & Validation Guards", async () => {
  const harness = installTenderHarness(baseFixture());
  try {
    const t = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Cancellable", quantityKg: 400, closesAt: new Date(Date.now() + 86_400_000).toISOString() },
      "org-ind-1"
    );
    assert.equal(Number(harness.getState().scrapRecords[0].availableQuantityKg), 600);

    // Other industry cannot cancel
    await assert.rejects(
      () => tenderService.cancelTender(t.id, "org-ind-2"),
      (err) => err.statusCode === 403
    );

    const cancelled = await tenderService.cancelTender(t.id, "org-ind-1");
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(Number(harness.getState().scrapRecords[0].availableQuantityKg), 1000);
    assert.equal(Number(harness.getState().scrapRecords[0].listedQuantityKg), 0);

    // Repeated cancel rejected
    await assert.rejects(
      () => tenderService.cancelTender(t.id, "org-ind-1"),
      (err) => err.statusCode === 409
    );

    // Quotation bypass guard blocks TENDER-mode listings from accepting standard quotations
    await assert.rejects(
      () =>
        createQuotation(
          { listingId: "lst-tender-mode", pricePerKg: 50, quantityKg: 500 },
          "u-d1",
          "org-dlr-1"
        ),
      /Tender listings cannot accept standard quotations/
    );

    // Validation middleware checks
    const badUuidRes = makeRes();
    validateTenderIdParam({ params: { id: "not-a-uuid" } }, badUuidRes, () => {});
    assert.equal(badUuidRes.statusCode, 400);

    const badEvalParams = makeRes();
    validateEvaluateParams({ params: { id: "bad", submissionId: "bad" } }, badEvalParams, () => {});
    assert.equal(badEvalParams.statusCode, 400);

    const badCreate = makeRes();
    validateCreateTender({ body: { title: "A" } }, badCreate, () => {});
    assert.equal(badCreate.statusCode, 400);

    const badOffer = makeRes();
    validateSubmitOffer({ body: { pricePerKg: 0 } }, badOffer, () => {});
    assert.equal(badOffer.statusCode, 400);

    const badEval = makeRes();
    validateEvaluateSubmission({ body: { status: "SELECTED" } }, badEval, () => {});
    assert.equal(badEval.statusCode, 400);

    const badAward = makeRes();
    validateAwardTender({ body: { submissionId: "not-uuid", selectionReason: "" } }, badAward, () => {});
    assert.equal(badAward.statusCode, 400);
  } finally {
    harness.restore();
  }
});

test("ISS-008 Manual Start (SCHEDULED -> OPEN): window guards, RBAC, ownership & concurrent start (simulated harness)", async () => {
  const harness = installTenderHarness(baseFixture());
  try {
    const futureOpen = new Date(Date.now() + 3_600_000).toISOString();
    const closesAt = new Date(Date.now() + 86_400_000).toISOString();

    const draft = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Scheduled Lot", quantityKg: 300, opensAt: futureOpen, closesAt },
      "org-ind-1"
    );

    // Cannot start DRAFT directly (must Publish first)
    await assert.rejects(
      () => tenderService.startTender(draft.id, "org-ind-1"),
      (err) => err.statusCode === 409
    );

    const scheduled = await tenderService.publishTender(draft.id, "org-ind-1");
    assert.equal(scheduled.status, "SCHEDULED");

    // RBAC check: DEALER / BUYER / SUPER_ADMIN rejected by INDUSTRY lifecycle route
    for (const role of ["DEALER", "BUYER", "SUPER_ADMIN"]) {
      const r = makeRes();
      allowRoles("INDUSTRY")({ user: { role } }, r, () => {});
      assert.equal(r.statusCode, 403);
    }

    // Wrong owner rejected (403)
    await assert.rejects(
      () => tenderService.startTender(scheduled.id, "org-ind-2"),
      (err) => err.statusCode === 403
    );

    // Before opensAt: rejected (400) and dealers cannot bid while SCHEDULED
    await assert.rejects(
      () => tenderService.startTender(scheduled.id, "org-ind-1"),
      (err) => err.statusCode === 400 && /opening time/i.test(err.message)
    );
    await assert.rejects(
      () => tenderService.submitOffer(scheduled.id, { pricePerKg: 55 }, "u-d1", "org-dlr-1"),
      (err) => err.statusCode === 409
    );

    // Move opensAt into the past (window now open, closesAt still future) -> concurrent start allows only 1
    const origOpenTs = new Date(Date.now() - 5000);
    harness.getState().tenders[0].opensAt = origOpenTs;

    const startRace = await Promise.allSettled([
      tenderService.startTender(scheduled.id, "org-ind-1"),
      tenderService.startTender(scheduled.id, "org-ind-1"),
    ]);
    assert.equal(startRace.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(startRace.filter((r) => r.status === "rejected").length, 1);

    const started = startRace.find((r) => r.status === "fulfilled").value;
    assert.equal(started.status, "OPEN");
    assert.equal(new Date(started.opensAt).getTime(), origOpenTs.getTime());
    assert.equal(new Date(started.closesAt).getTime(), new Date(closesAt).getTime());
    // Stock was reserved once on DRAFT; starting does not reserve again
    assert.equal(Number(harness.getState().scrapRecords[0].listedQuantityKg), 300);
    assert.equal(Number(harness.getState().scrapRecords[0].availableQuantityKg), 700);

    // Dealers can now submit offer
    const sub = await tenderService.submitOffer(scheduled.id, { pricePerKg: 60 }, "u-d1", "org-dlr-1");
    assert.equal(sub.status, "SUBMITTED");

    // Expired SCHEDULED tender (closesAt <= now) cannot be started, but can be cancelled cleanly
    const expiredDraft = await tenderService.createTender(
      { scrapRecordId: "scr-1", title: "Expired Sched", quantityKg: 200, opensAt: futureOpen, closesAt },
      "org-ind-1"
    );
    await tenderService.publishTender(expiredDraft.id, "org-ind-1");
    harness.getState().tenders[1].opensAt = new Date(Date.now() - 10_000);
    harness.getState().tenders[1].closesAt = new Date(Date.now() - 1000);

    await assert.rejects(
      () => tenderService.startTender(expiredDraft.id, "org-ind-1"),
      (err) => err.statusCode === 409 && /closing deadline/i.test(err.message)
    );
    const cancelledExp = await tenderService.cancelTender(expiredDraft.id, "org-ind-1");
    assert.equal(cancelledExp.status, "CANCELLED");
    assert.equal(Number(harness.getState().scrapRecords[0].listedQuantityKg), 300);
    assert.equal(Number(harness.getState().scrapRecords[0].availableQuantityKg), 700);
  } finally {
    harness.restore();
  }
});

test("ISS-008 Simulated Concurrency (In-Memory Harness): Close+SubmitOffer and Award+Cancel serialize cleanly", async () => {
  // Part A1 & A2: Concurrent closeTender + submitOffer in both invocation orders
  for (const order of ["closeFirst", "submitFirst"]) {
    const h = installTenderHarness(baseFixture());
    try {
      const t = await tenderService.createTender(
        { scrapRecordId: "scr-1", title: `CloseSubmit ${order}`, quantityKg: 400, closesAt: new Date(Date.now() + 86_400_000).toISOString() },
        "org-ind-1"
      );
      await tenderService.publishTender(t.id, "org-ind-1");

      const ops =
        order === "closeFirst"
          ? [
              tenderService.closeTender(t.id, "org-ind-1"),
              tenderService.submitOffer(t.id, { pricePerKg: 55 }, "u-d1", "org-dlr-1"),
            ]
          : [
              tenderService.submitOffer(t.id, { pricePerKg: 55 }, "u-d1", "org-dlr-1"),
              tenderService.closeTender(t.id, "org-ind-1"),
            ];

      const results = await Promise.allSettled(ops);
      const st = h.getState();
      const tenderRow = st.tenders[0];
      const scrapRow = st.scrapRecords[0];

      if (tenderRow.status === "UNSUCCESSFUL") {
        // closeTender won the lock first -> submitOffer must have rejected & 0 subs exist & stock released
        assert.equal(st.tenderSubmissions.length, 0);
        assert.equal(results[order === "closeFirst" ? 1 : 0].status, "rejected");
        assert.equal(Number(scrapRow.listedQuantityKg), 0);
        assert.equal(Number(scrapRow.availableQuantityKg), 1000);
      } else {
        // submitOffer won the lock first -> closeTender saw 1 sub & moved to UNDER_EVALUATION with stock still reserved
        assert.equal(tenderRow.status, "UNDER_EVALUATION");
        assert.equal(st.tenderSubmissions.length, 1);
        assert.equal(results[0].status, "fulfilled");
        assert.equal(results[1].status, "fulfilled");
        assert.equal(Number(scrapRow.listedQuantityKg), 400);
        assert.equal(Number(scrapRow.availableQuantityKg), 600);
      }
    } finally {
      h.restore();
    }
  }

  // Part B1 & B2: Concurrent awardTender + cancelTender in both invocation orders
  for (const order of ["awardFirst", "cancelFirst"]) {
    const h = installTenderHarness(baseFixture());
    try {
      const t = await tenderService.createTender(
        { scrapRecordId: "scr-1", title: `AwardCancel ${order}`, quantityKg: 400, closesAt: new Date(Date.now() + 86_400_000).toISOString() },
        "org-ind-1"
      );
      await tenderService.publishTender(t.id, "org-ind-1");
      const sub = await tenderService.submitOffer(t.id, { pricePerKg: 60 }, "u-d1", "org-dlr-1");
      await tenderService.closeTender(t.id, "org-ind-1");
      await tenderService.evaluateSubmission(t.id, sub.id, { status: "ELIGIBLE" }, "org-ind-1");

      const ops =
        order === "awardFirst"
          ? [
              tenderService.awardTender(t.id, { submissionId: sub.id, selectionReason: "Best terms" }, "org-ind-1", "user-ind-1"),
              tenderService.cancelTender(t.id, "org-ind-1"),
            ]
          : [
              tenderService.cancelTender(t.id, "org-ind-1"),
              tenderService.awardTender(t.id, { submissionId: sub.id, selectionReason: "Best terms" }, "org-ind-1", "user-ind-1"),
            ];

      const results = await Promise.allSettled(ops);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(results.filter((r) => r.status === "rejected").length, 1);

      const st = h.getState();
      const tenderRow = st.tenders[0];
      const scrapRow = st.scrapRecords[0];

      assert.ok(Number(scrapRow.availableQuantityKg) >= 0);
      assert.ok(Number(scrapRow.listedQuantityKg) >= 0);

      if (tenderRow.status === "AWARDED") {
        assert.equal(st.tenderAwards.length, 1);
        assert.equal(Number(scrapRow.soldQuantityKg), 400);
        assert.equal(Number(scrapRow.listedQuantityKg), 0);
        assert.equal(Number(scrapRow.availableQuantityKg), 600);
      } else {
        assert.equal(tenderRow.status, "CANCELLED");
        assert.equal(st.tenderAwards.length, 0);
        assert.equal(Number(scrapRow.soldQuantityKg), 0);
        assert.equal(Number(scrapRow.listedQuantityKg), 0);
        assert.equal(Number(scrapRow.availableQuantityKg), 1000);
      }
    } finally {
      h.restore();
    }
  }
});

test("ISS-008 Quotation Defense-in-Depth: blocks historical TENDER quotation lifecycle ops without affecting normal QUOTATION flow", async () => {
  const fixture = baseFixture();
  // Reserve 200 kg for normal quotation listing so reconcileScrapOnSale validates listedQuantityKg cleanly
  fixture.scrapRecords[0].listedQuantityKg = new Prisma.Decimal(200);
  fixture.scrapRecords[0].availableQuantityKg = new Prisma.Decimal(800);
  fixture.scrapRecords[0].status = "PARTIALLY_LISTED";
  fixture.quotations = [
    {
      id: "qot-hist-tender",
      listingId: "lst-tender-mode",
      buyerId: "org-dlr-1",
      pricePerKg: new Prisma.Decimal(55),
      quantityKg: new Prisma.Decimal(500),
      totalValue: new Prisma.Decimal(27500),
      status: "SUBMITTED",
      validUntil: null,
    },
  ];

  const harness = installTenderHarness(fixture);
  try {
    // 1. All quotation lifecycle operations against TENDER-mode listing are rejected
    await assert.rejects(
      () => createQuotation({ listingId: "lst-tender-mode", pricePerKg: 50, quantityKg: 100 }, "u-d1", "org-dlr-1"),
      (err) => err.statusCode === 400 && /Tender listings/i.test(err.message)
    );
    await assert.rejects(
      () => acceptQuotation("qot-hist-tender", "org-ind-1", "u-ind-1"),
      (err) => err.statusCode === 400 && /Tender listings/i.test(err.message)
    );
    await assert.rejects(
      () => rejectQuotation("qot-hist-tender", "org-ind-1"),
      (err) => err.statusCode === 400 && /Tender listings/i.test(err.message)
    );
    await assert.rejects(
      () => withdrawQuotation("qot-hist-tender", "org-dlr-1"),
      (err) => err.statusCode === 400 && /Tender listings/i.test(err.message)
    );
    assert.equal(harness.getState().sales.length, 0);
    assert.equal(harness.getState().quotations[0].status, "SUBMITTED");

    // 2. Normal QUOTATION lifecycle operations remain unaffected
    const q1 = await createQuotation(
      { listingId: "lst-quote-mode", pricePerKg: 60, quantityKg: 200, paymentTerms: "ADVANCE" },
      "u-d1",
      "org-dlr-1"
    );
    const q2 = await createQuotation(
      { listingId: "lst-quote-mode", pricePerKg: 58, quantityKg: 200, paymentTerms: "ADVANCE" },
      "u-d2",
      "org-dlr-2"
    );
    const withdrawn = await withdrawQuotation(q2.id, "org-dlr-2");
    assert.equal(withdrawn.status, "WITHDRAWN");

    const accepted = await acceptQuotation(q1.id, "org-ind-1", "u-ind-1");
    assert.equal(accepted.status, "ACCEPTED");
    assert.equal(harness.getState().sales.length, 1);
    assert.equal(Number(harness.getState().scrapRecords[0].soldQuantityKg), 200);
    assert.equal(Number(harness.getState().scrapRecords[0].availableQuantityKg), 800);
  } finally {
    harness.restore();
  }
});
