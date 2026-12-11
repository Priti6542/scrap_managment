import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  X,
  Clock,
  Package,
  Building2,
  Loader2,
  AlertCircle,
  ArrowRight,
  Phone,
  User,
  RefreshCw,
} from "lucide-react";
import ApiService from "../../core/services/api.service";
import { useNavigate } from "react-router-dom";

const STATUS_FILTERS = [
  { value: "all", label: "All Quotations" },
  { value: "SUBMITTED", label: "Pending" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
];

const formatPrice = (price) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(price || 0));

const getStatusBadge = (status) => {
  const badges = {
    SUBMITTED: { bg: "bg-yellow-50", text: "text-yellow-700", label: "Pending", icon: Clock },
    ACCEPTED: { bg: "bg-green-50", text: "text-green-700", label: "Accepted", icon: Check },
    REJECTED: { bg: "bg-red-50", text: "text-red-700", label: "Rejected", icon: X },
    EXPIRED: { bg: "bg-gray-50", text: "text-gray-600", label: "Expired", icon: Clock },
    WITHDRAWN: { bg: "bg-gray-50", text: "text-gray-600", label: "Withdrawn", icon: X },
  };
  const badge = badges[status] || badges.SUBMITTED;
  const Icon = badge.icon;
  return (
    <span className={`${badge.bg} ${badge.text} px-2.5 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1`}>
      <Icon className="w-3 h-3" />
      {badge.label}
    </span>
  );
};

