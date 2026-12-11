import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  Clock,
  Gavel,
  Loader2,
  Package,
  RefreshCw,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const inr = new Intl.NumberFormat("en-IN");
const money = (value) =>
  value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—";

const BID_STATUS_VARIANT = {
  WINNING: "success",
  WON: "success",
  PLACED: "info",
  OUTBID: "warning",
  LOST: "neutral",
  CANCELLED: "danger",
};

const FILTERS = ["ALL", "WINNING", "OUTBID", "WON", "LOST"];

const MyBids = () => {
  const [bids, setBids] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [refreshTick, setRefreshTick] = useState(0);

  const fetchMyBids = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setIsLoading(true);
        setError(null);
        return ApiService.getMyBids();
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setBids(res.data.data);
        } else {
          setBids([]);
          setError("Unexpected response from my bids API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to fetch dealer bids:", err);
        setBids([]);
        setError(err.response?.data?.message || "Failed to load your bids.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const filteredBids = useMemo(() => {
    if (statusFilter === "ALL") return bids;
    return bids.filter((b) => b.status === statusFilter);
  }, [bids, statusFilter]);

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">My Bids</h1>
          <p className="text-sm text-slate-500 mt-1">
            Track bids placed by your organisation across active and closed auctions.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchMyBids}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Status filter pills */}
      <div className="flex flex-wrap gap-2 mb-6">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setStatusFilter(f)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter === f
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {f === "ALL" ? `All (${bids.length})` : f}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading your bid history...</p>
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
            onClick={fetchMyBids}
            className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredBids.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <Gavel className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No bids found</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {statusFilter === "ALL"
              ? "Your organisation has not submitted any auction bids yet."
              : `No bids with status ${statusFilter}.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredBids.map((bid) => {
            const auction = bid.auction || {};
            const listing = auction.listing || {};
            const scrap = listing.scrapRecord || {};
            const qtyKg = Number(listing.quantityKg || 0);
            const highestPerKg = auction.currentHighestBid?.pricePerKg;

            return (
              <div
                key={bid.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
                    <h3 className="text-base font-bold text-slate-900">
                      {scrap.description || scrap.category?.name || "Auction Lot"}
                    </h3>
                    <StatusBadge
                      label={bid.status}
                      variant={BID_STATUS_VARIANT[bid.status] || "neutral"}
                    />
                    <StatusBadge
                      label={String(auction.status || "").replaceAll("_", " ")}
                      variant="neutral"
                    />
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5" />
                      {scrap.owner?.companyName || "Verified Seller"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" />
                      {qtyKg.toLocaleString("en-IN")} kg
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      Placed {new Date(bid.placedAt).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 shrink-0">
                  <div>
                    <span className="text-[11px] text-slate-400 block">Your Bid</span>
                    <span className="text-base font-extrabold text-slate-900">
                      {money(bid.pricePerKg)}/kg
                    </span>
                    <span className="text-xs text-slate-500 block">
                      Total {money(bid.totalValue)}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block">Current Highest</span>
                    <span className="text-sm font-bold text-blue-700">
                      {highestPerKg !== undefined && highestPerKg !== null
                        ? `${money(highestPerKg)}/kg`
                        : "—"}
                    </span>
                    <span className="text-xs text-slate-500 block">Seq #{bid.sequence}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyBids;
