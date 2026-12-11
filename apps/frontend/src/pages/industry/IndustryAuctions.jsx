import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronRight,
  Clock,
  Gavel,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trophy,
  Users,
  X,
} from "lucide-react";

import StatusBadge from "../../components/common/StatusBadge";
import MaterialTable from "../../components/common/MaterialTable";
import { auctionResultsColumns } from "../../configs/tables/auctionResultsTable.config";
import ApiService from "../../core/services/api.service";
import { createListing, getListings } from "../../core/services/listing.service";
import { getScraps } from "../../core/services/scrap.service";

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

const STATUS_BADGE = {
  SCHEDULED: { label: "Scheduled", variant: "info", pulse: false },
  LIVE: { label: "Live Auction", variant: "danger", pulse: true },
  EXTENDED: { label: "Extended", variant: "warning", pulse: true },
  CLOSED_WITH_WINNER: { label: "Closed · Winner", variant: "success", pulse: false },
  CLOSED_NO_WINNER: { label: "Closed · No Winner", variant: "warning", pulse: false },
  CANCELLED: { label: "Cancelled", variant: "neutral", pulse: false },
};

const TABS = ["Active & Scheduled", "Results"];

const EMPTY_CREATE_FORM = {
  sourceMode: "listing", // "listing" | "scrap"
  listingId: "",
  scrapRecordId: "",
  quantityKg: "",
  startsAt: "",
  endsAt: "",
  startingPricePerKg: "",
  reservePricePerKg: "",
  minIncrement: "1",
};

const Panel = ({ className = "", children }) => (
  <div className={`rounded-xl border shadow-sm bg-card border-border ${className}`}>
    {children}
  </div>
);

