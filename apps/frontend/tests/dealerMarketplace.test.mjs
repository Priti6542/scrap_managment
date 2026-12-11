import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Minimal DOM shim for React 19 createRoot + act without external jsdom dependency
function setupDomEnv() {
  class FakeNode {
    constructor(nodeType, nodeName) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
      this.ownerDocument = doc;
      this._text = '';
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
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
    }
    contains(target) {
      if (target === this) return true;
      return this.childNodes.some((c) => c.contains(target));
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      if (this.nodeType === 3) {
        this._text = String(v ?? '');
      } else {
        this.childNodes = [];
        if (v !== '' && v !== null && v !== undefined) {
          this.appendChild(new FakeText(v));
        }
      }
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName, namespaceURI = 'http://www.w3.org/1999/xhtml') {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.attributes = {};
      this.style = {};
      this.listeners = {};
      this.value = '';
      this.defaultValue = '';
      this.selected = false;
      this.defaultSelected = false;
      this.disabled = false;
    }
    get options() { return this.querySelectorAll('option'); }
    get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
    focus() {}
    blur() {}
    setAttribute(k, v) { this.attributes[k] = String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    getAttribute(k) { return this.attributes[k] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    removeEventListener(type, fn) {
      if (this.listeners[type]) {
        this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
      }
    }
    querySelectorAll(selector) {
      const tag = selector.toUpperCase();
      const out = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 1) {
            if (c.tagName === tag) out.push(c);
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
      super(3, '#text');
      this._text = String(text ?? '');
    }
    get nodeValue() { return this._text; }
    set nodeValue(v) { this._text = String(v ?? ''); }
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
    createComment: () => new FakeNode(8, '#comment'),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  doc.documentElement = new FakeElement('html');
  doc.body = new FakeElement('body');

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
    location: { pathname: '/dealer/marketplace' },
    addEventListener: () => {},
    removeEventListener: () => {},
    navigator: globalThis.navigator || { userAgent: 'node' },
  };
  doc.defaultView = globalThis.window;
  globalThis.atob = (b64) => Buffer.from(b64, 'base64').toString('utf8');
  return doc;
}

const doc = setupDomEnv();
const require = createRequire('D:/React Projects/Scrap-Management-System-/apps/frontend/package.json');
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Routes, Route, useLocation } = require('react-router-dom');
const { createServer } = await import('file:///D:/React%20Projects/Scrap-Management-System-/apps/frontend/node_modules/vite/dist/node/index.js');

const vite = await createServer({
  root: 'D:/React Projects/Scrap-Management-System-/apps/frontend',
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
  ssr: {
    external: ['react', 'react-dom', 'react-router-dom', 'zustand', 'lucide-react', 'axios'],
  },
});

function getReactProps(el) {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  return key ? el[key] : {};
}

const SAMPLE_LISTINGS = [
  {
    id: 'lst-copper-1',
    status: 'PUBLISHED',
    sellingMode: 'QUOTATION',
    quantityKg: 500,
    expectedPricePerKg: 650,
    closesAt: '2026-12-31T00:00:00.000Z',
    scrapRecord: {
      description: 'Clean insulated copper wire',
      locationLabel: 'Mumbai Industrial Yard',
      category: { id: 'cat-copper', name: 'Copper Wire' },
      owner: { id: 'org-ind-1', companyName: 'Apex Steel Mills', businessType: 'INDUSTRY' },
    },
  },
  {
    id: 'lst-steel-2',
    status: 'PUBLISHED',
    sellingMode: 'AUCTION',
    quantityKg: 1200,
    expectedPricePerKg: 48,
    closesAt: '2026-12-28T00:00:00.000Z',
    scrapRecord: {
      description: 'Heavy structural steel beams',
      locationLabel: 'Pune Plant',
      category: { id: 'cat-steel', name: 'Heavy Steel' },
      owner: { id: 'org-ind-2', companyName: 'Beta Metals', businessType: 'INDUSTRY' },
    },
  },
];

const SAMPLE_CATEGORIES = [
  { id: 'cat-copper', name: 'Copper Wire' },
  { id: 'cat-steel', name: 'Heavy Steel' },
];

