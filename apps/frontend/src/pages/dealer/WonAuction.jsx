import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  Calendar,
  Loader2,
  Package,
  RefreshCw,
  Trophy,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const inr = new Intl.NumberFormat("en-IN");
const money = (value) =>
  value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—";

const WonAuction = () => {
  const [wonAuctions, setWonAuctions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const [refreshTick, setRefreshTick] = useState(0);

  const fetchWonAuctions = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setIsLoading(true);
        setError(null);
        return ApiService.getWonAuctions();
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setWonAuctions(res.data.data);
        } else {
          setWonAuctions([]);
          setError("Unexpected response from won auctions API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to fetch won auctions:", err);
        setWonAuctions([]);
        setError(err.response?.data?.message || "Failed to load won auctions.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Won Auctions</h1>
          <p className="text-sm text-slate-500 mt-1">
            Auctions officially awarded to your organisation with confirmed sale records.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchWonAuctions}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading won auctions...</p>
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
            onClick={fetchWonAuctions}
            className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : wonAuctions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <Trophy className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No won auctions yet</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Once an auction closes with your organisation as the confirmed winner, it will appear here along with its sale details.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {wonAuctions.map((auc) => {
            const listing = auc.listing || {};
            const scrap = listing.scrapRecord || {};
            const qtyKg = Number(auc.sale?.quantityKg ?? listing.quantityKg ?? 0);
            const winningPerKg = auc.winningBid?.pricePerKg ?? auc.sale?.pricePerKg;
            const totalValue = auc.sale?.totalValue ?? auc.winningBid?.totalValue;

            return (
              <div
                key={auc.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {scrap.description || scrap.category?.name || "Won Scrap Lot"}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5" />
                      {scrap.owner?.companyName || "Verified Seller"}
                    </p>
                  </div>

                  <StatusBadge label="WON" variant="success" />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
                  <div>
                    <span className="text-[11px] text-emerald-700 block">Winning Bid</span>
                    <span className="text-base font-extrabold text-emerald-900">
                      {money(winningPerKg)}/kg
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-emerald-700 block">Quantity</span>
                    <span className="text-sm font-bold text-emerald-900 flex items-center gap-1 mt-0.5">
                      <Package className="w-3.5 h-3.5" />
                      {qtyKg.toLocaleString("en-IN")} kg
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-emerald-700 block">Sale Total</span>
                    <span className="text-base font-extrabold text-emerald-900">
                      {money(totalValue)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Closed {auc.closedAt ? new Date(auc.closedAt).toLocaleString("en-IN") : "—"}
                  </span>
                  {auc.sale ? (
                    <StatusBadge
                      label={`Sale: ${auc.sale.status}`}
                      variant="info"
                    />
                  ) : (
                    <span className="text-amber-600 font-medium">Awaiting sale record</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default WonAuction;
