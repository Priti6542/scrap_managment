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
      this.style = {};
      this.listeners = {};
      this.value = '';
      this.defaultValue = '';
      this.checked = false;
      this.defaultChecked = false;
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
    location: { pathname: '/industry/industry-marketplace' },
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
    id: 'lst-ind-101',
    sellingMode: 'QUOTATION',
    status: 'PUBLISHED',
    quantityKg: 500,
    expectedPricePerKg: 650,
    createdAt: '2026-12-01T10:00:00.000Z',
    scrapRecord: {
      description: 'Clean Copper Wire Lot',
      condition: 'Clean',
      locationLabel: 'Pune Plant, Maharashtra',
      category: { id: 'cat-1', name: 'Copper Wire' },
      owner: { companyName: 'Apex Cables Ltd' },
    },
  },
  {
    id: 'lst-ind-202',
    sellingMode: 'AUCTION',
    status: 'PUBLISHED',
    quantityKg: 1200,
    expectedPricePerKg: 45,
    createdAt: '2026-12-02T10:00:00.000Z',
    scrapRecord: {
      description: 'Heavy Steel Scrap Beams',
      condition: 'Used',
      locationLabel: 'Surat Zone, Gujarat',
      category: { id: 'cat-2', name: 'Heavy Steel' },
      owner: { companyName: 'West Steel Works' },
    },
  },
];

const SAMPLE_CATEGORIES = [
  { id: 'cat-1', name: 'Copper Wire' },
  { id: 'cat-2', name: 'Heavy Steel' },
];