const validTokenFor = (role) => {
  const payload = Buffer.from(JSON.stringify({ id: `u-${role}`, role, exp: 4102444800 })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.sig`;
};

test.after(async () => {
  await vite.close();
});

test('ISS-005: DealerMarketplace renders loading, success data, search/filters, and quotation navigation without runtime errors', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const DealerMarketplace = (await vite.ssrLoadModule('/src/pages/dealer/DealerMarketplace.jsx')).default;

  const origGetListings = ApiService.getListings;
  const origGetCategories = ApiService.getCategories;

  let resolveListings;
  const listingCalls = [];
  ApiService.getCategories = async () => ({ data: { success: true, data: SAMPLE_CATEGORIES } });
  ApiService.getListings = (params) => {
    listingCalls.push(params);
    if (listingCalls.length === 1) {
      return new Promise((res) => { resolveListings = res; });
    }
    const items = SAMPLE_LISTINGS.filter((l) => {
      if (params.categoryId && l.scrapRecord.category.id !== params.categoryId) return false;
      if (params.sellingMode && l.sellingMode !== params.sellingMode) return false;
      return true;
    });
    return Promise.resolve({ data: { success: true, data: items } });
  };

  function LocationSpy() {
    const loc = useLocation();
    return React.createElement('div', { 'data-testid': 'location-spy' }, `${loc.pathname}${loc.search}`);
  }

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 1 & 3. Mount -> triggers initial render + loading state
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dealer/marketplace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/dealer/marketplace', element: React.createElement(DealerMarketplace) }),
            React.createElement(Route, { path: '/dealer/submit-quotation', element: React.createElement(LocationSpy) })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.ok(container.textContent.includes('Loading marketplace...'));

    // 4. Resolve API data -> renders real INDUSTRY listing cards & excludes DEALER/non-PUBLISHED listings
    await act(async () => {
      resolveListings({
        data: {
          success: true,
          data: [
            ...SAMPLE_LISTINGS,
            {
              id: 'lst-dlr-excluded',
              status: 'PUBLISHED',
              sellingMode: 'QUOTATION',
              quantityKg: 250,
              expectedPricePerKg: 700,
              scrapRecord: {
                description: 'Rival Dealer Brass',
                locationLabel: 'Surat',
                category: { id: 'cat-brass', name: 'Dealer Rival Brass' },
                owner: { id: 'org-dlr-9', companyName: 'Rival Dealer', businessType: 'DEALER' },
              },
            },
          ],
        },
      });
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.ok(container.textContent.includes('Copper Wire'));
    assert.ok(!container.textContent.includes('Dealer Rival Brass'));
    assert.ok(container.textContent.includes('500 kg'));
    assert.ok(container.textContent.includes('Mumbai Industrial Yard'));
    assert.ok(container.textContent.includes('Heavy Steel'));
    assert.ok(container.textContent.includes('Submit Quotation'));
    assert.ok(container.textContent.includes('Place Bid'));

    // 7. Search filtering works cleanly without errors
    const searchInput = container.querySelectorAll('input')[0];
    await act(async () => {
      getReactProps(searchInput).onChange({ target: { value: 'Copper' } });
    });
    assert.ok(container.textContent.includes('Copper Wire'));
    assert.equal(container.textContent.includes('Heavy Structural Steel'), false);

    // Clear search and test sellingMode + category selects
    await act(async () => {
      getReactProps(searchInput).onChange({ target: { value: '' } });
    });
    const selects = container.querySelectorAll('select');
    await act(async () => {
      getReactProps(selects[0]).onChange({ target: { value: 'AUCTION' } });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    assert.ok(listingCalls.some((c) => c.sellingMode === 'AUCTION'));

    await act(async () => {
      getReactProps(selects[0]).onChange({ target: { value: 'all' } });
      getReactProps(selects[1]).onChange({ target: { value: 'cat-copper' } });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    assert.ok(listingCalls.some((c) => c.categoryId === 'cat-copper'));

    // 8 & 9. Clicking "Submit Quotation" navigates to /dealer/submit-quotation?listingId=lst-copper-1
    const offerBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Submit Quotation'));
    assert.ok(offerBtn);
    await act(async () => {
      getReactProps(offerBtn).onClick();
    });
    assert.equal(container.textContent, '/dealer/submit-quotation?listingId=lst-copper-1');
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListings = origGetListings;
    ApiService.getCategories = origGetCategories;
  }
});

test('ISS-005: DealerMarketplace renders empty state and API error state + retry cleanly', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const DealerMarketplace = (await vite.ssrLoadModule('/src/pages/dealer/DealerMarketplace.jsx')).default;

  const origGetListings = ApiService.getListings;
  const origGetCategories = ApiService.getCategories;

  let mode = 'empty';
  ApiService.getCategories = async () => ({ data: { success: true, data: [] } });
  ApiService.getListings = async () => {
    if (mode === 'empty') return { data: { success: true, data: [] } };
    if (mode === 'error') throw new Error('Network failure');
    return { data: { success: true, data: SAMPLE_LISTINGS } };
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 5. Empty API response renders empty state
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(DealerMarketplace))
      );
      await new Promise((r) => setTimeout(r, 30));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.ok(container.textContent.includes('No listings found'));

    // 6. API failure renders error state & Retry button recovers when API succeeds
    mode = 'error';
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, { key: 'err' }, React.createElement(DealerMarketplace))
      );
      await new Promise((r) => setTimeout(r, 30));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.ok(container.textContent.includes('Failed to load marketplace listings'));

    const retryBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Retry'));
    assert.ok(retryBtn);
    mode = 'success';
    await act(async () => {
      getReactProps(retryBtn).onClick();
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.ok(container.textContent.includes('Copper Wire'));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListings = origGetListings;
    ApiService.getCategories = origGetCategories;
  }
});

test('ISS-005 RBAC check: Unauthorized users cannot access /dealer/marketplace via ProtectedRoute', async () => {
  const { useAuthStore } = await vite.ssrLoadModule('/src/store/authStore.js');
  const ProtectedRoute = (await vite.ssrLoadModule('/src/routes/ProtectedRoute.jsx')).default;
  const { USER_ROLES } = await vite.ssrLoadModule('/src/core/constants/app.constant.js');

  function Marker({ label }) {
    return React.createElement('div', null, label);
  }

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // Unauthenticated -> /login
    await act(async () => { useAuthStore.getState().logout(); });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dealer/marketplace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/login', element: React.createElement(Marker, { label: 'REDIRECTED_LOGIN' }) }),
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: [USER_ROLES.DEALER] }) },
              React.createElement(Route, { path: '/dealer/marketplace', element: React.createElement(Marker, { label: 'DEALER_OK' }) })
            )
          )
        )
      );
    });
    assert.equal(container.textContent, 'REDIRECTED_LOGIN');

    // BUYER trying /dealer/marketplace -> /buyer/dashboard
    await act(async () => {
      useAuthStore.getState().login({
        user: { id: 'u-buy', role: 'BUYER', contactName: 'Buyer' },
        token: validTokenFor('BUYER'),
      });
    });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: 'buyer-test', initialEntries: ['/dealer/marketplace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/login', element: React.createElement(Marker, { label: 'REDIRECTED_LOGIN' }) }),
            React.createElement(Route, { path: '/buyer/dashboard', element: React.createElement(Marker, { label: 'REDIRECTED_BUYER' }) }),
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: [USER_ROLES.DEALER] }) },
              React.createElement(Route, { path: '/dealer/marketplace', element: React.createElement(Marker, { label: 'DEALER_OK' }) })
            )
          )
        )
      );
    });
    assert.equal(container.textContent, 'REDIRECTED_BUYER');
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('ISS-010 BuyerMarketplace filters DEALER-owned listings cleanly & excludes INDUSTRY listings', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const BuyerMarketplace = (await vite.ssrLoadModule('/src/pages/buyer/BuyerMarketplace.jsx')).default;

  const origGetListings = ApiService.getListings;
  ApiService.getListings = async () => ({
    data: {
      success: true,
      data: [
        {
          id: 'lst-dlr',
          sellingMode: 'QUOTATION',
          quantityKg: 400,
          expectedPricePerKg: 90,
          scrapRecord: {
            description: 'Dealer Copper Ingots',
            category: { id: 'cat-c', name: 'Copper Ingots' },
            owner: { id: 'org-d1', companyName: 'Metro Dealers', businessType: 'DEALER' },
          },
        },
        {
          id: 'lst-ind',
          sellingMode: 'QUOTATION',
          quantityKg: 900,
          expectedPricePerKg: 45,
          scrapRecord: {
            description: 'Industry Steel Scrap',
            category: { id: 'cat-s', name: 'Industrial Steel' },
            owner: { id: 'org-i1', companyName: 'Apex Steel', businessType: 'INDUSTRY' },
          },
        },
      ],
    },
  });

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: 'buyer-mkt', initialEntries: ['/buyer/marketplace'] },
          React.createElement(BuyerMarketplace)
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(container.textContent.includes('Copper Ingots'));
    assert.ok(container.textContent.includes('Dealer Copper Ingots'));
    assert.ok(!container.textContent.includes('Industrial Steel'));
    assert.ok(!container.textContent.includes('Industry Steel Scrap'));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListings = origGetListings;
  }
});

test('ISS-010 DealerQuotation two tabs, PurchasedScrap sent-scope, BuyerQuotation & Industry Quotation relations', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const DealerQuotation = (await vite.ssrLoadModule('/src/pages/dealer/DealerQuotation.jsx')).default;
  const PurchasedScrap = (await vite.ssrLoadModule('/src/pages/dealer/PurchasedScrap.jsx')).default;
  const BuyerQuotation = (await vite.ssrLoadModule('/src/pages/buyer/BuyerQuotation.jsx')).default;
  const IndustryQuotation = (await vite.ssrLoadModule('/src/pages/industry/Quotation.jsx')).default;

  const origGetQuotations = ApiService.getQuotations;
  const origAccept = ApiService.acceptQuotation;
  const origReject = ApiService.rejectQuotation;
  const origGetListings = ApiService.getListings;
  const origConfirm = globalThis.window.confirm;

  const calls = [];
  const acceptCalls = [];
  const rejectCalls = [];

  const sentRows = [
    {
      id: 'q-sent-1',
      listingId: 'lst-ind-1',
      pricePerKg: 60,
      quantityKg: 500,
      totalValue: 30000,
      status: 'SUBMITTED',
      paymentTerms: 'ADVANCE',
      createdAt: new Date().toISOString(),
      buyer: {
        companyName: 'Metro Dealers',
        contactName: 'Karan Patel',
        contactPhone: '9000011111',
      },
      listing: {
        scrapRecord: {
          description: 'Clean Aluminium Extrusions',
          category: { id: 'cat-al', name: 'Aluminium' },
          owner: { companyName: 'Apex Steel Mills', businessType: 'INDUSTRY' },
        },
      },
    },
  ];

  let receivedRows = [
    {
      id: 'q-rec-1',
      listingId: 'lst-dlr-1',
      pricePerKg: 95,
      quantityKg: 400,
      totalValue: 38000,
      status: 'SUBMITTED',
      paymentTerms: 'ON_PICKUP',
      note: 'Can pick up tomorrow',
      createdAt: new Date().toISOString(),
      buyer: {
        companyName: 'Eco Foundries',
        contactName: 'Rohan Mehta',
        contactPhone: '9888877777',
        businessType: 'BUYER',
      },
      listing: {
        scrapRecord: {
          description: 'Processed Copper Granules',
          category: { id: 'cat-cu', name: 'Copper Granules' },
          owner: { companyName: 'Metro Recyclers', businessType: 'DEALER' },
        },
      },
    },
    {
      id: 'q-rec-non-buyer',
      listingId: 'lst-dlr-1',
      pricePerKg: 99,
      quantityKg: 400,
      totalValue: 39600,
      status: 'SUBMITTED',
      paymentTerms: 'ADVANCE',
      createdAt: new Date().toISOString(),
      buyer: {
        companyName: 'Unauthorized Rival Dealer',
        contactName: 'Other Dealer',
        contactPhone: '9111122222',
        businessType: 'DEALER',
      },
      listing: {
        scrapRecord: {
          description: 'Processed Copper Granules',
          category: { id: 'cat-cu', name: 'Copper Granules' },
          owner: { companyName: 'Metro Recyclers', businessType: 'DEALER' },
        },
      },
    },
    {
      id: 'q-rec-2',
      listingId: 'lst-dlr-1',
      pricePerKg: 88,
      quantityKg: 400,
      totalValue: 35200,
      status: 'ACCEPTED',
      paymentTerms: 'ADVANCE',
      createdAt: new Date().toISOString(),
      buyer: {
        companyName: 'Sunrise Alloys',
        contactName: 'Anita Shah',
        contactPhone: '9777766666',
        businessType: 'BUYER',
      },
      listing: {
        scrapRecord: {
          description: 'Processed Copper Granules',
          category: { id: 'cat-cu', name: 'Copper Granules' },
          owner: { companyName: 'Metro Recyclers', businessType: 'DEALER' },
        },
      },
    },
  ];

  let buyerViewMode = false;
  ApiService.getQuotations = async (params = {}) => {
    calls.push(params);
    if (buyerViewMode || params.scope === 'received') {
      return { data: { success: true, data: receivedRows } };
    }
    return { data: { success: true, data: sentRows } };
  };
  ApiService.acceptQuotation = async (id) => {
    acceptCalls.push(id);
    receivedRows = receivedRows.map((q) => (q.id === id ? { ...q, status: 'ACCEPTED' } : q));
    return { data: { success: true, data: { id, status: 'ACCEPTED' } } };
  };
  ApiService.rejectQuotation = async (id) => {
    rejectCalls.push(id);
    receivedRows = receivedRows.map((q) => (q.id === id ? { ...q, status: 'REJECTED' } : q));
    return { data: { success: true, data: { id, status: 'REJECTED' } } };
  };
  ApiService.getListings = async () => ({ data: { success: true, data: [] } });
  globalThis.window.confirm = () => true;

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 1. DealerQuotation Submitted Offers (scope: 'sent')
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: 'dlr-qot', initialEntries: ['/dealer/quotations'] },
          React.createElement(DealerQuotation)
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(calls[0], { scope: 'sent' });
    assert.ok(container.textContent.includes('Aluminium'));
    assert.ok(container.textContent.includes('Seller: Apex Steel Mills'));
    assert.ok(container.textContent.includes('Withdraw'));

    // 2. Switch to Received Buyer Offers (scope: 'received')
    const recTabBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Received Buyer Offers'));
    await act(async () => {
      getReactProps(recTabBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(calls[1], { scope: 'received' });
    assert.ok(container.textContent.includes('Copper Granules'));
    assert.ok(container.textContent.includes('Buyer: Eco Foundries'));
    assert.ok(!container.textContent.includes('Unauthorized Rival Dealer'));
    assert.ok(container.textContent.includes('Rohan Mehta'));
    assert.ok(container.textContent.includes('9888877777'));
    assert.ok(container.textContent.includes('Seller: Metro Recyclers'));
    assert.ok(container.textContent.includes('Can pick up tomorrow'));
    // Withdraw must NOT appear on received tab; Accept/Reject appear ONLY for SUBMITTED row (1 pair)
    assert.equal(container.querySelectorAll('button').filter((b) => b.textContent.trim() === 'Withdraw').length, 0);
    const acceptBtns = container.querySelectorAll('button').filter((b) => b.textContent.trim() === 'Accept');
    const rejectBtns = container.querySelectorAll('button').filter((b) => b.textContent.trim() === 'Reject');
    assert.equal(acceptBtns.length, 1);
    assert.equal(rejectBtns.length, 1);

    // 3. Reject & Accept flows refresh received offers
    await act(async () => {
      getReactProps(rejectBtns[0]).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(rejectCalls, ['q-rec-1']);
    assert.ok(container.textContent.includes('Buyer quotation rejected.'));

    // Reset q-rec-1 back to SUBMITTED to also exercise Accept path cleanly
    receivedRows = receivedRows.map((q) => (q.id === 'q-rec-1' ? { ...q, status: 'SUBMITTED' } : q));
    const refreshBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Refresh'));
    await act(async () => {
      getReactProps(refreshBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    const acceptBtn2 = container.querySelectorAll('button').find((b) => b.textContent.trim() === 'Accept');
    await act(async () => {
      getReactProps(acceptBtn2).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(acceptCalls, ['q-rec-1']);
    assert.ok(container.textContent.includes('Buyer quotation accepted and inventory updated.'));

    // 4. PurchasedScrap calls scope=sent
    const preCalls = calls.length;
    await act(async () => {
      root.render(React.createElement(PurchasedScrap));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.deepEqual(calls[preCalls], { scope: 'sent' });
    assert.ok(container.textContent.includes('Aluminium'));

    // 5. BuyerQuotation displays Dealer seller name & category cleanly
    buyerViewMode = true;
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: 'buy-qot', initialEntries: ['/buyer/quotations'] },
          React.createElement(BuyerQuotation)
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Copper Granules'));
    assert.ok(container.textContent.includes('Dealer: Metro Recyclers'));

    // 6. Industry/Quotation displays category & buyer companyName cleanly
    buyerViewMode = false;
    await act(async () => {
      root.render(React.createElement(IndustryQuotation));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Aluminium'));
    assert.ok(container.textContent.includes('Metro Dealers'));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getQuotations = origGetQuotations;
    ApiService.acceptQuotation = origAccept;
    ApiService.rejectQuotation = origReject;
    ApiService.getListings = origGetListings;
    globalThis.window.confirm = origConfirm;
  }
});
