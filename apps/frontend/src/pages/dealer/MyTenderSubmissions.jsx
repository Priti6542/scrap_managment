import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Award,
  Building2,
  Clock,
  FileText,
  Loader2,
  Package,
  RefreshCw,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const inr = new Intl.NumberFormat("en-IN");
const money = (value) =>
  value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—";

const SUBMISSION_STATUS_VARIANT = {
  SUBMITTED: "info",
  UNDER_REVIEW: "warning",
  ELIGIBLE: "success",
  DISQUALIFIED: "danger",
  SELECTED: "success",
  NOT_SELECTED: "neutral",
};

const FILTERS = ["ALL", "SUBMITTED", "ELIGIBLE", "DISQUALIFIED", "SELECTED", "NOT_SELECTED"];

const MyTenderSubmissions = () => {
  const [submissions, setSubmissions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setIsLoading(true);
        setError(null);
        return ApiService.getMyTenderSubmissions();
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setSubmissions(res.data.data);
        } else {
          setSubmissions([]);
          setError("Unexpected response from my tender submissions API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setSubmissions([]);
        setError(err.response?.data?.message || "Failed to load your tender submissions.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const filteredSubmissions = useMemo(() => {
    if (statusFilter === "ALL") return submissions;
    return submissions.filter((s) => s.status === statusFilter);
  }, [submissions, statusFilter]);

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">My Tender Offers</h1>
          <p className="text-sm text-slate-500 mt-1">
            Track sealed tender submissions placed by your dealer organisation.
          </p>
        </div>

        <button
          type="button"
          onClick={refresh}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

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
            {f === "ALL" ? `All (${submissions.length})` : f.replaceAll("_", " ")}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading your tender submissions...</p>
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
            onClick={refresh}
            className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <FileText className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No tender submissions found</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {statusFilter === "ALL"
              ? "Your organisation has not submitted any sealed tender offers yet."
              : `No submissions with status ${statusFilter}.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredSubmissions.map((sub) => {
            const tender = sub.tender || {};
            const isWinner = tender.award?.isWinner;
            return (
              <div
                key={sub.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
                    <span className="text-xs font-mono font-bold text-slate-400">{tender.ref}</span>
                    <h3 className="text-base font-bold text-slate-900">
                      {tender.title || "Tender"}
                    </h3>
                    <StatusBadge
                      label={String(sub.status || "").replaceAll("_", " ")}
                      variant={SUBMISSION_STATUS_VARIANT[sub.status] || "neutral"}
                    />
                    <StatusBadge
                      label={`Tender: ${String(tender.status || "").replaceAll("_", " ")}`}
                      variant="neutral"
                    />
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5" />
                      {tender.owner?.companyName || "Verified Industry"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" />
                      {Number(tender.quantityKg || 0).toLocaleString("en-IN")} kg
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      Submitted {new Date(sub.createdAt).toLocaleString("en-IN")}
                    </span>
                  </div>

                  {sub.disqualificationReason && (
                    <p className="mt-2 text-xs text-rose-700 font-medium">
                      Disqualification reason: {sub.disqualificationReason}
                    </p>
                  )}

                  {isWinner && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                      <Award className="w-3.5 h-3.5" />
                      Awarded to your organisation ({money(tender.award.finalTotalValue)})
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-left md:text-right">
                  <span className="text-[11px] text-slate-400 block">Your Offer</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {money(sub.pricePerKg)}/kg
                  </span>
                  <span className="text-xs text-slate-500 block">
                    Total {money(sub.totalValue)} · {sub.paymentTerms || "No terms"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyTenderSubmissions;
