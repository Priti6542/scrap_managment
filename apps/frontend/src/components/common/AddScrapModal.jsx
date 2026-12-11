
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  ArrowLeft,
  Upload,
  Save,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  Image as ImageIcon
} from "lucide-react";
import ApiService from "../../core/services/api.service";

const EMPTY_CATEGORIES = [];

const STANDARD_CATEGORIES = [
  "Steel",
  "Copper",
  "Aluminium",
  "Plastic",
  "Electronic Waste",
  "Rubber",
  "Paper",
  "Textile",
  "Ferrous",
  "Non-Ferrous",
  "Machinery"
];

const INITIAL_FORM_DATA = {
  material: "",
  category: "",
  categoryId: "",
  weight: "",
  unit: "MT",
  condition: "Grade A",
  location: "",
  expPriceMT: "",
  imageUrl: ""
};

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const AddScrapModal = ({
  isOpen,
  onClose,
  onSuccess,
  role = "INDUSTRY",
  categories: propCategories = EMPTY_CATEGORIES
}) => {
  const fileInputRef = useRef(null);
  const isFetchingRef = useRef(false);
  const previousOpenRef = useRef(false);

  const [categories, setCategories] = useState(propCategories);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formData, setFormData] = useState(INITIAL_FORM_DATA);

  const isDealer = role === "DEALER";

  // Reset form when modal opens.
  useEffect(() => {
    if (isOpen && !previousOpenRef.current) {
      setFormData(INITIAL_FORM_DATA);
      setFormError("");
      setCategoryError("");
    }

    previousOpenRef.current = isOpen;
  }, [isOpen]);

  // Update categories when supplied by parent.
  useEffect(() => {
    if (propCategories.length > 0) {
      setCategories(propCategories);

      setFormData(prev => {
        const existing = propCategories.find(
          cat => cat.id === prev.categoryId
        );

        if (existing) {
          return {
            ...prev,
            category: existing.name
          };
        }

        return {
          ...prev,
          category: propCategories[0].name,
          categoryId: propCategories[0].id
        };
      });
    }
  }, [propCategories]);

  // Fetch categories only when necessary.
  const fetchCategories = useCallback(async () => {
    if (!isOpen || isFetchingRef.current || propCategories.length > 0) {
      return;
    }

    isFetchingRef.current = true;
    setCategoriesLoading(true);
    setCategoryError("");

    try {
      const res = await ApiService.getCategories();

      if (res?.data?.success && Array.isArray(res.data.data)) {
        const fetchedCategories = res.data.data;

        setCategories(fetchedCategories);

        setFormData(prev => {
          const existing = fetchedCategories.find(
            cat => cat.id === prev.categoryId
          );

          if (existing) {
            return {
              ...prev,
              category: existing.name
            };
          }

          return {
            ...prev,
            category: fetchedCategories[0]?.name || "",
            categoryId: fetchedCategories[0]?.id || ""
          };
        });

        if (fetchedCategories.length === 0) {
          setCategoryError("No categories found. Please add categories first.");
        }
      } else {
        setCategoryError(
          res?.data?.message || "Unable to load categories."
        );
      }
    } catch (error) {
      console.error("Failed to load categories:", error);

      const status = error?.response?.status;

      if (status === 429) {
        setCategoryError(
          "Too many category requests. Please wait a moment and retry."
        );
      } else {
        setCategoryError(
          error?.response?.data?.message ||
          "Failed to load categories. Please try again."
        );
      }
    } finally {
      isFetchingRef.current = false;
      setCategoriesLoading(false);
    }
  }, [isOpen, propCategories]);

  useEffect(() => {
    if (!isOpen) return;

    if (propCategories.length > 0) {
      setCategories(propCategories);
      return;
    }

    fetchCategories();
  }, [isOpen, propCategories, fetchCategories]);

  if (!isOpen) return null;

  const updateField = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleCategoryChange = (e) => {
    const selectedId = e.target.value;

    const selectedCategory = categories.find(
      cat => cat.id === selectedId
    );

    setFormData(prev => ({
      ...prev,
      categoryId: selectedCategory?.id || "",
      category: selectedCategory?.name || ""
    }));
  };

  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0];

    if (!file) return;

    setFormError("");

    if (!file.type.startsWith("image/")) {
      setFormError("Please select a valid image file.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      setFormError("Image size must not exceed 5 MB.");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      updateField("imageUrl", reader.result);
    };

    reader.onerror = () => {
      setFormError("Unable to read the selected image.");
    };

    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    updateField("imageUrl", "");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isSubmitting) return;

    setFormError("");

    const material = formData.material.trim();
    const quantity = Number(formData.weight);

    if (!material) {
      setFormError("Please enter the material name / description.");
      return;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      setFormError("Please enter a valid weight quantity.");
      return;
    }

    if (!formData.categoryId) {
      setFormError("Please select a valid scrap category.");
      return;
    }

    const selectedCategory = categories.find(
      cat => cat.id === formData.categoryId
    );

    if (!selectedCategory) {
      setFormError("Selected category is invalid. Please select again.");
      return;
    }

    const totalQuantityKg =
      formData.unit === "MT" ? quantity * 1000 : quantity;

    if (!Number.isFinite(totalQuantityKg)) {
      setFormError("Invalid quantity conversion.");
      return;
    }

    const payload = {
      categoryId: selectedCategory.id,
      description: material,
      totalQuantityKg,
      condition: formData.condition || "Grade A",
      locationLabel:
        formData.location.trim() ||
        (isDealer ? "Yard Storage" : "Factory Bay")
    };

    setIsSubmitting(true);

    try {
      const res = await ApiService.createScrap(payload);

      if (res?.data?.success) {
        onSuccess?.(res.data.data);

        setFormData(INITIAL_FORM_DATA);
        setFormError("");

        onClose();
      } else {
        setFormError(
          res?.data?.message ||
          "Failed to create scrap inventory record."
        );
      }
    } catch (error) {
      console.error("Error submitting scrap record:", error);

      const status = error?.response?.status;

      if (status === 400) {
        setFormError(
          error?.response?.data?.message ||
          "Invalid scrap information. Please verify the entered details."
        );
      } else if (status === 429) {
        setFormError("Too many requests. Please wait and try again.");
      } else {
        setFormError(
          error?.response?.data?.message ||
          "Failed to save scrap. Please try again."
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const availableCategories = categories.filter(
    cat => cat?.id && cat?.name
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-200 bg-white p-5 text-left shadow-2xl sm:p-7">

        {/* Header */}
        <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
            >
              <ArrowLeft size={16} />
            </button>

            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Add Scrap Inventory ({isDealer ? "Dealer Yard" : "Industry Plant"})
              </h2>

              <p className="mt-0.5 text-xs text-slate-500">
                {isDealer
                  ? "Log scrap purchased or collected into your yard stock"
                  : "Log factory scrap output available for listing and sale"}
              </p>
            </div>
          </div>

          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700">
            {role} ROLE
          </span>
        </div>

        {/* Error */}
        {formError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
            <Info size={16} className="shrink-0" />
            {formError}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col justify-between space-y-5"
        >
          <div className="space-y-4">

            {/* Category */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Scrap Category *
              </label>

              <div className="flex gap-2">
                <select
                  value={formData.categoryId}
                  onChange={handleCategoryChange}
                  disabled={categoriesLoading || availableCategories.length === 0}
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 disabled:bg-slate-100"
                >
                  <option value="">
                    {categoriesLoading
                      ? "Loading categories..."
                      : "Select category"}
                  </option>

                  {availableCategories.map(cat => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={fetchCategories}
                  disabled={categoriesLoading || propCategories.length > 0}
                  title="Retry category loading"
                  className="rounded-xl border border-slate-300 px-3 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  {categoriesLoading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <RefreshCw size={16} />
                  )}
                </button>
              </div>

              {categoryError && (
                <p className="mt-2 text-xs text-rose-600">
                  {categoryError}
                </p>
              )}
            </div>

            {/* Material */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Material Description / Specification *
              </label>

              <input
                type="text"
                placeholder="e.g. MS Steel Heavy Melting Scrap (HMS 1&2)"
                value={formData.material}
                onChange={e => updateField("material", e.target.value)}
                required
                maxLength={500}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-semibold focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Quantity */}
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Quantity *
                </label>

                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="e.g. 25.5"
                  value={formData.weight}
                  onChange={e => updateField("weight", e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Unit
                </label>

                <select
                  value={formData.unit}
                  onChange={e => updateField("unit", e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold"
                >
                  <option value="MT">MT</option>
                  <option value="kg">kg</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Stored quantity: {
                formData.weight && Number(formData.weight) > 0
                  ? (
                      formData.unit === "MT"
                        ? Number(formData.weight) * 1000
                        : Number(formData.weight)
                    ).toLocaleString("en-IN") + " kg"
                  : "—"
              }
            </p>

            {/* Condition and Location */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Material Condition / Grade
                </label>

                <select
                  value={formData.condition}
                  onChange={e => updateField("condition", e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold"
                >
                  <option value="Grade A">Grade A (Premium / Clean)</option>
                  <option value="Grade B">Grade B (Standard)</option>
                  <option value="Grade C">Grade C (Mixed / Unsorted)</option>
                  <option value="Clean">Clean</option>
                  <option value="Sorted">Sorted</option>
                  <option value="Baled">Baled</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Location / Yard Bay
                </label>

                <input
                  type="text"
                  placeholder={
                    isDealer
                      ? "e.g. Yard B - Section 4"
                      : "e.g. Warehouse A - Bay 3"
                  }
                  value={formData.location}
                  onChange={e => updateField("location", e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-semibold"
                />
              </div>
            </div>

            {/* Image */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Scrap Photo (Optional)
              </label>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer rounded-xl border-2 border-dashed border-slate-300 p-4 text-center hover:bg-slate-50"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleImageFileChange}
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                />

                {formData.imageUrl ? (
                  <div className="flex items-center justify-center gap-3">
                    <img
                      src={formData.imageUrl}
                      alt="Scrap preview"
                      className="h-12 w-12 rounded-lg border object-cover"
                    />

                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-600">
                      <CheckCircle2 size={16} />
                      Photo attached
                    </span>

                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleRemoveImage();
                      }}
                      className="text-xs font-semibold text-rose-600"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-slate-500">
                    <ImageIcon size={20} />
                    <span className="text-xs font-medium">
                      Click to upload photo
                    </span>
                    <span className="text-[10px] text-slate-400">
                      PNG, JPG, WEBP up to 5MB
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                categoriesLoading ||
                availableCategories.length === 0
              }
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-xs font-bold text-white shadow-md hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}

              {isSubmitting
                ? "Saving..."
                : "Save Scrap Inventory"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddScrapModal;
