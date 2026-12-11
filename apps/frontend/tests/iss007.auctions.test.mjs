import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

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
      this.style = { setProperty: () => {}, removeProperty: () => {} };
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
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'disabled') this.disabled = true;
    }
    removeAttribute(k) {
      delete this.attributes[k];
      if (k === 'disabled') this.disabled = false;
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
    insertAdjacentHTML() {}
    querySelectorAll(selector) {
      const cleaned = selector.replace(/\[.*?\]/g, '').trim();
      const tag = (cleaned || selector).toUpperCase();
      const out = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 1) {
            if (!cleaned || c.tagName === tag || selector.startsWith('[')) out.push(c);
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
    createElement: (tag) => {
      const el = new FakeElement(tag);
      el.sheet = { cssRules: [], insertRule: () => 0 };
      return el;
    },
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    createTextNode: (t) => new FakeText(t),
    createComment: () => new FakeNode(8, '#comment'),
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
  };
  doc.documentElement = new FakeElement('html');
  doc.head = new FakeElement('head');
  doc.body = new FakeElement('body');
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
    location: { pathname: '/' },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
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
const { MemoryRouter, Routes, Route } = require('react-router-dom');
const { createServer } = await import(
  'file:///D:/React%20Projects/Scrap-Management-System-/apps/frontend/node_modules/vite/dist/node/index.js'
);

const vite = await createServer({
  root: 'D:/React Projects/Scrap-Management-System-/apps/frontend',
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
  ssr: {
    external: [
      'react',
      'react-dom',
      'react-router-dom',
      'zustand',
      'lucide-react',
      'axios',
      '@mui/material',
      '@mui/icons-material',
      'material-react-table',
    ],
  },
});

function getReactProps(el) {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  return key ? el[key] : {};
}

const validTokenFor = (role) => {
  const payload = Buffer.from(
    JSON.stringify({ id: `u-${role}`, role, exp: 4102444800 })
  ).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.sig`;
};

const SAMPLE_LIVE_AUCTION = {
  id: 'auc-111111-uuid',
  listingId: 'lst-111',
  startsAt: new Date(Date.now() - 600_000).toISOString(),
  endsAt: new Date(Date.now() + 3_600_000).toISOString(),
  startingPricePerKg: 50,
  minIncrement: 2,
  bidCount: 2,
  bidderCount: 2,
  status: 'LIVE',
  currentHighestBid: { id: 'bid-2', pricePerKg: 58, isOwnBid: false },
  listing: {
    id: 'lst-111',
    quantityKg: 1000,
    scrapRecord: {
      description: 'Copper Cable Strippings',
      category: { name: 'Copper' },
      owner: { companyName: 'Apex Industries Pvt Ltd' },
    },
  },
  bids: [
    {
      id: 'bid-2',
      pricePerKg: 58,
      totalValue: 58000,
      sequence: 2,
      status: 'WINNING',
      isOwnBid: false,
      bidderLabel: 'Bidder #2',
    },
  ],
};

test.after(async () => {
  await vite.close();
});

test('ISS-007 Super Admin Auctions: maps real backend auction structure cleanly and displays error without mock fallback', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const AdminAuctions = (await vite.ssrLoadModule('/src/pages/superAdmin/Auctions.jsx')).default;

  const origGetAuctions = ApiService.getAuctions;
  let shouldFail = false;

  ApiService.getAuctions = async () => {
    if (shouldFail) throw { response: { data: { message: 'Auctions fetch error' } } };
    return { data: { success: true, data: [SAMPLE_LIVE_AUCTION] } };
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(React.createElement(AdminAuctions));
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(container.textContent.includes('Copper Cable Strippings'));
    assert.ok(container.textContent.includes('Apex Industries Pvt Ltd'));
    assert.ok(container.textContent.includes('2 Bidders'));
    assert.ok(!container.textContent.includes('Bharat Steel Works')); // No mock fallback

    // Error state shows alert and does NOT render fallback mock data
    shouldFail = true;
    const refreshBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Refresh'));
    await act(async () => {
      getReactProps(refreshBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(container.textContent.includes('Auctions fetch error'));
    assert.ok(!container.textContent.includes('Bharat Steel Works'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    ApiService.getAuctions = origGetAuctions;
  }
});

test('ISS-007 Industry Auctions: renders API data, empty state, and error state without mock data', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const IndustryAuctions = (await vite.ssrLoadModule('/src/pages/industry/IndustryAuctions.jsx')).default;

  const origGetAuctions = ApiService.getAuctions;
  let mode = 'data';

  ApiService.getAuctions = async (params) => {
    assert.equal(params.mine, true);
    if (mode === 'error') throw { response: { data: { message: 'Backend industry error' } } };
    if (mode === 'empty') return { data: { success: true, data: [] } };
    return { data: { success: true, data: [SAMPLE_LIVE_AUCTION] } };
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(React.createElement(IndustryAuctions));
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(container.textContent.includes('Copper Cable Strippings'));
    assert.ok(container.textContent.includes('Close auction'));
    assert.ok(!container.textContent.includes('Steel Turnings')); // Old mock removed

    // Empty state
    mode = 'empty';
    const refreshBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Refresh'));
    await act(async () => {
      getReactProps(refreshBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('No active or scheduled auctions'));

    // Error state
    mode = 'error';
    const retryTarget = container.querySelectorAll('button').find((b) => b.textContent.includes('Refresh'));
    await act(async () => {
      getReactProps(retryTarget).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Backend industry error'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    ApiService.getAuctions = origGetAuctions;
  }
});

test('ISS-007 Dealer LiveAuction, MyBids & WonAuction: real API integration, bid submission, scoped privacy & RBAC route protection', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const LiveAuction = (await vite.ssrLoadModule('/src/pages/dealer/LiveAuction.jsx')).default;
  const MyBids = (await vite.ssrLoadModule('/src/pages/dealer/MyBids.jsx')).default;
  const WonAuction = (await vite.ssrLoadModule('/src/pages/dealer/WonAuction.jsx')).default;
  const ProtectedRoute = (await vite.ssrLoadModule('/src/routes/ProtectedRoute.jsx')).default;

  const origGetAuctions = ApiService.getAuctions;
  const origGetAuctionById = ApiService.getAuctionById;
  const origPlaceBid = ApiService.placeBid;
  const origGetMyBids = ApiService.getMyBids;
  const origGetWonAuctions = ApiService.getWonAuctions;

  const bidPayloads = [];
  let auctionData = structuredClone(SAMPLE_LIVE_AUCTION);

  ApiService.getAuctions = async () => ({ data: { success: true, data: [auctionData] } });
  ApiService.getAuctionById = async () => ({ data: { success: true, data: auctionData } });
  ApiService.placeBid = async (id, body) => {
    bidPayloads.push({ id, body });
    auctionData = {
      ...auctionData,
      bidCount: 3,
      currentHighestBid: { id: 'bid-3', pricePerKg: body.pricePerKg, isOwnBid: true },
    };
    return { data: { success: true, data: { id: 'bid-3', pricePerKg: body.pricePerKg } } };
  };
  ApiService.getMyBids = async () => ({
    data: {
      success: true,
      data: [
        {
          id: 'my-bid-1',
          pricePerKg: 62,
          totalValue: 62000,
          sequence: 3,
          status: 'WINNING',
          placedAt: new Date().toISOString(),
          auction: auctionData,
        },
      ],
    },
  });
  ApiService.getWonAuctions = async () => ({
    data: {
      success: true,
      data: [
        {
          ...auctionData,
          id: 'auc-won-99',
          status: 'CLOSED_WITH_WINNER',
          closedAt: new Date().toISOString(),
          winningBid: { pricePerKg: 62, totalValue: 62000 },
          sale: { id: 'sale-99', status: 'ACCEPTED', quantityKg: 1000, totalValue: 62000 },
        },
      ],
    },
  });

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 1. LiveAuction renders active auction & submits real bid
    await act(async () => {
      root.render(React.createElement(LiveAuction));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Copper Cable Strippings'));

    const placeBidBtn = container
      .querySelectorAll('button')
      .find((b) => b.textContent.trim() === 'Place Bid');
    await act(async () => {
      getReactProps(placeBidBtn).onClick();
      await new Promise((r) => setTimeout(r, 40));
    });

    const input = container.querySelectorAll('input').find((i) => i.getAttribute('id') === 'dealer-bid-price');
    await act(async () => {
      getReactProps(input).onChange({ target: { value: '62' } });
    });

    const form = container.querySelectorAll('form')[0];
    await act(async () => {
      await getReactProps(form).onSubmit({ preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.equal(bidPayloads.length, 1);
    assert.equal(bidPayloads[0].id, 'auc-111111-uuid');
    assert.equal(bidPayloads[0].body.pricePerKg, 62);
    assert.ok(container.textContent.includes('placed successfully'));

    // 2. MyBids renders dealer's own bids
    await act(async () => {
      root.render(React.createElement(MyBids));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Copper Cable Strippings'));
    assert.ok(container.textContent.includes('WINNING'));

    // 3. WonAuction renders backend-confirmed wins & sale status
    await act(async () => {
      root.render(React.createElement(WonAuction));
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.ok(container.textContent.includes('Sale: ACCEPTED'));
    assert.ok(container.textContent.includes('62/kg'));

    // 4. Unauthorized role blocked by ProtectedRoute from Dealer LiveAuction -> redirects to /buyer/dashboard
    const { useAuthStore } = await vite.ssrLoadModule('/src/store/authStore.js');
    await act(async () => {
      useAuthStore.getState().login({
        user: { id: 'u-buyer', role: 'BUYER', contactName: 'Buyer' },
        token: validTokenFor('BUYER'),
      });
    });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dealer/auctions'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: ['DEALER'] }) },
              React.createElement(Route, { path: '/dealer/auctions', element: React.createElement(LiveAuction) })
            ),
            React.createElement(Route, { path: '/buyer/dashboard', element: React.createElement('div', null, 'REDIRECTED_BUYER') })
          )
        )
      );
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.ok(container.textContent.includes('REDIRECTED_BUYER'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    ApiService.getAuctions = origGetAuctions;
    ApiService.getAuctionById = origGetAuctionById;
    ApiService.placeBid = origPlaceBid;
    ApiService.getMyBids = origGetMyBids;
    ApiService.getWonAuctions = origGetWonAuctions;
  }
});

test('ISS-009 IndustryAuctions: expired SCHEDULED disables Start, allows manual Cancel confirmation & inventory refresh, and preserves valid future Start', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const IndustryAuctions = (await vite.ssrLoadModule('/src/pages/industry/IndustryAuctions.jsx')).default;

  const origGetAuctions = ApiService.getAuctions;
  const origCancelAuction = ApiService.cancelAuction;
  const origGet = ApiService.get;
  const origConfirm = globalThis.window.confirm;

  const cancelCalls = [];
  let fetchCount = 0;

  const validScheduled = {
    ...SAMPLE_LIVE_AUCTION,
    id: 'auc-sched-valid',
    status: 'SCHEDULED',
    startsAt: new Date(Date.now() + 300_000).toISOString(),
    endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    bidCount: 0,
    bidderCount: 0,
    currentHighestBid: null,
    listing: {
      ...SAMPLE_LIVE_AUCTION.listing,
      id: 'lst-sched-valid',
      scrapRecord: { ...SAMPLE_LIVE_AUCTION.listing.scrapRecord, description: 'Valid Future Lot' },
    },
  };

  const expiredScheduled = {
    ...SAMPLE_LIVE_AUCTION,
    id: 'auc-sched-expired',
    status: 'SCHEDULED',
    startsAt: new Date(Date.now() - 7_200_000).toISOString(),
    endsAt: new Date(Date.now() - 60_000).toISOString(),
    bidCount: 0,
    bidderCount: 0,
    currentHighestBid: null,
    listing: {
      ...SAMPLE_LIVE_AUCTION.listing,
      id: 'lst-sched-expired',
      scrapRecord: { ...SAMPLE_LIVE_AUCTION.listing.scrapRecord, description: 'Expired Scheduled Lot' },
    },
  };

  let activeAuctionList = [validScheduled, expiredScheduled, SAMPLE_LIVE_AUCTION];

  ApiService.getAuctions = async () => {
    fetchCount += 1;
    return { data: { success: true, data: activeAuctionList } };
  };
  ApiService.cancelAuction = async (id) => {
    cancelCalls.push(id);
    activeAuctionList = activeAuctionList.map((a) =>
      a.id === id ? { ...a, status: 'CANCELLED', closedAt: new Date().toISOString() } : a
    );
    return { data: { success: true, data: { id, status: 'CANCELLED' } } };
  };
  ApiService.get = async () => ({ data: { success: true, data: [] } });
  globalThis.window.confirm = (msg) => {
    assert.ok(/release/i.test(msg));
    return true;
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => {
      root.render(React.createElement(IndustryAuctions));
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(
      container.textContent.includes(
        'Auction expired — cannot start. Cancel this auction to release reserved inventory.'
      )
    );

    const startButtons = container
      .querySelectorAll('button')
      .filter((b) => b.textContent.includes('Start auction'));
    const cancelButtons = container
      .querySelectorAll('button')
      .filter((b) => b.textContent.includes('Cancel auction'));

    // 2 SCHEDULED auctions -> 2 Start buttons (future enabled, expired disabled) and 2 Cancel buttons (none on LIVE auction)
    assert.equal(startButtons.length, 2);
    assert.equal(cancelButtons.length, 2);
    assert.equal(startButtons[0].disabled, false);
    assert.equal(startButtons[1].disabled, true);
    assert.equal(cancelButtons[1].disabled, false);

    const initialFetches = fetchCount;
    await act(async () => {
      getReactProps(cancelButtons[1]).onClick();
      await new Promise((r) => setTimeout(r, 50));
    });

    assert.deepEqual(cancelCalls, ['auc-sched-expired']);
    assert.ok(fetchCount > initialFetches);
    assert.ok(container.textContent.includes('Scheduled auction cancelled and reserved inventory released.'));
    assert.ok(!container.textContent.includes('Expired Scheduled Lot'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    ApiService.getAuctions = origGetAuctions;
    ApiService.cancelAuction = origCancelAuction;
    ApiService.get = origGet;
    globalThis.window.confirm = origConfirm;
  }
});
