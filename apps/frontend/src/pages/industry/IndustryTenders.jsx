import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  FileText,
  Loader2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";

import ApiService from "../../core/services/api.service";
import { getScraps } from "../../core/services/scrap.service";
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

const getTenderTimingFlags = (tender) => {
  const now = Date.now();
  const closesAtMs = tender?.closesAt ? new Date(tender.closesAt).getTime() : NaN;
  const opensAtMs = tender?.opensAt ? new Date(tender.opensAt).getTime() : NaN;
  const isExpired = Number.isFinite(closesAtMs) && closesAtMs <= now;
  const isBeforeOpen = Number.isFinite(opensAtMs) && now < opensAtMs;
  const canStartScheduled = tender?.status === "SCHEDULED" && !isBeforeOpen && !isExpired;
  return { isExpired, isBeforeOpen, canStartScheduled };
};

const TENDER_STATUS_VARIANTS = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  OPEN: "success",
  CLOSED: "warning",
  UNDER_EVALUATION: "purple",
  AWARDED: "success",
  UNSUCCESSFUL: "warning",
  CANCELLED: "danger",
};

const SUBMISSION_STATUS_VARIANTS = {
  SUBMITTED: "info",
  UNDER_REVIEW: "warning",
  ELIGIBLE: "success",
  DISQUALIFIED: "danger",
  SELECTED: "success",
  NOT_SELECTED: "neutral",
};

const EMPTY_CREATE_FORM = {
  scrapRecordId: "",
  title: "",
  quantityKg: "",
  description: "",
  terms: "",
  reservePricePerKg: "",
  locationLabel: "",
  opensAt: "",
  closesAt: "",
};

