"use client";

import { useState } from "react";

type Variant = {
  id: string;
  label_en: string;
  label_ar: string;
  available: boolean;
};
type CartLine = { variantId: string; quantity: number };
const CART_KEY = "egypt-discovery-store-cart-v1";

export function AddToCart({
  variants,
  ar,
}: {
  variants: Variant[];
  ar: boolean;
}) {
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [message, setMessage] = useState("");

  function add() {
    if (!variantId) return;
    try {
      const current = JSON.parse(
        localStorage.getItem(CART_KEY) ?? "[]"
      ) as CartLine[];
      const existing = current.find((line) => line.variantId === variantId);
      if (existing) existing.quantity = Math.min(99, existing.quantity + 1);
      else current.push({ variantId, quantity: 1 });
      localStorage.setItem(CART_KEY, JSON.stringify(current));
      setMessage(ar ? "أُضيف المنتج إلى السلة." : "Added to your cart.");
    } catch {
      setMessage(
        ar
          ? "تعذر حفظ السلة على هذا الجهاز."
          : "Could not save the cart on this device."
      );
    }
  }

  const selected = variants.find((v) => v.id === variantId);

  return (
    <div className="store-add">
      {variants.length > 1 ? (
        <label>
          {ar ? "الخيار" : "Option"}
          <select
            value={variantId}
            onChange={(e) => setVariantId(e.target.value)}
          >
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {ar ? v.label_ar : v.label_en}
                {v.available ? "" : ar ? " · غير متاح" : " · Sold out"}
              </option>
            ))}
          </select>
        </label>
      ) : selected ? (
        <div className="store-single-option">
          {ar ? selected.label_ar : selected.label_en}
          {selected.available ? "" : ar ? " · غير متاح" : " · Sold out"}
        </div>
      ) : null}
      <button
        className="primary-button"
        type="button"
        disabled={!selected?.available}
        onClick={add}
      >
        {selected?.available
          ? ar
            ? "أضف إلى السلة"
            : "Add to cart"
          : ar
            ? "غير متاح"
            : "Unavailable"}
        <span>{ar ? "↖" : "↗"}</span>
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
