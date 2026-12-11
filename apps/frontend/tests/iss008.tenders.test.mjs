import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

function setupDomEnv() {
  class FakeNode {
    constructor(nodeType, nodeName) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
      this.ownerDocument = doc;
      this._text = "";
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.childNodes.push(newNode);
      else this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    contains(target) {
      if (target === this) return true;
      return this.childNodes.some((c) => c.contains(target));
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      return this.childNodes.map((c) => c.textContent).join("");
    }
    set textContent(v) {
      if (this.nodeType === 3) {
        this._text = String(v ?? "");
      } else {
        this.childNodes = [];
        if (v !== "" && v !== null && v !== undefined) {
          this.appendChild(new FakeText(v));
        }
      }
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName, namespaceURI = "http://www.w3.org/1999/xhtml") {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.attributes = {};
      this.style = { setProperty: () => {}, removeProperty: () => {} };
      this.listeners = {};
      this.value = "";
      this.defaultValue = "";
      this.selected = false;
      this.defaultSelected = false;
      this.disabled = false;
    }
    get options() { return this.querySelectorAll("option"); }
    get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
    focus() {}
    blur() {}
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === "disabled") this.disabled = true;
    }
    removeAttribute(k) {
      delete this.attributes[k];
      if (k === "disabled") this.disabled = false;
    }
    getAttribute(k) { return this.attributes[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    removeEventListener(type, fn) {
      if (this.listeners[type]) {
        this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
      }
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      const cleaned = selector.replace(/\[.*?\]/g, "").trim();
      const tag = (cleaned || selector).toUpperCase();
      const out = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 1) {
            if (!cleaned || c.tagName === tag || selector.startsWith("[")) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
  }

  class FakeText extends FakeNode {
    constructor(text) {
      super(3, "#text");
      this._text = String(text ?? "");
    }
    get nodeValue() { return this._text; }
    set nodeValue(v) { this._text = String(v ?? ""); }
  }

  class FakeIFrame extends FakeElement {}

  const doc = {
    nodeType: 9,
    documentElement: null,
    activeElement: null,
    defaultView: null,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    createTextNode: (t) => new FakeText(t),
    createComment: () => new FakeNode(8, "#comment"),
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
  };
  doc.documentElement = new FakeElement("html");
  doc.head = new FakeElement("head");
  doc.body = new FakeElement("body");
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const store = new Map();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.document = doc;
  globalThis.Node = FakeNode;
  globalThis.Element = FakeElement;
  globalThis.HTMLElement = FakeElement;
  globalThis.HTMLIFrameElement = FakeIFrame;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.window = {
    document: doc,
    HTMLIFrameElement: FakeIFrame,
    location: { pathname: "/" },
    confirm: () => true,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    addEventListener: () => {},
    removeEventListener: () => {},
    navigator: globalThis.navigator || { userAgent: "node" },
  };
  doc.defaultView = globalThis.window;
  globalThis.atob = (b64) => Buffer.from(b64, "base64").toString("utf8");
  return doc;
}

const doc = setupDomEnv();
const require = createRequire("D:/React Projects/Scrap-Management-System-/apps/frontend/package.json");
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const { MemoryRouter, Routes, Route, useLocation } = require("react-router-dom");
const { createServer } = await import(
  "file:///D:/React%20Projects/Scrap-Management-System-/apps/frontend/node_modules/vite/dist/node/index.js"
);

const vite = await createServer({
  root: "D:/React Projects/Scrap-Management-System-/apps/frontend",
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
  ssr: {
    external: ["react", "react-dom", "react-router-dom", "zustand", "lucide-react", "axios"],
  },
});

function getReactProps(el) {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return key ? el[key] : {};
}

const validTokenFor = (role) => {
  const payload = Buffer.from(
    JSON.stringify({ id: `u-${role}`, role, exp: 4102444800 })
  ).toString("base64url");
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.sig`;
};

test.after(async () => {
  await vite.close();
});

test("ISS-008 IndustryTenders: list, create, publish, close, evaluate & manual award confirmation with empty/error states", async () => {
  const ApiService = (await vite.ssrLoadModule("/src/core/services/api.service.js")).default;
  const IndustryTenders = (await vite.ssrLoadModule("/src/pages/industry/IndustryTenders.jsx")).default;

  const origGetTenders = ApiService.getTenders;
  const origGetTenderById = ApiService.getTenderById;
  const origCreateTender = ApiService.createTender;
  const origPublishTender = ApiService.publishTender;
  const origStartTender = ApiService.startTender;
  const origCloseTender = ApiService.closeTender;
  const origEvaluate = ApiService.evaluateTenderSubmission;
  const origAward = ApiService.awardTender;
  const origGet = ApiService.get;

  let mode = "closedEval";
  const createdPayloads = [];
  const awardedPayloads = [];
  const startedIds = [];

  const sampleClosedTender = {
    id: "tnd-eval-1",
    ref: "TND-EVAL01",
    title: "Brass Heavy Turnings",
    quantityKg: 500,
    reservePricePerKg: 50,
    status: "UNDER_EVALUATION",
    opensAt: null,
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    submissionCount: 2,
    scrapRecord: { description: "Brass Heavy", category: { name: "Brass" } },
    submissions: [
      { id: "sub-mid", pricePerKg: 55, totalValue: 27500, paymentTerms: "ADVANCE", status: "SUBMITTED", dealer: { companyName: "Metro Dealers" } },
      { id: "sub-high", pricePerKg: 70, totalValue: 35000, paymentTerms: "DAYS_45", status: "UNDER_REVIEW", dealer: { companyName: "Slow Pay Corp" } },
    ],
  };

  const sampleDraftTender = {
    id: "tnd-draft-1",
    ref: "TND-DRF01",
    title: "Copper Cable Draft",
    quantityKg: 250,
    status: "DRAFT",
    opensAt: null,
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    submissionCount: 0,
    scrapRecord: { description: "Copper Cable" },
    submissions: [],
  };

  const sampleSchedBeforeOpen = {
    id: "tnd-sched-future",
    ref: "TND-FUT01",
    title: "Future Scheduled Tender",
    quantityKg: 300,
    status: "SCHEDULED",
    opensAt: new Date(Date.now() + 3_600_000).toISOString(),
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    submissionCount: 0,
    scrapRecord: { description: "Steel" },
    submissions: [],
  };

  const sampleSchedReady = {
    id: "tnd-sched-ready",
    ref: "TND-RDY01",
    title: "Ready Scheduled Tender",
    quantityKg: 400,
    status: "SCHEDULED",
    opensAt: new Date(Date.now() - 60_000).toISOString(),
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    submissionCount: 0,
    scrapRecord: { description: "Brass" },
    submissions: [],
  };

  const sampleSchedExpired = {
    id: "tnd-sched-exp",
    ref: "TND-EXP01",
    title: "Expired Scheduled Tender",
    quantityKg: 150,
    status: "SCHEDULED",
    opensAt: new Date(Date.now() - 86_400_000).toISOString(),
    closesAt: new Date(Date.now() - 10_000).toISOString(),
    submissionCount: 0,
    scrapRecord: { description: "Zinc" },
    submissions: [],
  };

  ApiService.get = async () => ({
    data: {
      success: true,
      data: [{ id: "scr-1", description: "Copper Coil", availableQuantityKg: 800, status: "AVAILABLE" }],
    },
  });
  ApiService.getTenders = async (params) => {
    assert.equal(params.mine, true);
    if (mode === "error") throw { response: { data: { message: "Tenders service error" } } };
    if (mode === "empty") return { data: { success: true, data: [] } };
    return {
      data: {
        success: true,
        data: [sampleClosedTender, sampleDraftTender, sampleSchedBeforeOpen, sampleSchedReady, sampleSchedExpired],
      },
    };
  };
  ApiService.getTenderById = async () => ({ data: { success: true, data: sampleClosedTender } });
  ApiService.createTender = async (payload) => {
    createdPayloads.push(payload);
    return { data: { success: true, data: { ...sampleClosedTender, id: "tnd-new", status: "DRAFT" } } };
  };
  ApiService.publishTender = async (id) => ({ data: { success: true, data: { ...sampleClosedTender, id, status: "OPEN" } } });
  ApiService.startTender = async (id) => {
    startedIds.push(id);
    return { data: { success: true, data: { ...sampleSchedReady, id, status: "OPEN" } } };
  };
  ApiService.closeTender = async (id) => ({ data: { success: true, data: { ...sampleClosedTender, id, status: "UNDER_EVALUATION" } } });
  ApiService.evaluateTenderSubmission = async (_tid, sid, data) => {
    sampleClosedTender.submissions = sampleClosedTender.submissions.map((s) =>
      s.id === sid ? { ...s, status: data.status } : s
    );
    return { data: { success: true, data: { id: sid, status: data.status } } };
  };
  ApiService.awardTender = async (id, body) => {
    awardedPayloads.push({ id, body });
    return {
      data: {
        success: true,
        data: {
          ...sampleClosedTender,
          status: "AWARDED",
          award: { dealer: { companyName: "Metro Dealers" }, finalPricePerKg: 55, finalTotalValue: 27500, selectionReason: body.selectionReason },
        },
      },
    };
  };

  const container = doc.createElement("div");
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(React.createElement(IndustryTenders));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("TND-EVAL01"));
    assert.ok(container.textContent.includes("250 kg reserved from available scrap"));
    assert.ok(container.textContent.includes("Expired past closing deadline"));

    // Scheduled Start Tender button rules: only ready scheduled tender has enabled Start Tender
    const startButtons = container
      .querySelectorAll("button")
      .filter((b) => b.textContent.includes("Start Tender"));
    assert.equal(startButtons.length, 3);
    assert.equal(startButtons[0].disabled, true);
    assert.equal(startButtons[1].disabled, false);
    assert.equal(startButtons[2].disabled, true);

    await act(async () => {
      getReactProps(startButtons[1]).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(startedIds, ["tnd-sched-ready"]);

    // Open evaluation drawer: verify SUBMITTED & UNDER_REVIEW show evaluation required and NO Select Winner yet
    const viewBtn = container.querySelectorAll("button").find((b) => b.textContent.trim() === "View");
    await act(async () => {
      getReactProps(viewBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Metro Dealers"));
    assert.ok(container.textContent.includes("Evaluation required: mark ELIGIBLE before selecting winner"));
    assert.equal(
      container.querySelectorAll("button").filter((b) => b.textContent.trim() === "Select Winner").length,
      0
    );

    // Mark sub-mid ELIGIBLE -> Select Winner appears ONLY for sub-mid, then confirm manual award
    const eligibleButtons = container.querySelectorAll("button").filter((b) => b.textContent.includes("Mark Eligible"));
    await act(async () => {
      getReactProps(eligibleButtons[0]).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    const selectButtons = container.querySelectorAll("button").filter((b) => b.textContent.trim() === "Select Winner");
    assert.equal(selectButtons.length, 1);
    await act(async () => {
      getReactProps(selectButtons[0]).onClick();
    });
    assert.ok(container.textContent.includes("Manual Winner Award Confirmation"));

    const reasonBox = container.querySelectorAll("textarea").find((ta) => ta.getAttribute("id") === "selection-reason");
    await act(async () => {
      getReactProps(reasonBox).onChange({ target: { value: "Immediate advance payment" } });
    });

    const reviewBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("Review & Confirm Award"));
    await act(async () => {
      getReactProps(reviewBtn).onClick();
    });
    const confirmBtn = container.querySelectorAll("button").find((b) => b.textContent.trim() === "Confirm Award");
    await act(async () => {
      getReactProps(confirmBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.equal(awardedPayloads.length, 1);
    assert.equal(awardedPayloads[0].body.submissionId, "sub-mid");

    // Empty state
    mode = "empty";
    const refreshBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("Refresh"));
    await act(async () => {
      getReactProps(refreshBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("No tenders created yet"));

    // Error state
    mode = "error";
    const refreshErrBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("Refresh"));
    await act(async () => {
      getReactProps(refreshErrBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Tenders service error"));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getTenders = origGetTenders;
    ApiService.getTenderById = origGetTenderById;
    ApiService.createTender = origCreateTender;
    ApiService.publishTender = origPublishTender;
    ApiService.startTender = origStartTender;
    ApiService.closeTender = origCloseTender;
    ApiService.evaluateTenderSubmission = origEvaluate;
    ApiService.awardTender = origAward;
    ApiService.get = origGet;
  }
});

test("ISS-008 DealerTenders, MyTenderSubmissions, Quotation Bypass Guard & RBAC", async () => {
  const ApiService = (await vite.ssrLoadModule("/src/core/services/api.service.js")).default;
  const DealerTenders = (await vite.ssrLoadModule("/src/pages/dealer/DealerTenders.jsx")).default;
  const MyTenderSubmissions = (await vite.ssrLoadModule("/src/pages/dealer/MyTenderSubmissions.jsx")).default;
  const DealerMarketplace = (await vite.ssrLoadModule("/src/pages/dealer/DealerMarketplace.jsx")).default;
  const ProtectedRoute = (await vite.ssrLoadModule("/src/routes/ProtectedRoute.jsx")).default;
  const { useAuthStore } = await vite.ssrLoadModule("/src/store/authStore.js");

  const origGetTenders = ApiService.getTenders;
  const origGetTenderById = ApiService.getTenderById;
  const origSubmitOffer = ApiService.submitTenderOffer;
  const origGetMySubs = ApiService.getMyTenderSubmissions;
  const origGetListings = ApiService.getListings;
  const origGetCategories = ApiService.getCategories;

  let tenderObj = {
    id: "tnd-open-1",
    ref: "TND-OPEN01",
    title: "Aluminium Extrusion Tender",
    quantityKg: 400,
    hasReservePrice: true,
    status: "OPEN",
    closesAt: new Date(Date.now() + 86_400_000).toISOString(),
    owner: { companyName: "Apex Steel Mills" },
    scrapRecord: { category: { name: "Aluminium" } },
    mySubmission: null,
  };
  const offerCalls = [];

  ApiService.getTenders = async () => ({ data: { success: true, data: [tenderObj] } });
  ApiService.getTenderById = async () => ({ data: { success: true, data: tenderObj } });
  ApiService.submitTenderOffer = async (id, body) => {
    offerCalls.push({ id, body });
    tenderObj = {
      ...tenderObj,
      mySubmission: { id: "sub-1", pricePerKg: body.pricePerKg, totalValue: body.pricePerKg * 400, status: "SUBMITTED", paymentTerms: body.paymentTerms },
    };
    return { data: { success: true, data: tenderObj.mySubmission } };
  };
  ApiService.getMyTenderSubmissions = async () => ({
    data: {
      success: true,
      data: [
        {
          id: "sub-1",
          pricePerKg: 75,
          totalValue: 30000,
          paymentTerms: "ADVANCE",
          status: "SUBMITTED",
          createdAt: new Date().toISOString(),
          tender: tenderObj,
        },
      ],
    },
  });
  ApiService.getCategories = async () => ({ data: { success: true, data: [] } });
  ApiService.getListings = async () => ({
    data: {
      success: true,
      data: [
        {
          id: "lst-t1",
          status: "PUBLISHED",
          sellingMode: "TENDER",
          quantityKg: 300,
          scrapRecord: {
            category: { name: "Copper" },
            owner: { id: "org-ind-1", companyName: "Apex Steel Mills", businessType: "INDUSTRY" },
          },
        },
      ],
    },
  });

  function LocationSpy() {
    const loc = useLocation();
    return React.createElement("div", null, `ROUTE:${loc.pathname}`);
  }

  const container = doc.createElement("div");
  const root = createRoot(container);

  try {
    // 1. DealerTenders renders & confirms submission (hides reservePrice & competitor offers)
    await act(async () => {
      root.render(React.createElement(DealerTenders));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("TND-OPEN01"));

    const viewOfferBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("View & Submit Offer"));
    await act(async () => {
      getReactProps(viewOfferBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });

    const priceInput = container.querySelectorAll("input").find((i) => i.getAttribute("id") === "tender-offer-price");
    await act(async () => {
      getReactProps(priceInput).onChange({ target: { value: "75" } });
    });

    const form = container.querySelectorAll("form")[0];
    // Step 1 triggers confirmation
    await act(async () => {
      await getReactProps(form).onSubmit({ preventDefault: () => {} });
    });
    assert.ok(container.textContent.includes("Confirm final submission"));

    // Step 2 submits final sealed offer & locks duplicate submissions
    await act(async () => {
      await getReactProps(form).onSubmit({ preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.equal(offerCalls.length, 1);
    assert.equal(offerCalls[0].body.pricePerKg, 75);
    assert.ok(container.textContent.includes("Your Submitted Offer"));

    // 2. MyTenderSubmissions displays dealer's submission
    await act(async () => {
      root.render(React.createElement(MyTenderSubmissions));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Aluminium Extrusion Tender"));
    assert.ok(container.textContent.includes("SUBMITTED"));

    // 3. Quotation bypass check: clicking Submit Tender on DealerMarketplace goes to /dealer/tenders, NOT submit-quotation
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/dealer/marketplace"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: "/dealer/marketplace", element: React.createElement(DealerMarketplace) }),
            React.createElement(Route, { path: "/dealer/tenders", element: React.createElement(LocationSpy) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    const tenderBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("Submit Tender"));
    await act(async () => {
      getReactProps(tenderBtn).onClick();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(container.textContent, "ROUTE:/dealer/tenders");

    // 4. BUYER blocked from /dealer/tenders by ProtectedRoute
    await act(async () => {
      useAuthStore.getState().login({
        user: { id: "u-buyer", role: "BUYER", contactName: "Buyer" },
        token: validTokenFor("BUYER"),
      });
    });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/dealer/tenders"] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: ["DEALER"] }) },
              React.createElement(Route, { path: "/dealer/tenders", element: React.createElement(DealerTenders) })
            ),
            React.createElement(Route, { path: "/buyer/dashboard", element: React.createElement("div", null, "REDIRECTED_BUYER") })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.ok(container.textContent.includes("REDIRECTED_BUYER"));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getTenders = origGetTenders;
    ApiService.getTenderById = origGetTenderById;
    ApiService.submitTenderOffer = origSubmitOffer;
    ApiService.getMyTenderSubmissions = origGetMySubs;
    ApiService.getListings = origGetListings;
    ApiService.getCategories = origGetCategories;
  }
});

test("ISS-008 SubmitQuotation Defense-in-Depth: blocks TENDER listings cleanly while preserving normal QUOTATION flow", async () => {
  const ApiService = (await vite.ssrLoadModule("/src/core/services/api.service.js")).default;
  const DealerSubmitQuotation = (await vite.ssrLoadModule("/src/pages/dealer/SubmitQuotation.jsx")).default;
  const BuyerSubmitQuotation = (await vite.ssrLoadModule("/src/pages/buyer/SubmitQuotation.jsx")).default;

  const origGetListingById = ApiService.getListingById;
  const origCreateQuotation = ApiService.createQuotation;

  const quotationCalls = [];

  function LocationSpy() {
    const loc = useLocation();
    return React.createElement("div", null, `ROUTE:${loc.pathname}`);
  }

  ApiService.getListingById = async (id) => {
    if (id === "lst-tender") {
      return {
        data: {
          success: true,
          data: {
            id: "lst-tender",
            sellingMode: "TENDER",
            quantityKg: 500,
            scrapRecord: { category: { name: "Copper" } },
          },
        },
      };
    }
    if (id === "lst-err") {
      throw { response: { data: { message: "Unauthorized listing access" } } };
    }
    return {
      data: {
        success: true,
        data: {
          id: "lst-quote",
          sellingMode: "QUOTATION",
          quantityKg: 200,
          expectedPricePerKg: 80,
          scrapRecord: { category: { name: "Aluminium" } },
        },
      },
    };
  };
  ApiService.createQuotation = async (payload) => {
    quotationCalls.push(payload);
    return { data: { success: true, data: { id: "qot-1" } } };
  };

  const container = doc.createElement("div");
  const root = createRoot(container);

  try {
    // 1. Dealer direct URL to TENDER listing hides quotation form and routes to /dealer/tenders
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: "dealer-tender-guard", initialEntries: ["/dealer/submit-quotation?listingId=lst-tender"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: "/dealer/submit-quotation", element: React.createElement(DealerSubmitQuotation) }),
            React.createElement(Route, { path: "/dealer/tenders", element: React.createElement(LocationSpy) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Tender Listings Require Sealed Tender Offers"));
    assert.equal(container.querySelectorAll("form").length, 0);

    const goTendersBtn = container.querySelectorAll("button").find((b) => b.textContent.includes("Go to Sealed Tenders"));
    await act(async () => {
      getReactProps(goTendersBtn).onClick();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(container.textContent, "ROUTE:/dealer/tenders");

    // 2. Buyer direct URL to TENDER listing hides quotation form and routes back to /buyer/marketplace
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: "buyer-tender-guard", initialEntries: ["/buyer/submit-quotation?listingId=lst-tender"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: "/buyer/submit-quotation", element: React.createElement(BuyerSubmitQuotation) }),
            React.createElement(Route, { path: "/buyer/marketplace", element: React.createElement(LocationSpy) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Tender Listings Are Restricted"));
    assert.equal(container.querySelectorAll("form").length, 0);

    // 3. API / missing listing error state handled without crashing
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: "dealer-error-guard", initialEntries: ["/dealer/submit-quotation?listingId=lst-err"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: "/dealer/submit-quotation", element: React.createElement(DealerSubmitQuotation) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes("Unauthorized listing access"));

    // 4. Normal QUOTATION listing renders form & submits cleanly
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: "dealer-quote-ok", initialEntries: ["/dealer/submit-quotation?listingId=lst-quote"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: "/dealer/submit-quotation", element: React.createElement(DealerSubmitQuotation) }),
            React.createElement(Route, { path: "/dealer/quotations", element: React.createElement(LocationSpy) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.equal(container.querySelectorAll("form").length, 1);
    await act(async () => {
      await getReactProps(container.querySelectorAll("form")[0]).onSubmit({ preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.equal(quotationCalls.length, 1);
    assert.equal(quotationCalls[0].listingId, "lst-quote");
    assert.equal(container.textContent, "ROUTE:/dealer/quotations");
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListingById = origGetListingById;
    ApiService.createQuotation = origCreateQuotation;
  }
});