const IndustryTenders = () => {
  const [tenders, setTenders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [toast, setToast] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // Create Tender Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [scraps, setScraps] = useState([]);
  const [scrapsLoading, setScrapsLoading] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  // Detail & Evaluation Drawer state
  const [selectedTender, setSelectedTender] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [evalNotes, setEvalNotes] = useState({});
  const [disqualifyReasons, setDisqualifyReasons] = useState({});
  const [selectedWinnerSubId, setSelectedWinnerSubId] = useState("");
  const [selectionReason, setSelectionReason] = useState("");
  const [showAwardConfirm, setShowAwardConfirm] = useState(false);
  const [awarding, setAwarding] = useState(false);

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
        return ApiService.getTenders({ mine: true, limit: 100 });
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
        setError(err.response?.data?.message || "Failed to load your tenders.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const notify = (msg) => {
    setToast(msg);
    setActionError(null);
  };

  const openDetailDrawer = async (tender) => {
    setSelectedTender(tender);
    setSelectedWinnerSubId("");
    setSelectionReason("");
    setShowAwardConfirm(false);
    setActionError(null);
    setDetailLoading(true);
    try {
      const res = await ApiService.getTenderById(tender.id);
      if (res?.data?.success && res.data.data) {
        setSelectedTender(res.data.data);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to load tender details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const openCreateModal = async () => {
    setShowCreateModal(true);
    setCreateError(null);
    setScrapsLoading(true);
    const defaultClose = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 16);

    try {
      const res = await getScraps();
      const available = (res?.data || []).filter(
        (s) => Number(s.availableQuantityKg || 0) > 0 && s.status !== "SOLD_OUT"
      );
      setScraps(available);
      setCreateForm({
        ...EMPTY_CREATE_FORM,
        scrapRecordId: available[0]?.id || "",
        locationLabel: available[0]?.locationLabel || "",
        closesAt: defaultClose,
      });
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to load scrap records.");
    } finally {
      setScrapsLoading(false);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError(null);

    const scrap = scraps.find((s) => s.id === createForm.scrapRecordId);
    const qty = Number(createForm.quantityKg);
    const reserve =
      createForm.reservePricePerKg !== "" ? Number(createForm.reservePricePerKg) : null;
    const opensAt = createForm.opensAt ? new Date(createForm.opensAt) : null;
    const closesAt = new Date(createForm.closesAt);

    if (!scrap) {
      setCreateError("Please select an available scrap record.");
      return;
    }
    if (!createForm.title.trim() || createForm.title.trim().length < 3) {
      setCreateError("Tender title must be at least 3 characters.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || qty > Number(scrap.availableQuantityKg)) {
      setCreateError(`Quantity must be between 1 and ${scrap.availableQuantityKg} kg available.`);
      return;
    }
    if (Number.isNaN(closesAt.getTime()) || closesAt <= new Date()) {
      setCreateError("Closing date must be in the future.");
      return;
    }
    if (opensAt && (Number.isNaN(opensAt.getTime()) || closesAt <= opensAt)) {
      setCreateError("Closing date must be after opening date.");
      return;
    }
    if (reserve !== null && (!Number.isFinite(reserve) || reserve <= 0)) {
      setCreateError("Reserve price must be greater than 0.");
      return;
    }

    setCreating(true);
    try {
      const payload = {
        scrapRecordId: scrap.id,
        title: createForm.title.trim(),
        quantityKg: qty,
        description: createForm.description.trim() || null,
        terms: createForm.terms.trim() || null,
        locationLabel: createForm.locationLabel.trim() || null,
        closesAt: closesAt.toISOString(),
        ...(opensAt ? { opensAt: opensAt.toISOString() } : {}),
        ...(reserve !== null ? { reservePricePerKg: reserve } : {}),
      };
      const res = await ApiService.createTender(payload);
      if (res?.data?.success) {
        setShowCreateModal(false);
        notify("Tender created in DRAFT status and scrap quantity reserved.");
        refresh();
      }
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to create tender.");
    } finally {
      setCreating(false);
    }
  };

  const handlePublish = async (tenderId) => {
    setBusyId(tenderId);
    setActionError(null);
    try {
      const res = await ApiService.publishTender(tenderId);
      if (res?.data?.success) {
        notify(`Tender published (${res.data.data?.status}).`);
        refresh();
        if (selectedTender?.id === tenderId) {
          await openDetailDrawer(res.data.data);
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to publish tender.");
    } finally {
      setBusyId(null);
    }
  };

  const handleStartTender = async (tenderId) => {
    if (
      !window.confirm(
        "Start this scheduled tender now? Dealers will immediately be able to submit sealed offers until the closing deadline."
      )
    ) {
      return;
    }
    setBusyId(tenderId);
    setActionError(null);
    try {
      const res = await ApiService.startTender(tenderId);
      if (res?.data?.success) {
        notify("Scheduled tender started and is now OPEN for sealed offers.");
        refresh();
        if (selectedTender?.id === tenderId) {
          await openDetailDrawer(res.data.data);
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to start tender.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCloseTender = async (tenderId) => {
    if (!window.confirm("Close this tender now? Sealed dealer offers will be revealed for evaluation, or stock will be released if no offers exist.")) {
      return;
    }
    setBusyId(tenderId);
    setActionError(null);
    try {
      const res = await ApiService.closeTender(tenderId);
      if (res?.data?.success) {
        const closed = res.data.data;
        notify(
          closed?.status === "UNSUCCESSFUL"
            ? "Tender closed with 0 submissions (UNSUCCESSFUL) and stock released."
            : "Tender closed and sealed offers revealed for evaluation."
        );
        refresh();
        if (selectedTender?.id === tenderId) {
          await openDetailDrawer(closed);
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to close tender.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelTender = async (tenderId) => {
    if (!window.confirm("Cancel this tender and release reserved scrap quantity?")) {
      return;
    }
    setBusyId(tenderId);
    setActionError(null);
    try {
      const res = await ApiService.cancelTender(tenderId);
      if (res?.data?.success) {
        notify("Tender cancelled and reserved scrap quantity released back to available inventory.");
        refresh();
        getScraps()
          .then((scrapRes) => {
            const available = (scrapRes?.data || []).filter(
              (s) => Number(s.availableQuantityKg || 0) > 0 && s.status !== "SOLD_OUT"
            );
            setScraps(available);
          })
          .catch(() => {});
        if (selectedTender?.id === tenderId) {
          setSelectedTender(null);
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to cancel tender.");
    } finally {
      setBusyId(null);
    }
  };

  const handleEvaluate = async (submissionId, status) => {
    if (!selectedTender) return;
    const reason = (disqualifyReasons[submissionId] || "").trim();
    if (status === "DISQUALIFIED" && !reason) {
      setActionError("Please enter a disqualification reason before disqualifying.");
      return;
    }

    setBusyId(submissionId);
    setActionError(null);
    try {
      const res = await ApiService.evaluateTenderSubmission(selectedTender.id, submissionId, {
        status,
        disqualificationReason: status === "DISQUALIFIED" ? reason : null,
        evaluationNote: evalNotes[submissionId] || "",
      });
      if (res?.data?.success) {
        if (selectedWinnerSubId === submissionId && status !== "ELIGIBLE") {
          setSelectedWinnerSubId("");
          setShowAwardConfirm(false);
        }
        notify(`Submission marked ${status}.`);
        await openDetailDrawer(selectedTender);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to update submission evaluation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmAward = async () => {
    if (!selectedTender || !selectedWinnerSubId) return;
    if (!selectionReason.trim() || selectionReason.trim().length < 3) {
      setActionError("Selection reason (min 3 characters) is required before awarding.");
      return;
    }
    setAwarding(true);
    setActionError(null);
    try {
      const res = await ApiService.awardTender(selectedTender.id, {
        submissionId: selectedWinnerSubId,
        selectionReason: selectionReason.trim(),
      });
      if (res?.data?.success) {
        setShowAwardConfirm(false);
        notify("Tender awarded successfully and scrap inventory reconciled.");
        refresh();
        await openDetailDrawer(res.data.data);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to award tender.");
      setShowAwardConfirm(false);
    } finally {
      setAwarding(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Tender Management</h1>
          <p className="text-sm text-slate-500 mt-1">
            Create sealed scrap tenders, review closed offers, and manually award winners.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Tender
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm"
        >
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="text-xs font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm"
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="text-xs font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mb-3" />
          <p className="text-sm text-slate-500">Loading your tenders...</p>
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
      ) : tenders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 bg-white rounded-2xl border border-slate-200 text-center">
          <FileText className="w-10 h-10 text-slate-300 mb-3" />
          <h2 className="text-base font-bold text-slate-800">No tenders created yet</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Create your first sealed-bid tender from available scrap inventory to invite offers from verified dealers.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Tender
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Ref</th>
                <th className="px-4 py-3 font-semibold">Title & Scrap</th>
                <th className="px-4 py-3 font-semibold">Quantity</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Opening Date</th>
                <th className="px-4 py-3 font-semibold">Closing Date</th>
                <th className="px-4 py-3 font-semibold">Submissions</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tenders.map((t) => {
                const isBusy = busyId === t.id;
                const canCancel = !["AWARDED", "CANCELLED", "UNSUCCESSFUL"].includes(t.status);
                const { isExpired, isBeforeOpen, canStartScheduled } = getTenderTimingFlags(t);
                const reservedQty = Number(t.quantityKg || 0).toLocaleString("en-IN");
                return (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-800">{t.ref}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{t.title}</p>
                      <p className="text-slate-500">
                        {t.scrapRecord?.description || t.scrapRecord?.category?.name || "Scrap Lot"}
                      </p>
                      {["DRAFT", "SCHEDULED"].includes(t.status) && (
                        <p className="mt-1 text-[11px] font-medium text-amber-700">
                          {reservedQty} kg reserved from available scrap · Cancel to release
                        </p>
                      )}
                      {t.status === "DRAFT" && isExpired && (
                        <p className="mt-0.5 text-[11px] font-semibold text-rose-700">
                          Closing deadline passed — cannot publish; cancel to release stock.
                        </p>
                      )}
                      {t.status === "SCHEDULED" && isBeforeOpen && !isExpired && (
                        <p className="mt-0.5 text-[11px] font-medium text-blue-700">
                          Scheduled to open {formatDateTime(t.opensAt)}
                        </p>
                      )}
                      {t.status === "SCHEDULED" && isExpired && (
                        <p className="mt-0.5 text-[11px] font-semibold text-rose-700">
                          Expired past closing deadline — cannot start; cancel to release stock.
                        </p>
                      )}
                      {t.status === "OPEN" && isExpired && (
                        <p className="mt-0.5 text-[11px] font-semibold text-amber-700">
                          Closing deadline passed — close manually to reveal offers or release stock.
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {reservedQty} kg
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={String(t.status || "").replaceAll("_", " ")}
                        variant={TENDER_STATUS_VARIANTS[t.status] || "neutral"}
                      />
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(t.opensAt)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDateTime(t.closesAt)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-700">
                      {t.submissionCount ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetailDrawer(t)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                        >
                          View
                        </button>
                        {t.status === "DRAFT" && (
                          <button
                            type="button"
                            disabled={isBusy || isExpired}
                            title={
                              isExpired
                                ? "Closing deadline passed; cancel tender to release reserved stock."
                                : "Publish tender"
                            }
                            onClick={() => handlePublish(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Send className="w-3 h-3" />
                            Publish
                          </button>
                        )}
                        {t.status === "SCHEDULED" && (
                          <button
                            type="button"
                            disabled={isBusy || !canStartScheduled}
                            title={
                              isExpired
                                ? "Closing deadline has passed; cancel tender to release reserved stock."
                                : isBeforeOpen
                                ? `Available to start after ${formatDateTime(t.opensAt)}`
                                : "Start scheduled tender"
                            }
                            onClick={() => handleStartTender(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Start Tender
                          </button>
                        )}
                        {t.status === "OPEN" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCloseTender(t.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                          >
                            Close
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCancelTender(t.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Tender Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create tender"
            className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900">Create Sealed Tender</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 flex flex-col gap-4 max-h-[82vh] overflow-y-auto">
              {scrapsLoading ? (
                <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading available scrap inventory...
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor="tender-scrap" className="block text-xs font-semibold mb-1">
                      Scrap Record *
                    </label>
                    <select
                      id="tender-scrap"
                      value={createForm.scrapRecordId}
                      onChange={(e) => {
                        const s = scraps.find((item) => item.id === e.target.value);
                        setCreateForm((f) => ({
                          ...f,
                          scrapRecordId: e.target.value,
                          locationLabel: s?.locationLabel || f.locationLabel,
                        }));
                      }}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                    >
                      {scraps.length === 0 ? (
                        <option value="">No available scrap records</option>
                      ) : (
                        scraps.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.description || s.category?.name || "Scrap"} ({Number(s.availableQuantityKg)} kg avail)
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="tender-title" className="block text-xs font-semibold mb-1">
                        Tender Title *
                      </label>
                      <input
                        id="tender-title"
                        type="text"
                        required
                        value={createForm.title}
                        onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                        placeholder="e.g. Q4 Copper Wire Lot"
                      />
                    </div>

                    <div>
                      <label htmlFor="tender-qty" className="block text-xs font-semibold mb-1">
                        Quantity (kg) *
                      </label>
                      <input
                        id="tender-qty"
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={createForm.quantityKg}
                        onChange={(e) => setCreateForm((f) => ({ ...f, quantityKg: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                        placeholder="e.g. 500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="tender-reserve" className="block text-xs font-semibold mb-1">
                        Reserve Price ₹/kg (optional)
                      </label>
                      <input
                        id="tender-reserve"
                        type="number"
                        min="1"
                        step="any"
                        value={createForm.reservePricePerKg}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, reservePricePerKg: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                        placeholder="Optional floor price"
                      />
                    </div>
                    <div>
                      <label htmlFor="tender-location" className="block text-xs font-semibold mb-1">
                        Pickup Location
                      </label>
                      <input
                        id="tender-location"
                        type="text"
                        value={createForm.locationLabel}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, locationLabel: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                        placeholder="Plant / Warehouse city"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="tender-opens" className="block text-xs font-semibold mb-1">
                        Opening Date/Time (optional)
                      </label>
                      <input
                        id="tender-opens"
                        type="datetime-local"
                        value={createForm.opensAt}
                        onChange={(e) => setCreateForm((f) => ({ ...f, opensAt: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Future opening time publishes as SCHEDULED until manually started after opening time.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="tender-closes" className="block text-xs font-semibold mb-1">
                        Closing Date/Time *
                      </label>
                      <input
                        id="tender-closes"
                        type="datetime-local"
                        required
                        value={createForm.closesAt}
                        onChange={(e) => setCreateForm((f) => ({ ...f, closesAt: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="tender-desc" className="block text-xs font-semibold mb-1">
                      Description
                    </label>
                    <textarea
                      id="tender-desc"
                      rows="2"
                      value={createForm.description}
                      onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>

                  <div>
                    <label htmlFor="tender-terms" className="block text-xs font-semibold mb-1">
                      Terms & Conditions
                    </label>
                    <textarea
                      id="tender-terms"
                      rows="2"
                      value={createForm.terms}
                      onChange={(e) => setCreateForm((f) => ({ ...f, terms: e.target.value }))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>

                  {createError && (
                    <div role="alert" className="p-3 text-xs rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                      {createError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(false)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={creating}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white disabled:opacity-50 cursor-pointer"
                    >
                      {creating ? "Creating..." : "Create Draft Tender"}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Detail, Evaluation & Manual Winner Selection Drawer */}
      {selectedTender && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setSelectedTender(null)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Tender evaluation drawer"
            className="relative w-full sm:max-w-xl h-full bg-white shadow-2xl flex flex-col overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
              <div className="min-w-0">
                <span className="text-[11px] font-mono font-bold text-slate-400">
                  {selectedTender.ref}
                </span>
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {selectedTender.title}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {Number(selectedTender.quantityKg || 0).toLocaleString("en-IN")} kg ·{" "}
                  Reserve: {selectedTender.reservePricePerKg ? `${money(selectedTender.reservePricePerKg)}/kg` : "None"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTender(null)}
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
                  <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <span className="text-slate-400 block">Status</span>
                      <StatusBadge
                        label={String(selectedTender.status || "").replaceAll("_", " ")}
                        variant={TENDER_STATUS_VARIANTS[selectedTender.status] || "neutral"}
                      />
                    </div>
                    <div>
                      <span className="text-slate-400 block">Submissions</span>
                      <span className="font-bold text-slate-900">
                        {selectedTender.submissionCount ?? 0} received
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Closing Time</span>
                      <span className="font-semibold text-slate-700">
                        {formatDateTime(selectedTender.closesAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Location</span>
                      <span className="font-semibold text-slate-700">
                        {selectedTender.locationLabel || "—"}
                      </span>
                    </div>
                  </div>

                  {["DRAFT", "SCHEDULED", "OPEN"].includes(selectedTender.status) && (
                    <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                      <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Sealed Offers Hidden</p>
                        <p className="mt-0.5">
                          Dealer offer prices and identities stay sealed while the tender is {selectedTender.status}. Close the tender to reveal offers and begin evaluation.
                        </p>
                      </div>
                    </div>
                  )}

                  {["DRAFT", "SCHEDULED"].includes(selectedTender.status) && (() => {
                    const { isExpired, isBeforeOpen, canStartScheduled } =
                      getTenderTimingFlags(selectedTender);
                    const qtyText = Number(selectedTender.quantityKg || 0).toLocaleString("en-IN");
                    return (
                      <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 text-xs flex flex-col gap-2">
                        <p className="font-bold text-slate-900">
                          Inventory Reserved: {qtyText} kg
                        </p>
                        <p>
                          This tender already reserves {qtyText} kg from your available scrap inventory.
                          Cancelling the tender releases the full {qtyText} kg back to available inventory.
                        </p>
                        {selectedTender.status === "DRAFT" && isExpired && (
                          <p className="font-semibold text-rose-700">
                            Closing deadline has passed. Publishing is no longer possible — cancel this tender to release reserved stock.
                          </p>
                        )}
                        {selectedTender.status === "SCHEDULED" && isBeforeOpen && !isExpired && (
                          <p className="font-semibold text-blue-800">
                            Scheduled to open on {formatDateTime(selectedTender.opensAt)}. Manual start becomes enabled once opening time arrives.
                          </p>
                        )}
                        {selectedTender.status === "SCHEDULED" && isExpired && (
                          <p className="font-semibold text-rose-700">
                            Closing deadline has passed. This scheduled tender has expired and must be cancelled to release reserved inventory.
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          {selectedTender.status === "SCHEDULED" && (
                            <button
                              type="button"
                              disabled={busyId === selectedTender.id || !canStartScheduled}
                              onClick={() => handleStartTender(selectedTender.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Start Tender
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === selectedTender.id}
                            onClick={() => handleCancelTender(selectedTender.id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                          >
                            Cancel Tender & Release Stock
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {selectedTender.status === "OPEN" &&
                    getTenderTimingFlags(selectedTender).isExpired && (
                      <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-col gap-2">
                        <p className="font-bold">Closing Deadline Passed</p>
                        <p>
                          Dealer submissions are blocked past {formatDateTime(selectedTender.closesAt)}. Close the tender manually to evaluate submissions or release reserved stock if none exist.
                        </p>
                        <div>
                          <button
                            type="button"
                            disabled={busyId === selectedTender.id}
                            onClick={() => handleCloseTender(selectedTender.id)}
                            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                          >
                            Close Expired Tender
                          </button>
                        </div>
                      </div>
                    )}

                  {selectedTender.award && (
                    <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                      <div className="flex items-center gap-2 font-bold text-emerald-900 mb-2">
                        <Award className="w-4 h-4" />
                        Award Confirmed
                      </div>
                      <p className="text-emerald-900">
                        <strong>Winner:</strong> {selectedTender.award.dealer?.companyName || "Selected Dealer"}
                      </p>
                      <p className="text-emerald-900 mt-1">
                        <strong>Final Offer:</strong> {money(selectedTender.award.finalPricePerKg)}/kg · Total {money(selectedTender.award.finalTotalValue)}
                      </p>
                      <p className="text-emerald-800 mt-1">
                        <strong>Selection Reason:</strong> {selectedTender.award.selectionReason}
                      </p>
                    </div>
                  )}

                  {["CLOSED", "UNDER_EVALUATION", "AWARDED"].includes(selectedTender.status) && (
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 mb-3">
                        Revealed Submissions ({selectedTender.submissions?.length || 0})
                      </h3>

                      {!selectedTender.submissions || selectedTender.submissions.length === 0 ? (
                        <p className="text-xs text-slate-500">No submissions recorded.</p>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {selectedTender.submissions.map((sub) => {
                            const canEvaluateOrAward =
                              ["CLOSED", "UNDER_EVALUATION"].includes(selectedTender.status) &&
                              !["SELECTED", "NOT_SELECTED"].includes(sub.status);
                            const canSelectWinner =
                              canEvaluateOrAward && sub.status === "ELIGIBLE";
                            const needsEligibilityEval =
                              canEvaluateOrAward &&
                              ["SUBMITTED", "UNDER_REVIEW"].includes(sub.status);
                            const isSelectedWinner = selectedWinnerSubId === sub.id;

                            return (
                              <div
                                key={sub.id}
                                className={`p-4 rounded-xl border ${
                                  isSelectedWinner
                                    ? "border-blue-500 bg-blue-50/40"
                                    : "border-slate-200 bg-white"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <p className="text-sm font-bold text-slate-900">
                                      {sub.dealer?.companyName || "Dealer Organisation"}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                      {money(sub.pricePerKg)}/kg · Total {money(sub.totalValue)} ·{" "}
                                      Terms: {sub.paymentTerms || "Not specified"}
                                    </p>
                                  </div>
                                  <StatusBadge
                                    label={sub.status}
                                    variant={SUBMISSION_STATUS_VARIANTS[sub.status] || "neutral"}
                                  />
                                </div>

                                {sub.note && (
                                  <p className="mt-2 text-xs text-slate-600 bg-slate-50 p-2 rounded-lg">
                                    {sub.note}
                                  </p>
                                )}

                                {sub.disqualificationReason && (
                                  <p className="mt-2 text-xs text-rose-700 bg-rose-50 p-2 rounded-lg">
                                    Disqualified: {sub.disqualificationReason}
                                  </p>
                                )}

                                {canEvaluateOrAward && (
                                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col gap-2 text-xs">
                                    <input
                                      type="text"
                                      placeholder="Evaluation note (optional)"
                                      value={evalNotes[sub.id] ?? sub.evaluationNote ?? ""}
                                      onChange={(e) =>
                                        setEvalNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))
                                      }
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Disqualification reason (required if disqualifying)"
                                      value={disqualifyReasons[sub.id] ?? ""}
                                      onChange={(e) =>
                                        setDisqualifyReasons((prev) => ({
                                          ...prev,
                                          [sub.id]: e.target.value,
                                        }))
                                      }
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                                    />

                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={busyId === sub.id}
                                        onClick={() => handleEvaluate(sub.id, "ELIGIBLE")}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold cursor-pointer"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Mark Eligible
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyId === sub.id}
                                        onClick={() => handleEvaluate(sub.id, "DISQUALIFIED")}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold cursor-pointer"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        Disqualify
                                      </button>
                                      {canSelectWinner ? (
                                        <button
                                          type="button"
                                          onClick={() => setSelectedWinnerSubId(sub.id)}
                                          className={`ml-auto px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                            isSelectedWinner
                                              ? "bg-blue-600 text-white"
                                              : "bg-slate-900 text-white hover:bg-slate-800"
                                          }`}
                                        >
                                          {isSelectedWinner ? "Selected for Award" : "Select Winner"}
                                        </button>
                                      ) : (
                                        needsEligibilityEval && (
                                          <span className="ml-auto self-center text-[11px] font-medium text-amber-700">
                                            Evaluation required: mark ELIGIBLE before selecting winner
                                          </span>
                                        )
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedWinnerSubId &&
                    ["CLOSED", "UNDER_EVALUATION"].includes(selectedTender.status) && (
                      <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/60 flex flex-col gap-3">
                        <h4 className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4" />
                          Manual Winner Award Confirmation
                        </h4>
                        <div>
                          <label htmlFor="selection-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                            Selection Reason *
                          </label>
                          <textarea
                            id="selection-reason"
                            rows="2"
                            value={selectionReason}
                            onChange={(e) => setSelectionReason(e.target.value)}
                            placeholder="Explain why this dealer offer was selected..."
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
                          />
                        </div>

                        {!showAwardConfirm ? (
                          <button
                            type="button"
                            onClick={() => setShowAwardConfirm(true)}
                            className="w-full py-2 text-xs font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                          >
                            Review & Confirm Award
                          </button>
                        ) : (
                          <div className="p-3 rounded-lg bg-white border border-blue-200 flex flex-col gap-2">
                            <p className="text-xs font-semibold text-slate-800">
                              Confirm awarding tender {selectedTender.ref}? This cannot be undone and reconciles scrap inventory.
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={awarding}
                                onClick={handleConfirmAward}
                                className="flex-1 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white disabled:opacity-50 cursor-pointer"
                              >
                                {awarding ? "Awarding..." : "Confirm Award"}
                              </button>
                              <button
                                type="button"
                                disabled={awarding}
                                onClick={() => setShowAwardConfirm(false)}
                                className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 cursor-pointer"
                              >
                                Back
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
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

export default IndustryTenders;
