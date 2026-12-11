import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Gavel,
  Trophy,
  Users,
  Download,
  RefreshCw,
  DollarSign,
  AlertCircle,
} from "lucide-react";
import MaterialTable from "../../components/common/MaterialTable";
import ApiService from "../../core/services/api.service";
import StatusBadge from "../../components/common/StatusBadge";

const formatCurrency = (val) => "₹" + Number(val || 0).toLocaleString("en-IN");

const formatWeight = (qtyKg) => {
  const num = Number(qtyKg || 0);
  if (num >= 1000) return `${(num / 1000).toFixed(2)} MT`;
  return `${num.toLocaleString("en-IN")} kg`;
};

const STATUS_VARIANT_MAP = {
  LIVE: "danger",
  EXTENDED: "warning",
  SCHEDULED: "info",
  CLOSED_WITH_WINNER: "success",
  CLOSED_NO_WINNER: "neutral",
  CANCELLED: "neutral",
};

const adminAuctionColumns = [
  {
    accessorKey: "auctionId",
    header: "AUCTION ID",
    Cell: ({ row }) => (
      <div>
        <div className="font-bold text-slate-900 leading-snug font-mono">{row.original.auctionId}</div>
        <div className="text-[10px] text-slate-400 font-medium">{row.original.date}</div>
      </div>
    ),
  },
  {
    accessorKey: "title",
    header: "TITLE & MATERIAL",
    Cell: ({ row }) => (
      <div>
        <div className="font-bold text-slate-900">{row.original.title}</div>
        <div className="text-[11px] text-slate-500 font-medium">{row.original.weight}</div>
      </div>
    ),
  },
  {
    accessorKey: "sellerName",
    header: "SELLER COMPANY",
    Cell: ({ row }) => (
      <span className="font-semibold text-slate-800">{row.original.sellerName}</span>
    ),
  },
  {
    accessorKey: "highestBid",
    header: "CURRENT HIGHEST BID",
    Cell: ({ row }) => (
      <div>
        <div className="font-extrabold text-slate-900">{row.original.highestBid}</div>
        <div className="text-[10px] text-emerald-600 font-semibold">
          {row.original.biddersCount} {row.original.biddersCount === 1 ? "Bidder" : "Bidders"} · {row.original.bidCount} {row.original.bidCount === 1 ? "Bid" : "Bids"}
        </div>
      </div>
    ),
  },
  {
    accessorKey: "startingPrice",
    header: "STARTING PRICE",
    Cell: ({ row }) => (
      <span className="font-semibold text-slate-600">{row.original.startingPrice}</span>
    ),
  },
  {
    accessorKey: "status",
    header: "STATUS",
    Cell: ({ cell }) => {
      const status = cell.getValue();
      return (
        <StatusBadge
          label={String(status || "").replaceAll("_", " ")}
          variant={STATUS_VARIANT_MAP[status] || "neutral"}
        />
      );
    },
  },
];

const adminAuctionTableConfig = {
  title: "Platform Auctions Oversight",
  columns: adminAuctionColumns,
  mobileHiddenColumns: ["startingPrice", "date"],
};