const validTokenFor = (role) => {
  const payload = Buffer.from(JSON.stringify({ id: `u-${role}`, role, exp: 4102444800 })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.sig`;
};

test.after(async () => {
  await vite.close();
});

test('ISS-006: IndustryMarketplace renders loading, success listings, filters, CompareModal & SubmitQuotationModal without XIcon crashes', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const IndustryMarketplace = (await vite.ssrLoadModule('/src/pages/industry/IndustryMarketplace.jsx')).default;

  const origGetListings = ApiService.getListings;
  const origGetCategories = ApiService.getCategories;
  const origCreateQuotation = ApiService.createQuotation;

  let resolveListings;
  let quotationCalls = [];
  let quoteMode = '403';

  ApiService.getCategories = async () => ({ data: { success: true, data: SAMPLE_CATEGORIES } });
  ApiService.getListings = () => new Promise((res) => { resolveListings = res; });
  ApiService.createQuotation = async (payload) => {
    quotationCalls.push(payload);
    if (quoteMode === '403') {
      const err = new Error('Forbidden');
      err.response = { status: 403, data: { message: 'You do not have permission to access this resource' } };
      throw err;
    }
    return { data: { success: true, data: { id: 'q-created' } } };
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 1 & 3. Mount -> loading state renders cleanly
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null, React.createElement(IndustryMarketplace)));
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.ok(container.textContent.includes('Loading marketplace listings...'));

    // 4. Resolve API data -> renders listing cards + dynamic categories
    await act(async () => {
      resolveListings({ data: { success: true, data: SAMPLE_LISTINGS } });
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.ok(container.textContent.includes('Clean Copper Wire Lot'));
    assert.ok(container.textContent.includes('Apex Cables Ltd'));
    assert.ok(container.textContent.includes('Heavy Steel Scrap Beams'));
    assert.ok(container.textContent.includes('Copper Wire'));

    const isType = (el, t) => el.type === t || el.attributes.type === t;

    // 8. Search + Category + Reset filters work
    const searchInput = container.querySelectorAll('input').find((i) => isType(i, 'text'));
    await act(async () => {
      getReactProps(searchInput).onChange({ target: { value: 'Copper' } });
    });
    assert.ok(container.textContent.includes('Clean Copper Wire Lot'));
    assert.equal(container.textContent.includes('Heavy Steel Scrap Beams'), false);

    const resetBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Reset filters'));
    await act(async () => {
      getReactProps(resetBtn).onClick();
    });
    assert.ok(container.textContent.includes('Heavy Steel Scrap Beams'));

    // Category radio filter
    const steelRadio = container.querySelectorAll('input').filter((i) => isType(i, 'radio'))[2];
    await act(async () => {
      getReactProps(steelRadio).onChange();
    });
    assert.equal(container.textContent.includes('Clean Copper Wire Lot'), false);
    assert.ok(container.textContent.includes('Heavy Steel Scrap Beams'));

    await act(async () => {
      getReactProps(resetBtn).onClick();
    });

    // CompareModal opens and closes WITHOUT XIcon ReferenceError
    const compareCheckboxes = container.querySelectorAll('input').filter((i) => isType(i, 'checkbox'));
    await act(async () => {
      getReactProps(compareCheckboxes[0]).onChange();
    });
    const openCompareBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Compare (1)'));
    assert.ok(openCompareBtn);
    await act(async () => {
      getReactProps(openCompareBtn).onClick();
    });
    assert.ok(container.textContent.includes('Compare Listings (1)'));

    const closeCompareBtn = container.querySelectorAll('button').find((b) => b.attributes['aria-label'] === 'Close compare modal');
    assert.ok(closeCompareBtn);
    await act(async () => {
      getReactProps(closeCompareBtn).onClick();
    });
    assert.equal(container.textContent.includes('Compare Listings (1)'), false);

    // 9. SubmitQuotationModal opens WITHOUT XIcon ReferenceError, calls real API (403 surfaced cleanly & success works)
    const submitQuoteBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Submit quotation'));
    await act(async () => {
      getReactProps(submitQuoteBtn).onClick();
    });
    assert.ok(container.textContent.includes('Your offer per kg'));

    const form = container.querySelectorAll('form')[0];
    await act(async () => {
      getReactProps(form).onSubmit({ preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.equal(quotationCalls.length, 1);
    assert.ok(container.textContent.includes('You do not have permission to access this resource'));

    quoteMode = 'success';
    await act(async () => {
      getReactProps(form).onSubmit({ preventDefault: () => {} });
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.equal(quotationCalls.length, 2);
    assert.ok(container.textContent.includes('Quotation submitted for Clean Copper Wire Lot!'));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListings = origGetListings;
    ApiService.getCategories = origGetCategories;
    ApiService.createQuotation = origCreateQuotation;
  }
});

test('ISS-006: IndustryMarketplace renders empty state, API error state, and Retry recovery', async () => {
  const ApiService = (await vite.ssrLoadModule('/src/core/services/api.service.js')).default;
  const IndustryMarketplace = (await vite.ssrLoadModule('/src/pages/industry/IndustryMarketplace.jsx')).default;

  const origGetListings = ApiService.getListings;
  const origGetCategories = ApiService.getCategories;

  let mode = 'empty';
  ApiService.getCategories = async () => ({ data: { success: true, data: [] } });
  ApiService.getListings = async () => {
    if (mode === 'empty') return { data: { success: true, data: [] } };
    if (mode === 'error') throw new Error('Backend unavailable');
    return { data: { success: true, data: SAMPLE_LISTINGS } };
  };

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    // 5. Empty API state
    await act(async () => {
      root.render(React.createElement(MemoryRouter, null, React.createElement(IndustryMarketplace)));
      await new Promise((r) => setTimeout(r, 25));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    assert.ok(container.textContent.includes('No matching scrap listings found'));

    // 6 & 7. API failure renders error state & Retry recovers
    mode = 'error';
    await act(async () => {
      root.render(React.createElement(MemoryRouter, { key: 'err' }, React.createElement(IndustryMarketplace)));
      await new Promise((r) => setTimeout(r, 25));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    assert.ok(container.textContent.includes('Failed to load marketplace listings'));

    const retryBtn = container.querySelectorAll('button').find((b) => b.textContent.includes('Retry'));
    assert.ok(retryBtn);
    mode = 'success';
    await act(async () => {
      getReactProps(retryBtn).onClick();
      await new Promise((r) => setTimeout(r, 25));
    });
    assert.ok(container.textContent.includes('Clean Copper Wire Lot'));
  } finally {
    await act(async () => { root.unmount(); });
    ApiService.getListings = origGetListings;
    ApiService.getCategories = origGetCategories;
  }
});

test('ISS-006 RBAC check: Unauthorized roles cannot access /industry/industry-marketplace', async () => {
  const { useAuthStore } = await vite.ssrLoadModule('/src/store/authStore.js');
  const ProtectedRoute = (await vite.ssrLoadModule('/src/routes/ProtectedRoute.jsx')).default;
  const { USER_ROLES } = await vite.ssrLoadModule('/src/core/constants/app.constant.js');

  function Marker({ label }) {
    return React.createElement('div', null, label);
  }

  const container = doc.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => { useAuthStore.getState().logout(); });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/industry/industry-marketplace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/login', element: React.createElement(Marker, { label: 'REDIRECTED_LOGIN' }) }),
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: [USER_ROLES.INDUSTRY] }) },
              React.createElement(Route, { path: '/industry/industry-marketplace', element: React.createElement(Marker, { label: 'IND_OK' }) })
            )
          )
        )
      );
    });
    assert.equal(container.textContent, 'REDIRECTED_LOGIN');

    await act(async () => {
      useAuthStore.getState().login({
        user: { id: 'u-dlr', role: 'DEALER', contactName: 'Dealer' },
        token: validTokenFor('DEALER'),
      });
    });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { key: 'dlr', initialEntries: ['/industry/industry-marketplace'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, { path: '/login', element: React.createElement(Marker, { label: 'REDIRECTED_LOGIN' }) }),
            React.createElement(Route, { path: '/dealer/dashboard', element: React.createElement(Marker, { label: 'REDIRECTED_DEALER' }) }),
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { allowedRoles: [USER_ROLES.INDUSTRY] }) },
              React.createElement(Route, { path: '/industry/industry-marketplace', element: React.createElement(Marker, { label: 'IND_OK' }) })
            )
          )
        )
      );
    });
    assert.equal(container.textContent, 'REDIRECTED_DEALER');
  } finally {
    await act(async () => { root.unmount(); });
  }
});
