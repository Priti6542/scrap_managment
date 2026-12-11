
import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import {
  Download,
  Plus,
  X,
  Info,
  RefreshCw,
  Loader2
} from "lucide-react";

import MaterialTable from "../../components/common/MaterialTable";
import ApiService from "../../core/services/api.service";
import { scrapCategoriesTableConfig } from "../../configs/tables/scrapCategoriesTable.config";

const ScrapCategories = () => {
  const [categories, setCategories] = useState([]);
  const [selected, setSelected] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [fetchError, setFetchError] = useState("");

  const fetchingRef = useRef(false);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);

  const [newCategory, setNewCategory] = useState({
    name: "",
    materials: "",
    status: "Active"
  });

  // Prevent state updates after unmount.
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Fetch categories.
  const fetchCategories = useCallback(async (force = false) => {
    if (fetchingRef.current) return;

    if (!force && categories.length > 0) return;

    fetchingRef.current = true;
    setIsLoading(true);
    setFetchError("");

    try {
      const res = await ApiService.getCategories();

      if (!mountedRef.current) return;

      if (res?.data?.success && Array.isArray(res.data.data)) {
        const mapped = res.data.data.map((cat, index) => ({
          id: cat.id,
          code: cat.name
            ? cat.name.slice(0, 2).toUpperCase()
            : `C${index + 1}`,
          name: cat.name,
          materials: cat.description || "Industrial Scrap",
          stock: "Live",
          unit: "",
          value: "—",
          status: cat.isActive ? "Approved" : "Disabled",
          date: cat.createdAt
            ? new Date(cat.createdAt).toLocaleDateString("en-IN", {
                month: "short",
                day: "numeric",
                year: "numeric"
              })
            : "—"
        }));

        setCategories(mapped);
        setSelected([]);
      } else {
        setFetchError(
          res?.data?.message || "Unable to load categories."
        );
      }
    } catch (err) {
      console.error("Error fetching categories:", err);

      if (!mountedRef.current) return;

      if (err?.response?.status === 429) {
        setFetchError(
          "API rate limit exceeded. Please wait before retrying."
        );
      } else {
        setFetchError(
          err?.response?.data?.message ||
          "Failed to load categories. Please try again."
        );
      }
    } finally {
      fetchingRef.current = false;

      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [categories.length]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // Row selection.
  const rowSelection = useMemo(
    () => Object.fromEntries(selected.map(id => [id, true])),
    [selected]
  );

  const handleRowSelectionChange = (updaterOrValue) => {
    const next =
      typeof updaterOrValue === "function"
        ? updaterOrValue(rowSelection)
        : updaterOrValue;

    setSelected(
      Object.keys(next).filter(id => next[id])
    );
  };

  // Delete category.
  const handleDelete = async (category) => {
    if (!window.confirm(`Delete category "${category.name}"?`)) {
      return;
    }

    try {
      await ApiService.deleteCategory(category.id);

      setCategories(previous =>
        previous.filter(item => item.id !== category.id)
      );

      setSelected(previous =>
        previous.filter(id => id !== category.id)
      );
    } catch (err) {
      console.error("Failed to delete category:", err);

      alert(
        err?.response?.data?.message ||
        "Failed to delete category."
      );
    }
  };

  // Add category.
  const handleAddCategory = async (event) => {
    event.preventDefault();

    if (savingRef.current) return;

    setErrorMessage("");

    const name = newCategory.name.trim();

    if (!name) {
      setErrorMessage("Please enter a category name.");
      return;
    }

    const duplicate = categories.some(
      category => category.name.toLowerCase() === name.toLowerCase()
    );

    if (duplicate) {
      setErrorMessage("This category already exists.");
      return;
    }

    savingRef.current = true;
    setIsSaving(true);

    try {
      const res = await ApiService.createCategory({
        name,
        isActive: newCategory.status === "Active"
      });

      if (res?.data?.success) {
        const created = res.data.data;

        // Update local state without another GET request.
        if (created?.id) {
          const mapped = {
            id: created.id,
            code: created.name?.slice(0, 2).toUpperCase() || "CA",
            name: created.name,
            materials: created.description || "Industrial Scrap",
            stock: "Live",
            unit: "",
            value: "—",
            status: created.isActive ? "Approved" : "Disabled",
            date: created.createdAt
              ? new Date(created.createdAt).toLocaleDateString("en-IN", {
                  month: "short",
                  day: "numeric",
                  year: "numeric"
                })
              : "—"
          };

          setCategories(previous => [...previous, mapped]);
        } else {
          // Refresh only if the create response doesn't contain the record.
          await fetchCategories(true);
        }

        setNewCategory({
          name: "",
          materials: "",
          status: "Active"
        });

        setShowAddModal(false);
      } else {
        setErrorMessage(
          res?.data?.message || "Failed to create category."
        );
      }
    } catch (err) {
      console.error("Error creating category:", err);

      setErrorMessage(
        err?.response?.status === 429
          ? "Too many requests. Please wait and try again."
          : err?.response?.data?.message ||
            "Failed to create category."
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // CSV export.
  const handleExport = () => {
    const dataToExport =
      selected.length > 0
        ? categories.filter(category =>
            selected.includes(category.id)
          )
        : categories;

    if (dataToExport.length === 0) {
      alert("No categories available to export.");
      return;
    }

    const headers = [
      "Category",
      "Code",
      "Materials",
      "Status",
      "Date"
    ];

    const escapeCSV = (value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`;

    const rows = dataToExport.map(category => [
      category.name,
      category.code,
      category.materials,
      category.status,
      category.date
    ]);

    const csv = [headers, ...rows]
      .map(row => row.map(escapeCSV).join(","))
      .join("\n");

    const blob = new Blob(
      ["\uFEFF" + csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "scrap-categories.csv";
    link.click();

    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full w-full bg-[#f8fafc] px-3 py-4 text-left font-sans sm:px-5 lg:px-6 lg:py-5">

      {/* Breadcrumb */}
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span>SmartScrap AI</span>
        <span>›</span>
        <span>Operations</span>
        <span>›</span>
        <span className="font-medium text-slate-600">
          Scrap Categories
        </span>
      </div>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-800 sm:text-2xl">
            Scrap categories
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Master category taxonomy stored in database and used across Industry & Dealer inventory.
          </p>
        </div>

        <div className="flex w-full gap-2 sm:w-auto">
          <button
            onClick={handleExport}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:flex-none"
          >
            <Download className="h-4 w-4" />
            Export
          </button>

          <button
            onClick={() => {
              setErrorMessage("");
              setShowAddModal(true);
            }}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 sm:flex-none"
          >
            <Plus className="h-4 w-4" />
            Add category
          </button>
        </div>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading categories...
        </div>
      )}

      {/* Fetch error */}
      {fetchError && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0" />
            {fetchError}
          </div>

          <button
            onClick={() => fetchCategories(true)}
            disabled={isLoading}
            className="flex shrink-0 items-center gap-1 font-semibold hover:underline disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* Table */}
      <MaterialTable
        config={scrapCategoriesTableConfig}
        data={categories}
        getRowId={row => row.id}
        onDelete={handleDelete}
        enableRowSelection
        rowSelection={rowSelection}
        onRowSelectionChange={handleRowSelectionChange}
      />

      {/* Add Category Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">

            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-800">
                  Add New Category
                </h2>

                <p className="mt-1 text-xs text-slate-400">
                  Create a master category for Industry and Dealer inventory.
                </p>
              </div>

              <button
                type="button"
                onClick={() => !isSaving && setShowAddModal(false)}
                disabled={isSaving}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMessage && (
              <div className="mx-5 mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                <Info className="h-4 w-4 shrink-0" />
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleAddCategory} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Category Name *
                </label>

                <input
                  required
                  maxLength={100}
                  value={newCategory.name}
                  onChange={event =>
                    setNewCategory(previous => ({
                      ...previous,
                      name: event.target.value
                    }))
                  }
                  placeholder="e.g. Copper Scrap, Steel Scrap, Glass Waste"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Status
                </label>

                <select
                  value={newCategory.status}
                  onChange={event =>
                    setNewCategory(previous => ({
                      ...previous,
                      status: event.target.value
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500"
                >
                  <option value="Active">Active (Approved)</option>
                  <option value="Disabled">Disabled</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSaving && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {isSaving ? "Saving..." : "Save to Database"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ScrapCategories;