const Auctions = () => {
  const [auctions, setAuctions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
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
        return ApiService.getAuctions();
      })
      .then((res) => {
        if (cancelled || !res) return;
        if (res?.data?.success && Array.isArray(res.data.data)) {
          const mapped = res.data.data.map((auc) => {
            const listing = auc.listing || {};
            const scrap = listing.scrapRecord || {};
            const qtyKg = Number(listing.quantityKg || 0);
            const startingPricePerKg = Number(auc.startingPricePerKg || 0);
            const highestBidPerKg =
              auc.currentHighestBid?.pricePerKg !== undefined &&
              auc.currentHighestBid?.pricePerKg !== null
                ? Number(auc.currentHighestBid.pricePerKg)
                : null;
            const highestLotValue =
              highestBidPerKg !== null ? highestBidPerKg * qtyKg : 0;

            return {
              id: auc.id,
              auctionId: `AUC-${String(auc.id).slice(0, 6).toUpperCase()}`,
              title: scrap.description || scrap.category?.name || "Scrap Lot",
              weight: formatWeight(qtyKg),
              sellerName: scrap.owner?.companyName || "Unknown Seller",
              highestBid:
                highestBidPerKg !== null
                  ? `${formatCurrency(highestBidPerKg)}/kg (${formatCurrency(highestLotValue)})`
                  : "No bids yet",
              rawBid: highestLotValue,
              startingPrice: `${formatCurrency(startingPricePerKg)}/kg`,
              biddersCount: Number(auc.bidderCount ?? 0),
              bidCount: Number(auc.bidCount ?? 0),
              status: auc.status || "SCHEDULED",
              date: new Date(auc.startsAt || auc.createdAt || Date.now()).toLocaleDateString("en-IN", {
                month: "short",
                day: "numeric",
                year: "numeric",
              }),
            };
          });
          setAuctions(mapped);
        } else {
          setAuctions([]);
          setError("Unexpected response from auctions API.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Error fetching admin auctions:", err);
        setAuctions([]);
        setError(err.response?.data?.message || "Failed to load platform auctions.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const rowSelection = useMemo(
    () => Object.fromEntries(selectedIds.map((id) => [id, true])),
    [selectedIds]
  );

  const handleRowSelectionChange = (updaterOrValue) => {
    const next = typeof updaterOrValue === "function" ? updaterOrValue(rowSelection) : updaterOrValue;
    setSelectedIds(Object.keys(next).filter((id) => next[id]));
  };

  const handleExportCSV = () => {
    const itemsToExport =
      selectedIds.length > 0
        ? auctions.filter((a) => selectedIds.includes(a.id))
        : auctions;

    if (itemsToExport.length === 0) return;

    const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;

    const headers = [
      "Auction ID",
      "Title",
      "Weight",
      "Seller Company",
      "Highest Bid",
      "Starting Price",
      "Distinct Bidders",
      "Total Bids",
      "Status",
      "Date",
    ];

    const rows = itemsToExport.map((a) => [
      a.auctionId,
      a.title,
      a.weight,
      a.sellerName,
      a.highestBid,
      a.startingPrice,
      a.biddersCount,
      a.bidCount,
      a.status,
      a.date,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.map(escapeCsv).join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Admin_Auctions_Oversight_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const activeCount = auctions.filter((a) => a.status === "LIVE" || a.status === "EXTENDED").length;
  const totalBidders = auctions.reduce((acc, a) => acc + (a.biddersCount || 0), 0);
  const settledCount = auctions.filter((a) => a.status === "CLOSED_WITH_WINNER").length;
  const totalBidVolume = auctions.reduce((acc, a) => acc + (a.rawBid || 0), 0);

  return (
    <div className="min-h-screen bg-slate-50/60 p-4 sm:p-6 font-sans text-left">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <nav className="text-[11px] text-slate-400 font-medium flex items-center gap-1.5 mb-1">
            <span>SmartScrap AI</span>
            <span>&rsaquo;</span>
            <span>Super Admin</span>
            <span>&rsaquo;</span>
            <span className="text-slate-600 font-semibold">Auctions Management</span>
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Live Auctions & Bidding Oversight
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor live auctions, highest bids, bidder participation, and winner settlements across the platform.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchAuctions}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={auctions.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5 text-white/90" />
            <span>Export Auctions CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 block uppercase tracking-wider">
              Live / Extended
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-rose-600 mt-1 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              {activeCount} Active
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center">
            <Gavel className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 block uppercase tracking-wider">
              Total Bidders Participating
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1 block">
              {totalBidders} Bidders
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 block uppercase tracking-wider">
              Closed With Winner
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1 block">
              {settledCount} Settled
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
            <Trophy className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-slate-400 block uppercase tracking-wider">
              Total Highest Bid Volume
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1 block">
              {formatCurrency(totalBidVolume)}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800"
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchAuctions}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Material Table */}
      <MaterialTable
        config={adminAuctionTableConfig}
        data={auctions}
        getRowId={(row) => row.id}
        enableRowSelection
        rowSelection={rowSelection}
        onRowSelectionChange={handleRowSelectionChange}
        state={{ isLoading }}
      />
    </div>
  );
};

export default Auctions;