const DealerQuotation = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("sent"); // "sent" | "received"
  const [quotations, setQuotations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [busyId, setBusyId] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [actionError, setActionError] = useState(null);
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
        setLoadError(null);
        return ApiService.getQuotations({ scope: activeTab });
      })
      .then((response) => {
        if (cancelled || !response) return;
        if (response?.data?.success && Array.isArray(response.data.data)) {
          const rows =
            activeTab === "received"
              ? response.data.data.filter(
                  (quotation) => quotation.buyer?.businessType === "BUYER"
                )
              : response.data.data;
          setQuotations(rows);
        } else {
          setQuotations([]);
          setLoadError("Unexpected response from quotations API.");
        }
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to load quotations:", error);
        setQuotations([]);
        setLoadError(error.response?.data?.message || "Failed to load quotations.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, refreshTick]);

  const handleTabChange = (nextTab) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setFilter("all");
    setActionError(null);
    setActionSuccess(null);
  };

  const handleWithdraw = async (quotationId) => {
    if (!window.confirm("Withdraw this quotation? This action cannot be undone.")) {
      return;
    }

    setBusyId(quotationId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const response = await ApiService.withdrawQuotation(quotationId);
      if (response?.data?.success) {
        setActionSuccess("Quotation withdrawn successfully.");
        refresh();
      }
    } catch (error) {
      console.error("Failed to withdraw quotation:", error);
      setActionError(error.response?.data?.message || "Failed to withdraw quotation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptReceived = async (quotationId) => {
    if (
      !window.confirm(
        "Accept this buyer quotation? This will create a confirmed sale, update scrap inventory, and reject other pending offers on this listing."
      )
    ) {
      return;
    }

    setBusyId(quotationId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const response = await ApiService.acceptQuotation(quotationId);
      if (response?.data?.success) {
        setActionSuccess("Buyer quotation accepted and inventory updated.");
        refresh();
        if (typeof ApiService.getListings === "function") {
          ApiService.getListings({ mine: true }).catch(() => {});
        }
      }
    } catch (error) {
      console.error("Failed to accept quotation:", error);
      setActionError(error.response?.data?.message || "Failed to accept quotation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectReceived = async (quotationId) => {
    if (!window.confirm("Reject this buyer quotation?")) {
      return;
    }

    setBusyId(quotationId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const response = await ApiService.rejectQuotation(quotationId);
      if (response?.data?.success) {
        setActionSuccess("Buyer quotation rejected.");
        refresh();
      }
    } catch (error) {
      console.error("Failed to reject quotation:", error);
      setActionError(error.response?.data?.message || "Failed to reject quotation.");
    } finally {
      setBusyId(null);
    }
  };

  const filteredQuotations = useMemo(() => {
    if (filter === "all") return quotations;
    return quotations.filter((q) => q.status === filter);
  }, [quotations, filter]);

  const isReceivedTab = activeTab === "received";

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 mb-1">Quotations</h1>
          <p className="text-gray-600 text-sm">
            {isReceivedTab
              ? "Review, accept, or reject buyer quotations received on your resale listings"
              : "Track all quotations you've submitted to sellers"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-medium text-sm rounded-lg transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate("/dealer/marketplace")}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
          >
            Browse Marketplace
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scope Tabs */}
      <div className="flex flex-wrap gap-2 mb-5">
        <button
          type="button"
          onClick={() => handleTabChange("sent")}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === "sent"
              ? "bg-slate-900 text-white"
              : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-100"
          }`}
        >
          Submitted Offers
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("received")}
          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === "received"
              ? "bg-slate-900 text-white"
              : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-100"
          }`}
        >
          Received Buyer Offers
        </button>
      </div>

      {actionSuccess && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 p-3.5 rounded-lg bg-green-50 border border-green-200 text-green-800 text-sm"
        >
          <span>{actionSuccess}</span>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status Filters */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-6">
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                filter === f.value
                  ? "bg-blue-600 text-white"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {f.label}
              <span className="ml-2 text-xs opacity-75">
                ({quotations.filter((q) => f.value === "all" || q.status === f.value).length})
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-yellow-50 rounded-lg flex items-center justify-center">
              <Clock className="w-5 h-5 text-yellow-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {quotations.filter((q) => q.status === "SUBMITTED").length}
              </p>
              <p className="text-xs text-gray-600">Pending</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-green-50 rounded-lg flex items-center justify-center">
              <Check className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {quotations.filter((q) => q.status === "ACCEPTED").length}
              </p>
              <p className="text-xs text-gray-600">Accepted</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-red-50 rounded-lg flex items-center justify-center">
              <X className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {quotations.filter((q) => q.status === "REJECTED").length}
              </p>
              <p className="text-xs text-gray-600">Rejected</p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center">
              <Package className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{quotations.length}</p>
              <p className="text-xs text-gray-600">
                {isReceivedTab ? "Total Received" : "Total Submitted"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-lg border border-gray-200">
          <Loader2 className="w-10 h-10 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-gray-600">
            {isReceivedTab ? "Loading received buyer offers..." : "Loading your quotations..."}
          </p>
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="bg-white rounded-lg border border-red-200 p-10 text-center"
        >
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-gray-900 mb-3">{loadError}</p>
          <button
            type="button"
            onClick={refresh}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredQuotations.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-12 text-center">
          <AlertCircle className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">No quotations found</h3>
          <p className="text-gray-600 text-sm mb-4">
            {filter !== "all"
              ? `No ${filter.toLowerCase()} quotations`
              : isReceivedTab
              ? "You haven't received any buyer quotations on your resale listings yet"
              : "You haven't submitted any quotations yet"}
          </p>
          {!isReceivedTab && (
            <button
              type="button"
              onClick={() => navigate("/dealer/marketplace")}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium cursor-pointer"
            >
              Browse Marketplace
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredQuotations.map((quotation) => {
            const scrap = quotation.listing?.scrapRecord || {};
            const isBusy = busyId === quotation.id;
            const totalValue =
              quotation.totalValue !== undefined && quotation.totalValue !== null
                ? quotation.totalValue
                : Number(quotation.pricePerKg || 0) * Number(quotation.quantityKg || 0);

            return (
              <div
                key={quotation.id}
                className="bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="p-5">
                  <div className="flex items-start justify-between gap-4 mb-4">
                    {/* Left: Material Info */}
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-12 h-12 bg-gray-100 rounded-lg flex items-center justify-center">
                          <Package className="w-6 h-6 text-gray-600" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-gray-900 text-base">
                            {scrap.category?.name || "Scrap Material"}
                          </h3>
                          {scrap.description && (
                            <p className="text-xs text-gray-500">{scrap.description}</p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Status */}
                    <div className="flex flex-col items-end gap-2">
                      {getStatusBadge(quotation.status)}
                      <p className="text-xs text-gray-500">
                        {isReceivedTab ? "Received" : "Submitted"}{" "}
                        {new Date(quotation.createdAt).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                  </div>

                  {/* Buyer info for received buyer offers */}
                  {isReceivedTab && (
                    <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-4 text-xs text-slate-700">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                        <Building2 className="w-4 h-4 text-slate-500" />
                        Buyer: {quotation.buyer?.companyName || "Unknown Buyer"}
                      </span>
                      {quotation.buyer?.contactName && (
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          {quotation.buyer.contactName}
                        </span>
                      )}
                      {quotation.buyer?.contactPhone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {quotation.buyer.contactPhone}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Quotation Details Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4 p-4 bg-gray-50 rounded-lg">
                    <div>
                      <p className="text-xs text-gray-500 mb-1">
                        {isReceivedTab ? "Offered Price" : "Your Offer"}
                      </p>
                      <p className="font-semibold text-gray-900">
                        {formatPrice(quotation.pricePerKg)}/kg
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Quantity</p>
                      <p className="font-semibold text-gray-900">{quotation.quantityKg} kg</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Total Value</p>
                      <p className="font-semibold text-green-600">{formatPrice(totalValue)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Payment Terms</p>
                      <p className="font-semibold text-gray-900">
                        {quotation.paymentTerms?.replaceAll("_", " ") || "N/A"}
                      </p>
                    </div>
                    {quotation.validUntil && (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">Valid Until</p>
                        <p className="font-semibold text-gray-900">
                          {new Date(quotation.validUntil).toLocaleDateString("en-IN")}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Note */}
                  {quotation.note && (
                    <div className="mb-4 p-3 bg-blue-50 rounded-lg">
                      <p className="text-xs text-gray-500 mb-1">
                        {isReceivedTab ? "Buyer Note:" : "Your Note:"}
                      </p>
                      <p className="text-sm text-gray-700">{quotation.note}</p>
                    </div>
                  )}

                  {/* Footer Info & Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-gray-100">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-gray-400" />
                      <span className="text-sm text-gray-600">
                        Seller: {scrap.owner?.companyName || "Unknown"}
                      </span>
                    </div>

                    {!isReceivedTab && quotation.status === "SUBMITTED" && (
                      <button
                        type="button"
                        onClick={() => handleWithdraw(quotation.id)}
                        disabled={isBusy}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Withdraw
                      </button>
                    )}

                    {isReceivedTab && quotation.status === "SUBMITTED" && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRejectReceived(quotation.id)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAcceptReceived(quotation.id)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                      </div>
                    )}

                    {quotation.status === "ACCEPTED" && (
                      <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-green-600 bg-green-50 rounded-lg">
                        <Check className="w-3.5 h-3.5" />
                        Offer Accepted!
                      </span>
                    )}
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

export default DealerQuotation;
