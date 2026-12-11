import StatusBadge from "../../components/common/StatusBadge";

const RESULT_VARIANTS = {
  CLOSED_WITH_WINNER: "success",
  CLOSED_NO_WINNER: "warning",
  CANCELLED: "danger",
};

const inr = new Intl.NumberFormat("en-IN");
const money = (value) => (value !== null && value !== undefined ? `₹${inr.format(Number(value))}` : "—");

export const auctionResultsColumns = [
  {
    accessorKey: "title",
    header: "LOT",
    Cell: ({ row }) => (
      <div>
        <p className="text-sm font-semibold text-card-foreground">{row.original.title}</p>
        <p className="text-xs text-muted-foreground">
          {row.original.shortId} · {row.original.quantityLabel}
        </p>
      </div>
    ),
  },
  { accessorKey: "winner", header: "WINNER" },
  {
    accessorKey: "reservePricePerKg",
    header: "RESERVE / KG",
    Cell: ({ cell }) => money(cell.getValue()),
  },
  {
    accessorKey: "finalPricePerKg",
    header: "WINNING / KG",
    Cell: ({ row }) => (
      <span
        className={`font-semibold ${
          row.original.status === "CLOSED_WITH_WINNER" ? "text-success" : "text-muted-foreground"
        }`}
      >
        {money(row.original.finalPricePerKg)}
      </span>
    ),
  },
  { accessorKey: "closedLabel", header: "CLOSED" },
  {
    accessorKey: "status",
    header: "STATUS",
    filterVariant: "select",
    filterSelectOptions: Object.keys(RESULT_VARIANTS),
    Cell: ({ cell }) => {
      const status = cell.getValue();
      return (
        <StatusBadge
          label={String(status || "").replaceAll("_", " ")}
          variant={RESULT_VARIANTS[status] || "neutral"}
        />
      );
    },
  },
];
