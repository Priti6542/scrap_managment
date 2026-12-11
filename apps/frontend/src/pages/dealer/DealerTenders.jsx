import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Award,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Lock,
  MapPin,
  Package,
  RefreshCw,
  Search,
  X,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const inr = new Intl.NumberFormat("en-IN");
const money = (value) =>
  value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—";

const formatDateTime = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const TENDER_STATUS_VARIANTS = {
  SCHEDULED: "info",
  OPEN: "success",
  CLOSED: "warning",
  UNDER_EVALUATION: "purple",
  AWARDED: "success",
  UNSUCCESSFUL: "neutral",
};

const PAYMENT_TERMS = ["ADVANCE", "ON_PICKUP", "DAYS_15", "DAYS_30", "DAYS_45"];

const DealerTenders = () => {
  const [tenders, setTenders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Detail & Offer Drawer
  const [activeTender, setActiveTender] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pricePerKg, setPricePerKg] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("ADVANCE");
  const [note, setNote] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");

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
        return ApiService.getTenders({ limit: 50 });
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setTenders(res.data.data);
        } else {
          setTenders([]);
          setError("Unexpected response from tenders API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setTenders([]);
        setError(err.response?.data?.message || "Failed to load tenders.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const openTenderDrawer = async (tender) => {
    setActiveTender(tender);
    setPricePerKg("");
    setPaymentTerms("ADVANCE");
    setNote("");
    setConfirmStep(false);
    setSubmitError("");
    setSubmitSuccess("");
    setDetailLoading(true);
    try {
      const res = await ApiService.getTenderById(tender.id);
      if (res?.data?.success && res.data.data) {
        setActiveTender(res.data.data);
      }
    } catch (err) {
      setSubmitError(err.response?.data?.message || "Failed to load tender details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const filteredTenders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenders.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (t.title || "").toLowerCase().includes(q) ||
        (t.ref || "").toLowerCase().includes(q) ||
        (t.owner?.companyName || "").toLowerCase().includes(q) ||
        (t.scrapRecord?.category?.name || "").toLowerCase().includes(q)
      );
    });
  }, [tenders, searchQuery, statusFilter]);

  const handleSubmitOffer = async (e) => {
    e.preventDefault();
    if (!activeTender) return;
    setSubmitError("");
    setSubmitSuccess("");

    const parsedPrice = Number(pricePerKg);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setSubmitError("Offer price per kg must be greater than 0.");
      return;
    }

    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await ApiService.submitTenderOffer(activeTender.id, {
        pricePerKg: parsedPrice,
        paymentTerms,
        note: note.trim() || null,
      });
      if (res?.data?.success) {
        setSubmitSuccess("Sealed offer submitted successfully.");
        setConfirmStep(false);
        refresh();
        const detail = await ApiService.getTenderById(activeTender.id);
        if (detail?.data?.success && detail.data.data) {
          setActiveTender(detail.data.data);
        }
      }
    } catch (err) {
      setSubmitError(err.response?.data?.message || "Failed to submit tender offer.");
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Sealed Tenders</h1>
          <p className="text-sm text-slate-500 mt-1">
            Browse published industry tenders and submit one confidential offer per tender.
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

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by ref, title, category, or seller..."
            className="w-full pl-9 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 bg-white"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="SCHEDULED">SCHEDULED</option>
          <option value="UNDER_EVALUATION">UNDER EVALUATION</option>
          <option value="AWARDED">AWARDED</option>
        </select>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading tenders...</p>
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
      ) : filteredTenders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <FileText className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No tenders available</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            {searchQuery || statusFilter !== "ALL"
              ? "No tenders match your current search or filter."
              : "There are no published industry tenders right now."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredTenders.map((t) => {
            const alreadySubmitted = Boolean(t.mySubmission);
            return (
              <div
                key={t.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[11px] font-mono font-bold text-slate-400">{t.ref}</span>
                    <h3 className="text-base font-bold text-slate-900 truncate">{t.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.scrapRecord?.description || t.scrapRecord?.category?.name || "Scrap Lot"}
                    </p>
                  </div>
                  <StatusBadge
                    label={String(t.status || "").replaceAll("_", " ")}
                    variant={TENDER_STATUS_VARIANTS[t.status] || "neutral"}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-slate-400 block">Quantity</span>
                    <span className="font-bold text-slate-900 flex items-center gap-1 mt-0.5">
                      <Package className="w-3.5 h-3.5 text-slate-400" />
                      {Number(t.quantityKg || 0).toLocaleString("en-IN")} kg
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Industry</span>
                    <span className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5 truncate">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {t.owner?.companyName || "Verified Seller"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Location</span>
                    <span className="font-semibold text-slate-700 flex items-center gap-1 mt-0.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {t.locationLabel || "Not specified"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Closes</span>
                    <span className="font-semibold text-slate-700 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {new Date(t.closesAt).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                </div>

                {alreadySubmitted && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Offer submitted ({money(t.mySubmission.pricePerKg)}/kg · {t.mySubmission.status})
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => openTenderDrawer(t)}
                  className="mt-auto w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-blue-600 text-white hover:bg-blue-700 cursor-pointer transition-colors"
                >
                  {alreadySubmitted ? "View Details & Offer" : t.status === "OPEN" ? "View & Submit Offer" : "View Details"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail & Sealed Offer Submission Drawer */}
      {activeTender && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setActiveTender(null)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Tender detail drawer"
            className="relative w-full sm:max-w-md h-full bg-white shadow-2xl flex flex-col overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
              <div className="min-w-0">
                <span className="text-[11px] font-mono font-bold text-slate-400">
                  {activeTender.ref}
                </span>
                <h2 className="text-lg font-bold text-slate-900 truncate">{activeTender.title}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {Number(activeTender.quantityKg || 0).toLocaleString("en-IN")} kg ·{" "}
                  {activeTender.owner?.companyName || "Verified Industry"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTender(null)}
                aria-label="Close tender drawer"
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-5">
              {detailLoading ? (
                <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading tender details...
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col gap-2">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Quantity:</span>
                      <span className="font-bold text-slate-900">
                        {Number(activeTender.quantityKg || 0).toLocaleString("en-IN")} kg
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Closing Deadline:</span>
                      <span className="font-semibold text-slate-800">
                        {formatDateTime(activeTender.closesAt)}
                      </span>
                    </div>
                    {activeTender.description && (
                      <p className="text-slate-700 pt-1 border-t border-slate-200">
                        {activeTender.description}
                      </p>
                    )}
                    {activeTender.terms && (
                      <p className="text-slate-600 pt-1 border-t border-slate-200">
                        <strong>Terms:</strong> {activeTender.terms}
                      </p>
                    )}
                  </div>

                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-100 text-xs text-blue-800">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Sealed tender: competitor offers and reserve thresholds are strictly confidential. You may submit at most one final offer per tender.
                    </span>
                  </div>

                  {activeTender.award && (
                    <div
                      className={`p-4 rounded-xl border text-xs ${
                        activeTender.award.isWinner
                          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                          : "bg-slate-50 border-slate-200 text-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold mb-1">
                        <Award className="w-4 h-4" />
                        {activeTender.award.isWinner
                          ? "Congratulations — Tender Awarded to Your Organisation"
                          : "Tender Awarded"}
                      </div>
                      {activeTender.award.isWinner && (
                        <p>
                          Final Offer: {money(activeTender.award.finalPricePerKg)}/kg · Total{" "}
                          {money(activeTender.award.finalTotalValue)}
                        </p>
                      )}
                    </div>
                  )}

                  {activeTender.mySubmission ? (
                    <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs flex flex-col gap-1.5">
                      <p className="font-bold text-emerald-900">Your Submitted Offer</p>
                      <p>
                        Price: <strong>{money(activeTender.mySubmission.pricePerKg)}/kg</strong> (Total{" "}
                        {money(activeTender.mySubmission.totalValue)})
                      </p>
                      <p>Status: <strong>{activeTender.mySubmission.status}</strong></p>
                      <p>Payment Terms: {activeTender.mySubmission.paymentTerms || "Not specified"}</p>
                      {activeTender.mySubmission.note && <p>Note: {activeTender.mySubmission.note}</p>}
                      {activeTender.mySubmission.disqualificationReason && (
                        <p className="text-rose-700 font-semibold">
                          Disqualification Reason: {activeTender.mySubmission.disqualificationReason}
                        </p>
                      )}
                    </div>
                  ) : activeTender.status !== "OPEN" ? (
                    <p className="text-xs text-slate-500 p-3 rounded-lg bg-slate-50 border border-slate-200">
                      This tender is currently {activeTender.status} and is not accepting submissions.
                    </p>
                  ) : new Date() > new Date(activeTender.closesAt) ? (
                    <p className="text-xs text-rose-700 p-3 rounded-lg bg-rose-50 border border-rose-200">
                      The submission deadline for this tender has passed.
                    </p>
                  ) : (
                    <form onSubmit={handleSubmitOffer} className="flex flex-col gap-3">
                      <div>
                        <label htmlFor="tender-offer-price" className="block text-xs font-bold text-slate-700 mb-1">
                          Your Sealed Price (₹/kg) *
                        </label>
                        <input
                          id="tender-offer-price"
                          type="number"
                          min="1"
                          step="any"
                          required
                          value={pricePerKg}
                          onChange={(e) => {
                            setPricePerKg(e.target.value);
                            setConfirmStep(false);
                          }}
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300"
                          placeholder="Enter ₹/kg"
                        />
                      </div>

                      {Number.isFinite(Number(pricePerKg)) && Number(pricePerKg) > 0 && (
                        <p className="text-xs text-slate-600">
                          Calculated total value:{" "}
                          <strong>
                            {money(Number(pricePerKg) * Number(activeTender.quantityKg || 0))}
                          </strong>
                        </p>
                      )}

                      <div>
                        <label htmlFor="tender-payment-terms" className="block text-xs font-bold text-slate-700 mb-1">
                          Payment Terms
                        </label>
                        <select
                          id="tender-payment-terms"
                          value={paymentTerms}
                          onChange={(e) => setPaymentTerms(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white"
                        >
                          {PAYMENT_TERMS.map((term) => (
                            <option key={term} value={term}>
                              {term.replaceAll("_", " ")}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="tender-offer-note" className="block text-xs font-bold text-slate-700 mb-1">
                          Offer Note (optional)
                        </label>
                        <textarea
                          id="tender-offer-note"
                          rows="2"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300"
                          placeholder="Pickup readiness, terms, or remarks..."
                        />
                      </div>

                      {submitError && (
                        <p role="alert" className="p-2.5 text-xs rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                          {submitError}
                        </p>
                      )}
                      {submitSuccess && (
                        <p role="status" className="p-2.5 text-xs rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {submitSuccess}
                        </p>
                      )}

                      {confirmStep && (
                        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          Confirm final submission of {money(pricePerKg)}/kg? Only one submission is allowed per tender and cannot be edited later.
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                      >
                        {submitting
                          ? "Submitting offer..."
                          : confirmStep
                          ? "Confirm & Submit Final Offer"
                          : "Submit Sealed Offer"}
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

export default DealerTenders;
