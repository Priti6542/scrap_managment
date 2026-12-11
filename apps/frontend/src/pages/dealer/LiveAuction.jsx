import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  Clock,
  Gavel,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const inr = new Intl.NumberFormat("en-IN");
const money = (value) =>
  value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—";

const formatRemaining = (endsAt, nowMs) => {
  if (!endsAt) return "—";
  const diffSec = Math.max(0, Math.floor((new Date(endsAt).getTime() - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return [hrs, mins, secs].map((p) => String(p).padStart(2, "0")).join(":");
};

const getMinNextBid = (auction) => {
  if (!auction) return 0;
  if (auction.currentHighestBid?.pricePerKg !== undefined && auction.currentHighestBid?.pricePerKg !== null) {
    return Number(auction.currentHighestBid.pricePerKg) + Number(auction.minIncrement || 0);
  }
  return Number(auction.startingPricePerKg || 0);
};

const LiveAuction = () => {
  const [auctions, setAuctions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Drawer + bidding state
  const [activeAuction, setActiveAuction] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [bidPriceInput, setBidPriceInput] = useState("");
  const [bidError, setBidError] = useState("");
  const [bidSuccess, setBidSuccess] = useState("");
  const [submittingBid, setSubmittingBid] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [refreshTick, setRefreshTick] = useState(0);

  const fetchLiveAuctions = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setIsLoading(true);
        setError(null);
        return ApiService.getAuctions({ status: "LIVE,EXTENDED" });
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setAuctions(res.data.data);
        } else {
          setAuctions([]);
          setError("Unexpected response from live auctions API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to fetch live auctions:", err);
        setAuctions([]);
        setError(err.response?.data?.message || "Failed to load live auctions.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const openBidDrawer = async (auction) => {
    setActiveAuction(auction);
    setBidPriceInput(String(getMinNextBid(auction)));
    setBidError("");
    setBidSuccess("");
    setDetailLoading(true);
    try {
      const res = await ApiService.getAuctionById(auction.id);
      if (res?.data?.success && res.data.data) {
        setActiveAuction(res.data.data);
        setBidPriceInput(String(getMinNextBid(res.data.data)));
      }
    } catch (err) {
      setBidError(err.response?.data?.message || "Failed to load latest auction details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const closeBidDrawer = () => {
    setActiveAuction(null);
    setBidError("");
    setBidSuccess("");
  };

  const filteredAuctions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return auctions;
    return auctions.filter((auc) => {
      const scrap = auc.listing?.scrapRecord || {};
      const title = (scrap.description || "").toLowerCase();
      const cat = (scrap.category?.name || "").toLowerCase();
      const seller = (scrap.owner?.companyName || "").toLowerCase();
      return title.includes(q) || cat.includes(q) || seller.includes(q);
    });
  }, [auctions, searchQuery]);

  const handleSubmitBid = async (e) => {
    e.preventDefault();
    if (!activeAuction) return;
    setBidError("");
    setBidSuccess("");

    const isExpired = new Date(activeAuction.endsAt).getTime() <= nowMs;
    if (isExpired || !["LIVE", "EXTENDED"].includes(activeAuction.status)) {
      setBidError("This auction is no longer accepting bids.");
      return;
    }

    const parsed = Number(bidPriceInput);
    const minRequired = getMinNextBid(activeAuction);
    if (!Number.isFinite(parsed) || parsed < minRequired) {
      setBidError(`Bid must be at least ${money(minRequired)}/kg.`);
      return;
    }

    setSubmittingBid(true);
    try {
      const res = await ApiService.placeBid(activeAuction.id, { pricePerKg: parsed });
      if (res?.data?.success) {
        setBidSuccess(`Bid of ${money(parsed)}/kg placed successfully.`);
        await fetchLiveAuctions();
        const detailRes = await ApiService.getAuctionById(activeAuction.id);
        if (detailRes?.data?.success && detailRes.data.data) {
          setActiveAuction(detailRes.data.data);
          setBidPriceInput(String(getMinNextBid(detailRes.data.data)));
        }
      }
    } catch (err) {
      setBidError(err.response?.data?.message || "Failed to submit bid.");
    } finally {
      setSubmittingBid(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Live Auctions</h1>
          <p className="text-sm text-slate-500 mt-1">
            Browse verified active scrap auctions and place competitive bids in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchLiveAuctions}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Search bar */}
      <div className="mb-6 relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search material, category, or seller..."
          className="w-full pl-9 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading live auctions...</p>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center py-16 px-6 bg-white rounded-2xl border border-rose-200 text-center"
        >
          <AlertCircle className="w-9 h-9 text-rose-500 mb-3" />
          <p className="text-sm font-semibold text-slate-900">{error}</p>
          <button
            type="button"
            onClick={fetchLiveAuctions}
            className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredAuctions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <Gavel className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No live auctions available</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {searchQuery
              ? "No active auctions match your current search filter."
              : "There are no live scrap auctions running right now. Check back shortly."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredAuctions.map((auc) => {
            const listing = auc.listing || {};
            const scrap = listing.scrapRecord || {};
            const qtyKg = Number(listing.quantityKg || 0);
            const currentPerKg =
              auc.currentHighestBid?.pricePerKg ?? auc.startingPricePerKg;
            const minNext = getMinNextBid(auc);
            const endsMs = new Date(auc.endsAt).getTime();
            const isExpired = endsMs <= nowMs;

            return (
              <div
                key={auc.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {scrap.description || scrap.category?.name || "Scrap Lot"}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5" />
                      {qtyKg.toLocaleString("en-IN")} kg
                    </p>
                  </div>
                  <StatusBadge
                    label={isExpired ? "Expired" : auc.status}
                    variant={isExpired ? "neutral" : auc.status === "EXTENDED" ? "warning" : "danger"}
                    pulse={!isExpired}
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-100">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-blue-700">
                      {auc.currentHighestBid ? "Current Highest Bid" : "Starting Price"}
                    </span>
                    {auc.currentHighestBid?.isOwnBid && (
                      <StatusBadge label="Leading" variant="success" />
                    )}
                  </div>
                  <p className="text-xl font-extrabold text-blue-900 mt-1">
                    {money(currentPerKg)}/kg
                  </p>
                  <p className="text-xs text-blue-700 mt-0.5">
                    Lot value {money(Number(currentPerKg) * qtyKg)} · Next min {money(minNext)}/kg
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block">Seller</span>
                    <span className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5 truncate">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {scrap.owner?.companyName || "Verified Seller"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Participation</span>
                    <span className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5">
                      <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {auc.bidderCount ?? 0} bidders · {auc.bidCount ?? 0} bids
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                  <span
                    className={`flex items-center gap-1.5 font-semibold ${
                      isExpired ? "text-slate-400" : "text-rose-600"
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {isExpired ? "Bidding ended" : `Ends in ${formatRemaining(auc.endsAt, nowMs)}`}
                  </span>
                  <span className="text-slate-500">Inc +{money(auc.minIncrement)}/kg</span>
                </div>

                <button
                  type="button"
                  disabled={isExpired}
                  onClick={() => openBidDrawer(auc)}
                  className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  {isExpired ? "Bidding Ended" : "Place Bid"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Bid Drawer */}
      {activeAuction && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={closeBidDrawer}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Place bid drawer"
            className="relative w-full sm:max-w-md h-full bg-white shadow-2xl flex flex-col overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {activeAuction.listing?.scrapRecord?.description || "Scrap Auction"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {Number(activeAuction.listing?.quantityKg || 0).toLocaleString("en-IN")} kg ·{" "}
                  {activeAuction.listing?.scrapRecord?.owner?.companyName || "Verified Seller"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeBidDrawer}
                aria-label="Close bid panel"
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-5">
              <div className="p-4 rounded-xl bg-blue-50 border border-blue-100">
                <p className="text-xs font-semibold text-blue-700">
                  {activeAuction.currentHighestBid ? "Current Highest Bid" : "Starting Price"}
                </p>
                <p className="text-2xl font-extrabold text-blue-900 mt-1">
                  {money(
                    activeAuction.currentHighestBid?.pricePerKg ??
                      activeAuction.startingPricePerKg
                  )}
                  /kg
                </p>
                <p className="text-xs text-blue-700 mt-1">
                  Min next valid bid: {money(getMinNextBid(activeAuction))}/kg · Ends in{" "}
                  {formatRemaining(activeAuction.endsAt, nowMs)}
                </p>
              </div>

              <form onSubmit={handleSubmitBid} className="flex flex-col gap-3">
                <label htmlFor="dealer-bid-price" className="text-xs font-bold text-slate-700">
                  Your Bid Price (₹/kg)
                </label>
                <input
                  id="dealer-bid-price"
                  type="number"
                  min={getMinNextBid(activeAuction)}
                  step="any"
                  value={bidPriceInput}
                  onChange={(e) => setBidPriceInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />

                {Number.isFinite(Number(bidPriceInput)) && Number(bidPriceInput) > 0 && (
                  <p className="text-xs text-slate-500">
                    Estimated total lot value:{" "}
                    <span className="font-semibold text-slate-800">
                      {money(
                        Number(bidPriceInput) * Number(activeAuction.listing?.quantityKg || 0)
                      )}
                    </span>
                  </p>
                )}

                {bidError && (
                  <p role="alert" className="p-2.5 text-xs rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                    {bidError}
                  </p>
                )}
                {bidSuccess && (
                  <p role="status" className="p-2.5 text-xs rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {bidSuccess}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={
                    submittingBid ||
                    new Date(activeAuction.endsAt).getTime() <= nowMs ||
                    !["LIVE", "EXTENDED"].includes(activeAuction.status)
                  }
                  className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submittingBid ? "Submitting bid..." : "Submit Bid"}
                </button>
              </form>

              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2">Recent Bids</h3>
                {detailLoading ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading bids...
                  </div>
                ) : !activeAuction.bids || activeAuction.bids.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">
                    No bids yet. Be the first to bid!
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {activeAuction.bids.map((b) => (
                      <div key={b.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <div>
                          <p className="font-semibold text-slate-800">
                            {b.bidderLabel || (b.isOwnBid ? "Your organisation" : `Bidder #${b.sequence}`)}
                          </p>
                          <p className="text-slate-400">Seq #{b.sequence}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-slate-900">{money(b.pricePerKg)}/kg</p>
                          <p className="text-slate-400">{b.status}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

export default LiveAuction;
