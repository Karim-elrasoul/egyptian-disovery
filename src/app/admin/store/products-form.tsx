"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AdminPhotoManager, type ManagedPhoto } from "@/components/admin-photo-manager";

type Row = {
  product_id: string;
  variant_id: string | null;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  category: string | null;
  brand: string | null;
  image_url: string | null;
  product_status: string;
  sku: string | null;
  label_en: string | null;
  label_ar: string | null;
  attributes: Record<string, string> | null;
  price_piasters: string | number | null;
  stock_quantity: number | null;
  reserved_quantity: number | null;
  variant_active: boolean | null;
};

type Settings = {
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  delivery_fee_piasters: string | number;
};

function egp(value: string | number | null) {
  if (value == null) return "0.00";
  const p = BigInt(String(value));
  return `${p / 100n}.${String(p % 100n).padStart(2, "0")}`;
}

export function StoreProductsForm({
  rows,
  settings,
  photosByProduct,
  initialHomepageProductIds,
}: {
  rows: Row[];
  settings: Settings;
  photosByProduct: Record<string, ManagedPhoto[]>;
  initialHomepageProductIds: string[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"products" | "homepage" | "settings">("products");
  const [homepageProductIds, setHomepageProductIds] = useState(initialHomepageProductIds);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const price = String(form.get("price") ?? "");
    if (!/^\d+(?:\.\d{1,2})?$/.test(price)) {
      setError("Enter a valid EGP price, such as 250.00.");
      setBusy(false);
      return;
    }
    const [pounds, fraction = ""] = price.split(".");
    const minor = (BigInt(pounds) * 100n + BigInt(fraction.padEnd(2, "0"))).toString();
    try {
      const { error: saveError } = await createClient().rpc("admin_save_store_product", {
        p_product_id: selected?.product_id ?? null,
        p_slug: String(form.get("slug")),
        p_name_en: String(form.get("name_en")),
        p_name_ar: String(form.get("name_ar")),
        p_description_en: String(form.get("description_en")),
        p_description_ar: String(form.get("description_ar")),
        p_category: String(form.get("category")),
        p_brand: String(form.get("brand")),
        p_image_url: String(form.get("image_url")),
        p_status: String(form.get("status")),
        p_variant_id: selected?.variant_id ?? null,
        p_sku: String(form.get("sku")),
        p_label_en: String(form.get("label_en")),
        p_label_ar: String(form.get("label_ar")),
        p_attributes: {},
        p_price_piasters: minor,
        p_stock_quantity: Number(form.get("stock")),
        p_reason: String(form.get("reason")),
      });
      if (saveError) throw saveError;
      setSelected(null);
      router.refresh();
    } catch {
      setError("Product could not be saved. Check the slug, price, SKU, reserved stock and admin session.");
    } finally {
      setBusy(false);
    }
  }

  async function saveHomepageProducts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    try {
      const { error: saveError } = await createClient().rpc("admin_save_homepage_store_products", {
        p_product_ids: homepageProductIds,
        p_reason: reason,
      });
      if (saveError) throw saveError;
      router.refresh();
    } catch {
      setError("Homepage product choices could not be saved. Check the homepage products migration and admin session.");
    } finally {
      setBusy(false);
    }
  }

  async function removeProduct(row: Row) {
    if (!window.confirm(`Remove “${row.name_en}” from the public store? Existing order history will be kept.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const client = createClient();
      const { error: archiveError } = await client.rpc("admin_archive_store_product", {
        p_product_id: row.product_id,
        p_reason: "Removed from the public store by an administrator",
      });
      if (archiveError) throw archiveError;
      setHomepageProductIds((current) => current.filter((id) => id !== row.product_id));
      setSelected((current) => current?.product_id === row.product_id ? null : current);
      const { error: homepageError } = await client.rpc("admin_save_homepage_store_products", {
        p_product_ids: homepageProductIds.filter((id) => id !== row.product_id),
        p_reason: "Removed an archived product from the homepage carousel",
      });
      setNotice(homepageError
        ? "Product removed from the store. Refresh homepage product choices if it was featured."
        : "Product removed from the store. Existing order history is preserved.");
      router.refresh();
    } catch {
      setError("Product could not be removed. Check the administrator session and try again.");
    } finally {
      setBusy(false);
    }
  }

  function moveHomepageProduct(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= homepageProductIds.length) return;
    setHomepageProductIds((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  const publishedProducts = [...new Map(rows.filter((row) => row.product_status === "published").map((row) => [row.product_id, row])).values()];

  return (
    <>
      <div className="admin-quick-links">
        <button className="secondary-button" type="button" onClick={() => setTab("products")}>Products and inventory</button>
        <button className="secondary-button" type="button" onClick={() => setTab("homepage")}>Homepage products</button>
        <button className="secondary-button" type="button" onClick={() => setTab("settings")}>Pickup and delivery</button>
      </div>
      {tab === "products" ? (
        <>
          <section className="admin-panel">
            <div className="section-mark">PRODUCTS AND VARIANTS</div>
            <div className="admin-list">
              {rows.map((row) => (
                <article className="booking-admin-card" key={row.variant_id ?? row.product_id}>
                  <div className="booking-admin-heading">
                    <div><h2>{row.name_en}</h2><span>{row.slug} · {row.product_status}{row.sku ? ` · ${row.sku}` : " · No variant"}</span></div>
                    <b>{row.price_piasters == null ? "" : `${egp(row.price_piasters)} EGP`}</b>
                  </div>
                  <div className="booking-admin-meta"><span>Stock: {row.stock_quantity ?? "—"}</span><span>Reserved: {row.reserved_quantity ?? "—"}</span><span>Category: {row.category ?? "—"}</span></div>
                  <div className="admin-product-actions">
                    <button className="auth-link" type="button" onClick={() => setSelected(row)}>Edit product and stock</button>
                    <button className="auth-link" type="button" onClick={() => setSelected(row)}>Manage photos ({photosByProduct[row.product_id]?.length ?? 0})</button>
                    {row.product_status !== "archived" && <button className="auth-link admin-product-remove" type="button" disabled={busy} onClick={() => void removeProduct(row)}>Remove from store</button>}
                  </div>
                </article>
              ))}
            </div>
            {rows.length === 0 && <p className="empty-account">No products yet. Add only real, approved agency items.</p>}
          </section>
          {notice && <p className="announcement-success" role="status">{notice}</p>}
          {error && <p className="auth-error" role="alert">{error}</p>}

          <section className="admin-panel">
            <div className="section-mark">{selected ? "EDIT PRODUCT AND INVENTORY" : "ADD A PRODUCT"}</div>
            <p>Stock adjustments are recorded in the inventory history. Keep products in draft until the agency confirms descriptions, prices, and images.</p>
            <form className="cms-form" onSubmit={save} key={selected?.variant_id ?? selected?.product_id ?? "new"}>
              <div className="cms-grid">
                <label>URL slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" defaultValue={selected?.slug ?? ""} /></label>
                <label>Category<input name="category" defaultValue={selected?.category ?? ""} /></label>
                <label>English name<input name="name_en" required defaultValue={selected?.name_en ?? ""} /></label>
                <label dir="rtl">الاسم بالعربية<input name="name_ar" required defaultValue={selected?.name_ar ?? ""} /></label>
                <label>English description<textarea name="description_en" rows={3} defaultValue={selected?.description_en ?? ""} /></label>
                <label dir="rtl">الوصف بالعربية<textarea name="description_ar" rows={3} defaultValue={selected?.description_ar ?? ""} /></label>
                <label>Brand<input name="brand" defaultValue={selected?.brand ?? ""} /></label>
                <label>Primary image URL (optional)<input type="url" name="image_url" defaultValue={selected?.image_url ?? ""} /></label>
                <label>Variant SKU<input name="sku" required defaultValue={selected?.sku ?? ""} /></label>
                <label>Variant label (English)<input name="label_en" defaultValue={selected?.label_en ?? "Standard"} /></label>
                <label dir="rtl">الخيار بالعربية<input name="label_ar" defaultValue={selected?.label_ar ?? "أساسي"} /></label>
                <label>Price (EGP)<input name="price" inputMode="decimal" required defaultValue={egp(selected?.price_piasters ?? null)} /></label>
                <label>Stock quantity<input name="stock" type="number" min={selected?.reserved_quantity ?? 0} required defaultValue={selected?.stock_quantity ?? 0} /></label>
                <label>Listing status<select name="status" defaultValue={selected?.product_status ?? "draft"}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
              </div>
              <label>Reason for this change<input name="reason" required minLength={3} /></label>
              <div className="cms-actions">
                <button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save product"}<span>↗</span></button>
                {selected && <button type="button" className="secondary-button" onClick={() => setSelected(null)}>Cancel edit</button>}
              </div>
              {error && <p className="auth-error" role="alert">{error}</p>}
            </form>
            {selected && (
              <AdminPhotoManager
                kind="product"
                entityId={selected.product_id}
                initialPhotos={photosByProduct[selected.product_id] ?? []}
              />
            )}
          </section>
        </>
      ) : tab === "homepage" ? (
        <section className="admin-panel">
          <div className="section-mark">HOMEPAGE STORE CAROUSEL</div>
          <h2>Choose up to four published products</h2>
          <p>These are real products from the outdoor store. Their current photos, descriptions, availability and prices are shown on the homepage. Use the arrows to set their order.</p>
          {publishedProducts.length === 0 ? <p className="empty-account">Publish a store product first, then it can be featured here.</p> : (
            <form className="cms-form" onSubmit={saveHomepageProducts}>
              <div className="trip-product-options">
                {publishedProducts.map((product) => (
                  <label className="trip-product-option" key={product.product_id}>
                    <input
                      type="checkbox"
                      checked={homepageProductIds.includes(product.product_id)}
                      disabled={!homepageProductIds.includes(product.product_id) && homepageProductIds.length >= 4}
                      onChange={(event) => setHomepageProductIds((current) => event.target.checked ? [...current, product.product_id] : current.filter((id) => id !== product.product_id))}
                    />
                    <span><b>{product.name_en}</b><small>{product.name_ar}{product.category ? ` · ${product.category}` : ""}</small></span>
                  </label>
                ))}
              </div>
              {homepageProductIds.length > 0 && <ol className="trip-recommendation-order">{homepageProductIds.map((productId, index) => {
                const product = publishedProducts.find((item) => item.product_id === productId);
                return product ? <li key={productId}><span>{product.name_en}</span><div><button type="button" aria-label={`Move ${product.name_en} up`} disabled={index === 0} onClick={() => moveHomepageProduct(index, -1)}>↑</button><button type="button" aria-label={`Move ${product.name_en} down`} disabled={index === homepageProductIds.length - 1} onClick={() => moveHomepageProduct(index, 1)}>↓</button></div></li> : null;
              })}</ol>}
              <label>Reason for this change<input name="reason" required minLength={3} /></label>
              <button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save homepage products"}<span>↗</span></button>
              {error && <p className="auth-error" role="alert">{error}</p>}
            </form>
          )}
        </section>
      ) : <StoreSettings initial={settings} />}
    </>
  );
}

function StoreSettings({ initial }: { initial: Settings }) {
  const router = useRouter();
  const [pickup, setPickup] = useState(initial.pickup_enabled);
  const [delivery, setDelivery] = useState(initial.delivery_enabled);
  const [fee, setFee] = useState(egp(initial.delivery_fee_piasters));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    if (!/^\d+(?:\.\d{1,2})?$/.test(fee)) {
      setError("Enter a valid delivery fee in EGP.");
      setBusy(false);
      return;
    }
    const [pounds, fraction = ""] = fee.split(".");
    const piasters = (BigInt(pounds) * 100n + BigInt(fraction.padEnd(2, "0"))).toString();
    const reason = String(new FormData(event.currentTarget).get("reason"));
    const { error: saveError } = await createClient().rpc("admin_save_store_settings", {
      p_pickup_enabled: pickup,
      p_delivery_enabled: delivery,
      p_delivery_fee_piasters: piasters,
      p_reason: reason,
    });
    if (saveError) setError("Settings could not be saved. Check the fee and admin session.");
    else router.refresh();
    setBusy(false);
  }

  return (
    <section className="admin-panel">
      <div className="section-mark">FULFILMENT SETTINGS</div>
      <p>Set fulfilment options here, then configure area-specific delivery fees below. Cash may be collected at trip pickup or delivery.</p>
      <form className="cms-form" onSubmit={save}>
        <label className="check-row"><input type="checkbox" checked={pickup} onChange={(event) => setPickup(event.target.checked)} /> Trip pickup enabled</label>
        <label className="check-row"><input type="checkbox" checked={delivery} onChange={(event) => setDelivery(event.target.checked)} /> Delivery enabled</label>
        <label>Fallback delivery fee (EGP)<input inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} /></label>
        <label>Reason for this configuration<input name="reason" required minLength={3} /></label>
        <button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save fulfilment settings"}<span>↗</span></button>
        {error && <p className="auth-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