const StatCard = ({ title, value, icon: Icon, iconClass, note }) => (
  <Panel className="p-4 transition-shadow md:p-5 hover:shadow-md">
    <div className="flex items-start justify-between gap-3 mb-3">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {Icon && (
        <div className={`flex flex-shrink-0 items-center justify-center w-8 h-8 rounded-lg ${iconClass}`}>
          <Icon className="w-4 h-4" />
        </div>
      )}
    </div>
    <p className="text-2xl font-bold text-card-foreground md:text-3xl">{value}</p>
    {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
  </Panel>
);

const Field = ({ label, value }) => (
  <div className="min-w-0">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="text-sm font-semibold text-card-foreground truncate">{value}</p>
  </div>
);

const IndustryAuctions = () => {
  const [auctions, setAuctions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [busyAuctionId, setBusyAuctionId] = useState(null);

  const [tab, setTab] = useState(TABS[0]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Bid detail drawer state
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedAuction, setSelectedAuction] = useState(null);

  // Create auction modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [eligibleListings, setEligibleListings] = useState([]);
  const [eligibleScraps, setEligibleScraps] = useState([]);
  const [createMetaLoading, setCreateMetaLoading] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [refreshTick, setRefreshTick] = useState(0);

  const fetchAuctions = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setIsLoading(true);
        setError(null);
        return ApiService.getAuctions({ mine: true });
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          setAuctions(res.data.data);
        } else {
          setAuctions([]);
          setError("Unexpected response from auctions API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to fetch industry auctions:", err);
        setAuctions([]);
        setError(err.response?.data?.message || "Failed to load your auctions.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const openBidDrawer = async (auction) => {
    setSelectedAuction(auction);
    setDetailLoading(true);
    try {
      const res = await ApiService.getAuctionById(auction.id);
      if (res?.data?.success && res.data.data) {
        setSelectedAuction(res.data.data);
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to load auction bid history.");
    } finally {
      setDetailLoading(false);
    }
  };

  const closeBidDrawer = () => setSelectedAuction(null);

  useEffect(() => {
    if (!selectedAuction) return undefined;
    const onKeyDown = (event) => event.key === "Escape" && closeBidDrawer();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAuction]);

  const handleStartAuction = async (auctionId) => {
    setBusyAuctionId(auctionId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await ApiService.startAuction(auctionId);
      if (res?.data?.success) {
        setActionSuccess("Auction started and published for bidding.");
        await fetchAuctions();
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to start auction.");
    } finally {
      setBusyAuctionId(null);
    }
  };

  const handleCloseAuction = async (auctionId) => {
    setBusyAuctionId(auctionId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await ApiService.closeAuction(auctionId);
      if (res?.data?.success) {
        const closed = res.data.data;
        setActionSuccess(
          closed?.status === "CLOSED_WITH_WINNER"
            ? "Auction closed with winner and sale created."
            : "Auction closed without winner."
        );
        await fetchAuctions();
        if (selectedAuction?.id === auctionId) {
          closeBidDrawer();
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to close auction.");
    } finally {
      setBusyAuctionId(null);
    }
  };

  const handleCancelAuction = async (auctionId) => {
    if (
      !window.confirm(
        "Cancel this scheduled auction? Cancelling will cancel its listing and release the reserved scrap quantity back to available inventory."
      )
    ) {
      return;
    }
    setBusyAuctionId(auctionId);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await ApiService.cancelAuction(auctionId);
      if (res?.data?.success) {
        setActionSuccess("Scheduled auction cancelled and reserved inventory released.");
        await fetchAuctions();
        Promise.all([
          getListings({ mine: true, sellingMode: "AUCTION", limit: 100 }),
          getScraps(),
        ])
          .then(([listingsRes, scrapsRes]) => {
            if (Array.isArray(listingsRes?.data)) {
              setEligibleListings(
                listingsRes.data.filter(
                  (l) => l.status === "DRAFT" || l.status === "PUBLISHED"
                )
              );
            }
            if (Array.isArray(scrapsRes?.data)) {
              setEligibleScraps(
                scrapsRes.data.filter((s) => Number(s.availableQuantityKg || 0) > 0)
              );
            }
          })
          .catch(() => {});
        if (selectedAuction?.id === auctionId) {
          closeBidDrawer();
        }
      }
    } catch (err) {
      setActionError(err.response?.data?.message || "Failed to cancel auction.");
    } finally {
      setBusyAuctionId(null);
    }
  };

  const openCreateModal = async () => {
    setShowCreateModal(true);
    setCreateError(null);
    setCreateMetaLoading(true);
    const defaultStart = new Date(Date.now() + 5 * 60 * 1000).toISOString().slice(0, 16);
    const defaultEnd = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

    try {
      const existingAuctionListingIds = new Set(auctions.map((a) => a.listingId));
      const [listingsRes, scrapsRes] = await Promise.all([
        getListings({ mine: true, sellingMode: "AUCTION", limit: 100 }),
        getScraps(),
      ]);

      const unauctionedListings = (listingsRes?.data || []).filter(
        (l) =>
          !existingAuctionListingIds.has(l.id) &&
          (l.status === "DRAFT" || l.status === "PUBLISHED")
      );
      const availableScraps = (scrapsRes?.data || []).filter(
        (s) => Number(s.availableQuantityKg || 0) > 0
      );

      setEligibleListings(unauctionedListings);
      setEligibleScraps(availableScraps);
      setCreateForm({
        ...EMPTY_CREATE_FORM,
        sourceMode: unauctionedListings.length > 0 ? "listing" : "scrap",
        listingId: unauctionedListings[0]?.id || "",
        scrapRecordId: availableScraps[0]?.id || "",
        startsAt: defaultStart,
        endsAt: defaultEnd,
      });
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to load eligible listings or scrap.");
    } finally {
      setCreateMetaLoading(false);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError(null);

    const startsAt = new Date(createForm.startsAt);
    const endsAt = new Date(createForm.endsAt);
    const startingPricePerKg = Number(createForm.startingPricePerKg);
    const minIncrement = Number(createForm.minIncrement);
    const reservePricePerKg =
      createForm.reservePricePerKg !== "" ? Number(createForm.reservePricePerKg) : null;

    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      setCreateError("Please enter valid start and end timestamps.");
      return;
    }
    if (endsAt <= new Date()) {
      setCreateError("Auction end time must be in the future.");
      return;
    }
    if (endsAt <= startsAt) {
      setCreateError("Auction end time must be after start time.");
      return;
    }
    if (!Number.isFinite(startingPricePerKg) || startingPricePerKg <= 0) {
      setCreateError("Starting price per kg must be greater than 0.");
      return;
    }
    if (!Number.isFinite(minIncrement) || minIncrement <= 0) {
      setCreateError("Minimum increment must be greater than 0.");
      return;
    }
    if (
      reservePricePerKg !== null &&
      (!Number.isFinite(reservePricePerKg) || reservePricePerKg < startingPricePerKg)
    ) {
      setCreateError("Reserve price must be greater than or equal to starting price.");
      return;
    }

    setCreateSubmitting(true);
    try {
      let targetListingId = createForm.listingId;

      if (createForm.sourceMode === "scrap") {
        const scrap = eligibleScraps.find((s) => s.id === createForm.scrapRecordId);
        const qty = Number(createForm.quantityKg);
        if (!scrap) {
          setCreateError("Please select a scrap record.");
          setCreateSubmitting(false);
          return;
        }
        if (!Number.isFinite(qty) || qty <= 0 || qty > Number(scrap.availableQuantityKg)) {
          setCreateError(
            `Quantity must be between 1 and ${scrap.availableQuantityKg} kg available.`
          );
          setCreateSubmitting(false);
          return;
        }
        const listingRes = await createListing({
          scrapRecordId: scrap.id,
          sellingMode: "AUCTION",
          quantityKg: qty,
          expectedPricePerKg: startingPricePerKg,
          closesAt: endsAt.toISOString(),
        });
        targetListingId = listingRes?.data?.id;
      }

      if (!targetListingId) {
        setCreateError("Please select an eligible AUCTION listing.");
        setCreateSubmitting(false);
        return;
      }

      const payload = {
        listingId: targetListingId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        startingPricePerKg,
        minIncrement,
        ...(reservePricePerKg !== null ? { reservePricePerKg } : {}),
      };

      const aucRes = await ApiService.createAuction(payload);
      if (aucRes?.data?.success) {
        setShowCreateModal(false);
        setActionSuccess("Auction scheduled successfully.");
        await fetchAuctions();
      }
    } catch (err) {
      setCreateError(err.response?.data?.message || "Failed to create auction.");
    } finally {
      setCreateSubmitting(false);
    }
  };

  const activeLots = useMemo(
    () => auctions.filter((a) => ["SCHEDULED", "LIVE", "EXTENDED"].includes(a.status)),
    [auctions]
  );

  const closedRows = useMemo(
    () =>
      auctions
        .filter((a) => ["CLOSED_WITH_WINNER", "CLOSED_NO_WINNER", "CANCELLED"].includes(a.status))
        .map((a) => ({
          id: a.id,
          shortId: `AUC-${String(a.id).slice(0, 6).toUpperCase()}`,
          title:
            a.listing?.scrapRecord?.description ||
            a.listing?.scrapRecord?.category?.name ||
            "Scrap Lot",
          quantityLabel: `${Number(a.listing?.quantityKg || 0).toLocaleString("en-IN")} kg`,
          winner: a.winningBid?.bidder?.companyName || "No winner",
          reservePricePerKg:
            a.reservePricePerKg !== null && a.reservePricePerKg !== undefined
              ? Number(a.reservePricePerKg)
              : null,
          finalPricePerKg:
            a.winningBid?.pricePerKg !== undefined && a.winningBid?.pricePerKg !== null
              ? Number(a.winningBid.pricePerKg)
              : a.currentHighestBid?.pricePerKg !== undefined &&
                a.currentHighestBid?.pricePerKg !== null
              ? Number(a.currentHighestBid.pricePerKg)
              : null,
          closedLabel: formatDateTime(a.closedAt),
          status: a.status,
        })),
    [auctions]
  );

  const liveCount = auctions.filter((a) => a.status === "LIVE" || a.status === "EXTENDED").length;
  const scheduledCount = auctions.filter((a) => a.status === "SCHEDULED").length;
  const totalBidders = auctions.reduce((sum, a) => sum + Number(a.bidderCount ?? 0), 0);
  const wonCount = auctions.filter((a) => a.status === "CLOSED_WITH_WINNER").length;

  const stats = [
    {
      title: "Live Auctions",
      value: liveCount,
      icon: Gavel,
      iconClass: "bg-destructive/10 text-destructive",
      note: `${scheduledCount} scheduled`,
    },
    {
      title: "Participating Bidders",
      value: totalBidders,
      icon: Users,
      iconClass: "bg-info/10 text-info",
      note: "Distinct organisations",
    },
    {
      title: "Scheduled Lots",
      value: scheduledCount,
      icon: Clock,
      iconClass: "bg-warning/10 text-warning",
      note: "Ready to start",
    },
    {
      title: "Closed With Winner",
      value: wonCount,
      icon: Trophy,
      iconClass: "bg-success/10 text-success",
      note: `${closedRows.length} total closed`,
    },
  ];

  return (
    <section>
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1 mb-3 text-xs text-muted-foreground">
        <span>SmartScrap AI</span>
        <ChevronRight className="w-3 h-3" />
        <span className="font-semibold text-foreground">Auctions</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col gap-4 mb-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground md:text-2xl">Auctions</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your scheduled, live, and settled scrap auctions.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={fetchAuctions}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg border shadow-sm transition-colors bg-secondary text-secondary-foreground border-border hover:bg-accent hover:text-accent-foreground cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg shadow-sm transition-opacity bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create auction
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 mb-6 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <StatCard key={stat.title} {...stat} />
        ))}
      </div>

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

      {actionSuccess && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm"
        >
          <span>{actionSuccess}</span>
          <button type="button" onClick={() => setActionSuccess(null)} className="text-xs font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 p-1 mb-6 overflow-x-auto rounded-lg w-fit max-w-full bg-muted">
        {TABS.map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => setTab(label)}
            className={`px-4 py-2 text-sm font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
              tab === label
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Panel className="flex flex-col items-center justify-center py-16 text-center">
          <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
          <p className="text-sm font-medium text-muted-foreground">Loading your auctions...</p>
        </Panel>
      ) : error ? (
        <Panel className="flex flex-col items-center justify-center py-14 px-6 text-center">
          <AlertCircle className="w-8 h-8 text-destructive mb-3" />
          <p className="text-sm font-semibold text-foreground">{error}</p>
          <button
            type="button"
            onClick={fetchAuctions}
            className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground cursor-pointer"
          >
            Retry
          </button>
        </Panel>
      ) : tab === "Active & Scheduled" ? (
        activeLots.length === 0 ? (
          <Panel className="flex flex-col items-center justify-center py-16 px-6 text-center">
            <Gavel className="w-10 h-10 text-muted-foreground mb-3" />
            <h2 className="text-base font-bold text-card-foreground">No active or scheduled auctions</h2>
            <p className="mt-1 text-xs text-muted-foreground max-w-md">
              Create an auction from an eligible scrap listing to start accepting competitive dealer and buyer bids.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create auction
            </button>
          </Panel>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
            {activeLots.map((auc) => {
              const scrap = auc.listing?.scrapRecord || {};
              const title = scrap.description || scrap.category?.name || "Scrap Lot";
              const qtyKg = Number(auc.listing?.quantityKg || 0);
              const badge = STATUS_BADGE[auc.status] || {
                label: auc.status,
                variant: "neutral",
                pulse: false,
              };
              const isBusy = busyAuctionId === auc.id;
              const isScheduled = auc.status === "SCHEDULED";
              const isLive = auc.status === "LIVE" || auc.status === "EXTENDED";
              const isExpired = new Date(auc.endsAt).getTime() <= nowMs;

              return (
                <Panel key={auc.id} className="flex flex-col gap-4 p-4 md:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-card-foreground truncate">{title}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        AUC-{String(auc.id).slice(0, 6).toUpperCase()} · {qtyKg.toLocaleString("en-IN")} kg
                      </p>
                    </div>
                    <StatusBadge label={badge.label} variant={badge.variant} pulse={badge.pulse} />
                  </div>

                  <div className="p-3 rounded-lg bg-primary/10">
                    <p className="text-xs font-medium text-primary">
                      {auc.currentHighestBid ? "Current highest bid" : "Starting price"}
                    </p>
                    <p className="text-xl font-bold text-primary md:text-2xl">
                      {money(
                        auc.currentHighestBid?.pricePerKg ?? auc.startingPricePerKg
                      )}
                      /kg
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Min increment {money(auc.minIncrement)}/kg · Reserve{" "}
                      {auc.reservePricePerKg ? `${money(auc.reservePricePerKg)}/kg` : "None"}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <Field label="Starting price" value={`${money(auc.startingPricePerKg)}/kg`} />
                    <Field label="Distinct bidders" value={auc.bidderCount ?? 0} />
                    <Field label="Total bids" value={auc.bidCount ?? 0} />
                    <Field
                      label={isExpired ? "Ended at" : "Ends in"}
                      value={
                        isExpired
                          ? formatDateTime(auc.endsAt)
                          : formatRemaining(auc.endsAt, nowMs)
                      }
                    />
                  </div>

                  {isScheduled && isExpired && (
                    <p
                      role="note"
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                    >
                      Auction expired — cannot start. Cancel this auction to release reserved inventory.
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 mt-auto pt-2 border-t border-border">
                    {isScheduled && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || isExpired}
                          title={
                            isExpired
                              ? "Auction expired — cannot start. Cancel this auction to release reserved inventory."
                              : "Start scheduled auction"
                          }
                          onClick={() => handleStartAuction(auc.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {isBusy ? "Starting..." : "Start auction"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCancelAuction(auc.id)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {isBusy ? "Cancelling..." : "Cancel auction"}
                        </button>
                      </>
                    )}

                    {isLive && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCloseAuction(auc.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-destructive text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        {isBusy ? "Closing..." : "Close auction"}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openBidDrawer(auc)}
                      className="px-3 py-2 text-xs font-semibold rounded-lg border border-border bg-secondary text-secondary-foreground hover:bg-accent cursor-pointer"
                    >
                      View bids ({auc.bidCount ?? 0})
                    </button>
                  </div>
                </Panel>
              );
            })}
          </div>
        )
      ) : (
        <Panel className="overflow-hidden">
          <div className="p-4 md:px-6">
            <h2 className="text-base font-bold text-card-foreground">Closed auctions</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Settled and closed lots with verified backend status.
            </p>
          </div>
          <div className="border-t border-border">
            <MaterialTable
              columns={auctionResultsColumns}
              data={closedRows}
              getRowId={(row) => row.id}
            />
          </div>
        </Panel>
      )}

      {/* Seller Bid History Drawer */}
      {selectedAuction && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <div
            className="absolute inset-0 bg-foreground/40"
            onClick={closeBidDrawer}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Auction bid details"
            className="relative flex flex-col w-full h-full overflow-y-auto shadow-xl bg-card sm:max-w-md"
          >
            <div className="flex items-start justify-between gap-3 p-5 border-b border-border">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-card-foreground truncate">
                  {selectedAuction.listing?.scrapRecord?.description || "Auction Lot"}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  AUC-{String(selectedAuction.id).slice(0, 6).toUpperCase()} ·{" "}
                  {Number(selectedAuction.listing?.quantityKg || 0).toLocaleString("en-IN")} kg
                </p>
              </div>
              <button
                type="button"
                onClick={closeBidDrawer}
                aria-label="Close auction panel"
                className="flex items-center justify-center w-8 h-8 rounded-lg bg-secondary text-secondary-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-5 p-5">
              <div className="p-3 rounded-lg bg-primary/10">
                <p className="text-xs font-medium text-primary">Highest bid</p>
                <p className="text-xl font-bold text-primary">
                  {selectedAuction.currentHighestBid
                    ? `${money(selectedAuction.currentHighestBid.pricePerKg)}/kg`
                    : "No bids placed"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {selectedAuction.bidderCount ?? 0} distinct bidders · {selectedAuction.bidCount ?? 0} bids
                </p>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-bold text-card-foreground">Bid history</h3>
                {detailLoading ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading bids...
                  </div>
                ) : !selectedAuction.bids || selectedAuction.bids.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    No bids have been placed on this auction yet.
                  </p>
                ) : (
                  <div className="rounded-lg border border-border">
                    {selectedAuction.bids.map((bid) => (
                      <div
                        key={bid.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-border last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-card-foreground truncate">
                            {bid.bidder?.companyName || bid.bidderLabel || `Bidder #${bid.sequence}`}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Seq #{bid.sequence} · {formatDateTime(bid.placedAt)}
                          </p>
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-2">
                          <span className="text-sm font-semibold text-card-foreground">
                            {money(bid.pricePerKg)}/kg
                          </span>
                          <StatusBadge label={bid.status} variant={bid.status === "WINNING" || bid.status === "WON" ? "success" : "neutral"} />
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

      {/* Create Auction Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create auction"
            className="w-full max-w-lg rounded-2xl bg-card border border-border shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h2 className="text-base font-bold text-card-foreground">Create & Schedule Auction</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg hover:bg-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">
              {createMetaLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading your eligible listings and scrap inventory...
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCreateForm((f) => ({ ...f, sourceMode: "listing" }))}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                        createForm.sourceMode === "listing"
                          ? "bg-primary/10 border-primary text-primary"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      Existing Auction Listing ({eligibleListings.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateForm((f) => ({ ...f, sourceMode: "scrap" }))}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                        createForm.sourceMode === "scrap"
                          ? "bg-primary/10 border-primary text-primary"
                          : "border-border text-muted-foreground"
                      }`}
                    >
                      From Scrap Inventory ({eligibleScraps.length})
                    </button>
                  </div>

                  {createForm.sourceMode === "listing" ? (
                    <div>
                      <label htmlFor="auction-listing" className="block text-xs font-semibold mb-1">
                        Select AUCTION Listing
                      </label>
                      <select
                        id="auction-listing"
                        value={createForm.listingId}
                        onChange={(e) => setCreateForm((f) => ({ ...f, listingId: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                      >
                        {eligibleListings.length === 0 ? (
                          <option value="">No un-auctioned AUCTION listings available</option>
                        ) : (
                          eligibleListings.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.scrapRecord?.description || "Scrap"} · {Number(l.quantityKg)} kg ({l.status})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="auction-scrap" className="block text-xs font-semibold mb-1">
                          Select Scrap Record
                        </label>
                        <select
                          id="auction-scrap"
                          value={createForm.scrapRecordId}
                          onChange={(e) => setCreateForm((f) => ({ ...f, scrapRecordId: e.target.value }))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                        >
                          {eligibleScraps.length === 0 ? (
                            <option value="">No available scrap records</option>
                          ) : (
                            eligibleScraps.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.description} ({Number(s.availableQuantityKg)} kg avail)
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="auction-qty" className="block text-xs font-semibold mb-1">
                          Lot Quantity (kg)
                        </label>
                        <input
                          id="auction-qty"
                          type="number"
                          min="1"
                          step="any"
                          value={createForm.quantityKg}
                          onChange={(e) => setCreateForm((f) => ({ ...f, quantityKg: e.target.value }))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                          placeholder="e.g. 500"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="auction-start" className="block text-xs font-semibold mb-1">
                        Starts At
                      </label>
                      <input
                        id="auction-start"
                        type="datetime-local"
                        value={createForm.startsAt}
                        onChange={(e) => setCreateForm((f) => ({ ...f, startsAt: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                      />
                    </div>
                    <div>
                      <label htmlFor="auction-end" className="block text-xs font-semibold mb-1">
                        Ends At
                      </label>
                      <input
                        id="auction-end"
                        type="datetime-local"
                        value={createForm.endsAt}
                        onChange={(e) => setCreateForm((f) => ({ ...f, endsAt: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="auction-start-price" className="block text-xs font-semibold mb-1">
                        Starting ₹/kg
                      </label>
                      <input
                        id="auction-start-price"
                        type="number"
                        min="1"
                        step="any"
                        value={createForm.startingPricePerKg}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, startingPricePerKg: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                        placeholder="50"
                      />
                    </div>
                    <div>
                      <label htmlFor="auction-reserve" className="block text-xs font-semibold mb-1">
                        Reserve ₹/kg (opt.)
                      </label>
                      <input
                        id="auction-reserve"
                        type="number"
                        min="1"
                        step="any"
                        value={createForm.reservePricePerKg}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, reservePricePerKg: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                        placeholder="Optional"
                      />
                    </div>
                    <div>
                      <label htmlFor="auction-inc" className="block text-xs font-semibold mb-1">
                        Min Increment ₹/kg
                      </label>
                      <input
                        id="auction-inc"
                        type="number"
                        min="1"
                        step="any"
                        value={createForm.minIncrement}
                        onChange={(e) => setCreateForm((f) => ({ ...f, minIncrement: e.target.value }))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background"
                      />
                    </div>
                  </div>

                  {createError && (
                    <div role="alert" className="p-3 text-xs rounded-lg bg-destructive/10 text-destructive">
                      {createError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(false)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg border border-border cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={createSubmitting}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground disabled:opacity-50 cursor-pointer"
                    >
                      {createSubmitting ? "Creating..." : "Create auction"}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

export default IndustryAuctions;
