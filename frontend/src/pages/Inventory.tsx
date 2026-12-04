import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { ContentAreaBackdrop } from '../components/ContentAreaBackdrop'
import { api, formatMoney, formatQty } from '../api'
import type { ProductOut, ProductUpdatePayload } from '../types'
import { normalizeText, REQUIRED_TEXT_PATTERN, REQUIRED_TEXT_TITLE } from '../validation'

function InventoryMetricIcon({ name }: { name: 'stock' | 'slow' | 'velocity' }) {
  const shared = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'h-[18px] w-[18px]',
    'aria-hidden': true as const,
  }
  return (
    <span className="cp-inventory-metric-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" aria-hidden="true">
      <svg {...shared}>
        {name === 'stock' && <><rect x="3.5" y="6" width="17" height="14" rx="2.5"/><path d="M3.5 10h17M7.5 15h3m3-9V4.5h5V6"/><circle cx="16.5" cy="15" r="1.5"/></>}
        {name === 'slow' && <><path d="m11 3 8 4.5v6.2M11 3 3 7.5v9L11 21l4.3-2.4"/><path d="m3.5 7.8 7.5 4 7.2-3.8M11 12v8.5"/><circle cx="18" cy="17" r="3.3"/><path d="m20.4 19.4 1.7 1.7"/></>}
        {name === 'velocity' && <><path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 14 4-4M7 18h10"/><path d="M12 4v2m7 1-1.4 1.4M5 7l1.4 1.4"/></>}
      </svg>
    </span>
  )
}

function RecordActionIcon({ name }: { name: 'edit' | 'delete' }) {
  return name === 'edit'
    ? <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="m12.9 3.1 4 4M3 17l3.8-.8L16 7a1.8 1.8 0 0 0-2.6-2.6l-9.2 9.2L3 17Z"/></svg>
    : <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M3.5 5.5h13m-11.5 0 .8 11h7.4l.8-11M7.5 5.5V3.7h5v1.8m-4 3v5m3-5v5"/></svg>
}

export function InventoryPage() {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [kind, setKind] = useState<'goods' | 'service'>('goods')
  const [unit, setUnit] = useState('')
  const [salePrice, setSalePrice] = useState('')
  const [avgCost, setAvgCost] = useState('')
  const [reorderLevel, setReorderLevel] = useState('')

  const [stockProdId, setStockProdId] = useState('')
  const [openingQty, setOpeningQty] = useState('')
  const [openingCost, setOpeningCost] = useState('')
  const [editingProduct, setEditingProduct] = useState<ProductOut | null>(null)
  const [editProductForm, setEditProductForm] = useState<ProductUpdatePayload | null>(null)
  const [deletingProduct, setDeletingProduct] = useState<ProductOut | null>(null)
  const [productFeedback, setProductFeedback] = useState('')

  useEffect(() => {
    const focusProductForm = () => {
      const action = new URLSearchParams(window.location.hash.split('?')[1]).get('action')
      if (action === 'add-product') {
        window.requestAnimationFrame(() => document.querySelector('#inventory-add-product')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      }
    }
    focusProductForm()
    window.addEventListener('hashchange', focusProductForm)
    return () => window.removeEventListener('hashchange', focusProductForm)
  }, [])

  const invQuery = useQuery({
    queryKey: ['inventory'],
    queryFn: api.getInventory,
  })
  const productsQuery = useQuery({ queryKey: ['products'], queryFn: api.listProducts })

  const createProductMutation = useMutation({
    mutationFn: () =>
      api.createProduct({
        name: normalizeText(name),
        sku: normalizeText(sku),
        kind,
        unit: normalizeText(unit),
        track_inventory: kind === 'goods',
        reorder_level: reorderLevel,
        sale_price: salePrice,
        avg_cost: avgCost,
      }),
    onSuccess: () => {
      setName('')
      setSku('')
      setProductFeedback('Product added successfully.')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const editProductMutation = useMutation({
    mutationFn: ({ productId, payload }: { productId: string; payload: ProductUpdatePayload }) => api.updateProduct(productId, payload),
    onSuccess: () => {
      setEditingProduct(null)
      setEditProductForm(null)
      setProductFeedback('Product details updated.')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const deleteProductMutation = useMutation({
    mutationFn: (product: ProductOut) => api.deleteProduct(product.id),
    onSuccess: () => {
      setDeletingProduct(null)
      setProductFeedback('Product deleted.')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
  })

  const openProductEditor = (product: ProductOut) => {
    setProductFeedback('')
    setEditingProduct(product)
    setEditProductForm({
      name: product.name,
      sku: product.sku,
      kind: product.kind,
      unit: product.unit,
      track_inventory: product.track_inventory,
      reorder_level: product.reorder_level,
      sale_price: product.sale_price,
      avg_cost: product.avg_cost,
      expiry_date: product.expiry_date,
    })
    editProductMutation.reset()
  }

  const closeProductEditor = () => {
    setEditingProduct(null)
    setEditProductForm(null)
    editProductMutation.reset()
  }

  const openingStockMutation = useMutation({
    mutationFn: () =>
      api.setOpeningStock({
        product_id: stockProdId,
        qty: openingQty,
        unit_cost: openingCost,
        date: new Date().toISOString().slice(0, 10),
      }),
    onSuccess: () => {
      setStockProdId('')
      setOpeningQty('')
      setOpeningCost('')
      void queryClient.invalidateQueries()
    },
  })

  const inv = invQuery.data
  const productById = new Map((productsQuery.data ?? []).map((product) => [product.id, product]))

  return (
    <div className="space-y-6 cp-enter">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Inventory</h1>
        <p className="text-sm text-slate-500">
          Stock valuation, sales velocity, days of stock, and capital tied up in slow items.
        </p>
      </div>
      {productFeedback && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">{productFeedback}</p>}

      {inv && (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="cp-inventory-metric-card glass-panel rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-500">Total stock value</p>
              <InventoryMetricIcon name="stock" />
            </div>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-slate-900">
              {formatMoney(inv.total_stock_value, inv.currency)}
            </p>
          </div>
          <div className="cp-inventory-metric-card glass-panel rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-500">Slow-Moving Stock Value</p>
              <InventoryMetricIcon name="slow" />
            </div>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-amber-700">
              {formatMoney(inv.slow_stock_value_flagged, inv.currency)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {Number(inv.slow_stock_pct_of_inventory).toFixed(1)}% of inventory
            </p>
          </div>
          <div className="cp-inventory-metric-card glass-panel rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-500">Velocity window / threshold</p>
              <InventoryMetricIcon name="velocity" />
            </div>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#0d7480]">
              {inv.velocity_window_days}d / ≥ {inv.slow_stock_days_threshold}d
            </p>
            <p className="text-xs text-slate-500 mt-0.5">As of {inv.as_of}</p>
          </div>
        </section>
      )}

      {/* Add Product + Opening Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section id="inventory-add-product" className="lg:col-span-7 glass-panel rounded-3xl p-6">
          <h2 className="text-base font-semibold text-slate-900">Add product</h2>
          <p className="mt-0.5 text-xs text-slate-500">Set your selling price.</p>
          <form
            className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3"
            onInput={() => { createProductMutation.reset(); setProductFeedback('') }}
            onSubmit={(e) => {
              e.preventDefault()
              createProductMutation.mutate()
            }}
          >
            <input
              type="text"
              required
              pattern={REQUIRED_TEXT_PATTERN}
              title={REQUIRED_TEXT_TITLE}
              placeholder="Product name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="cp-input rounded-xl px-3 py-2 text-sm col-span-2 sm:col-span-2"
            />
            <input
              type="text"
              required
              pattern={REQUIRED_TEXT_PATTERN}
              title={REQUIRED_TEXT_TITLE}
              placeholder="SKU"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="cp-input rounded-xl px-3 py-2 text-sm"
            />
            <select
              aria-label="Product category"
              value={kind}
              onChange={(e) => setKind(e.target.value as 'goods' | 'service')}
              className="cp-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="goods">Goods</option>
              <option value="service">Service</option>
            </select>
            <label className="block text-xs">
              <span className="mb-1 block text-[11px] font-medium text-slate-500">
                Unit type (e.g., pcs, kg)
              </span>
              <input
                type="text"
                required
                pattern={REQUIRED_TEXT_PATTERN}
                title={REQUIRED_TEXT_TITLE}
                placeholder="Unit type (e.g., pcs, kg)"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="cp-input w-full rounded-xl px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-[11px] font-medium text-slate-500">
                Customer selling price
              </span>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                placeholder="Customer selling price"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                className="cp-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-[11px] font-medium text-slate-500">
                Default supplier cost
              </span>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                placeholder="Default supplier cost"
                value={avgCost}
                onChange={(e) => setAvgCost(e.target.value)}
                className="cp-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block text-[11px] font-medium text-slate-500">
                Low-Stock Alert Limit
              </span>
              <input
                type="number"
                required
                min="0"
                step="1"
                placeholder="Low-Stock Alert Limit"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="cp-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <div className="col-span-2 sm:col-span-1 flex items-end">
              <button
                type="submit"
                disabled={createProductMutation.isPending}
                className="cp-btn w-full rounded-xl bg-[#0d7480] text-white text-sm font-medium py-2 hover:bg-[#0a5c66]"
              >
                Add product
              </button>
            </div>
          </form>
          {createProductMutation.isError && (
            <p role="alert" className="mt-2 text-xs text-red-700">{createProductMutation.error.message}</p>
          )}
        </section>

        <section className="lg:col-span-5 glass-panel rounded-3xl p-6">
          <h2 className="text-base font-semibold text-slate-900">Add Starting Stock</h2>
          <p className="mt-0.5 text-xs text-slate-500">Enter stock &amp; supplier cost.</p>
          <form
            className="mt-4 space-y-3"
            onInput={() => openingStockMutation.reset()}
            onSubmit={(e) => {
              e.preventDefault()
              openingStockMutation.mutate()
            }}
          >
            <select
              required
              value={stockProdId}
              onChange={(e) => setStockProdId(e.target.value)}
              className="cp-input w-full rounded-xl px-3 py-2 text-sm"
            >
              <option value="">Select product...</option>
              {inv?.items.map((item) => (
                <option key={item.product_id} value={item.product_id}>
                  {item.name} ({item.sku})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="mb-1 block text-[11px] font-medium text-slate-500">
                  Quantity on hand
                </span>
                <input
                  type="number"
                  required
                  min="0.0001"
                  step="any"
                  placeholder="Quantity on hand"
                  value={openingQty}
                  onChange={(e) => setOpeningQty(e.target.value)}
                  className="cp-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block text-[11px] font-medium text-slate-500">
                  Supplier purchase cost (per unit)
                </span>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  placeholder="Supplier purchase cost (per unit)"
                  value={openingCost}
                  onChange={(e) => setOpeningCost(e.target.value)}
                  className="cp-input w-full rounded-xl px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={openingStockMutation.isPending}
              className="cp-btn w-full rounded-xl bg-[#13252f] text-white text-sm font-medium py-2"
            >
              Add to Inventory
            </button>
          </form>
          {openingStockMutation.isError && <p role="alert" className="mt-2 text-xs text-red-700">{openingStockMutation.error.message}</p>}
          {openingStockMutation.isSuccess && <p role="status" className="mt-2 text-xs text-emerald-700">Opening stock recorded successfully.</p>}
        </section>
      </div>

      {/* Inventory Table */}
      <section className="cp-inventory-products-panel glass-panel rounded-3xl p-6">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-900/10 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2.5 pr-4">Product / SKU</th>
                <th className="py-2.5 pr-4 text-right">Qty on hand</th>
                <th className="py-2.5 pr-4 text-right">Avg. supplier cost</th>
                <th className="py-2.5 pr-4 text-right">Total value</th>
                <th className="py-2.5 pr-4 text-right">Avg. daily sales</th>
                <th className="py-2.5 pr-4 text-right">Est. days left</th>
                <th className="py-2.5 text-right">Status</th>
                <th className="py-2.5 pl-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/8">
              {inv?.items.map((item) => (
                <tr key={item.product_id} className="hover:bg-white/40">
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500">{item.sku}</p>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {formatQty(item.on_hand_qty)} {item.unit}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums text-slate-600">
                    {formatMoney(item.avg_cost, inv.currency)}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums font-medium">
                    {formatMoney(item.stock_value, inv.currency)}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums text-slate-600">
                    {formatQty(item.daily_velocity)}/d
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {item.days_of_stock ? `${formatQty(item.days_of_stock)}d` : 'No sales'}
                  </td>
                  <td className="py-3 text-right space-x-1">
                    {item.slow_stock && (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800 border border-amber-500/30">
                        Slow capital
                      </span>
                    )}
                    {item.low_stock && (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-700 border border-red-500/30">
                        Low stock
                      </span>
                    )}
                    {!item.slow_stock && !item.low_stock && (
                      <span className="cp-inventory-healthy inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-800">
                        Healthy
                      </span>
                    )}
                  </td>
                  <td className="py-3 pl-4 text-right whitespace-nowrap">
                    {productById.get(item.product_id) ? (
                      <div className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => openProductEditor(productById.get(item.product_id)!)} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#0d7480] hover:bg-emerald-500/10" aria-label={`Edit ${item.name}`} title="Edit product">
                          <RecordActionIcon name="edit" /><span>Edit</span>
                        </button>
                        <button type="button" onClick={() => { setProductFeedback(''); setDeletingProduct(productById.get(item.product_id)!); deleteProductMutation.reset() }} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-500/10" aria-label={`Delete ${item.name}`} title="Delete product">
                          <RecordActionIcon name="delete" /><span>Delete</span>
                        </button>
                      </div>
                    ) : <span className="text-xs text-slate-500">{productsQuery.isLoading ? 'Loading…' : 'Unavailable'}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {productsQuery.data?.some((product) => !inv?.items.some((item) => item.product_id === product.id)) && (
        <section className="glass-panel rounded-3xl p-6">
          <h2 className="text-base font-semibold text-slate-900">Other product records</h2>
          <p className="mt-1 text-xs text-slate-500">Services and products that are not currently tracked in stock.</p>
          <ul className="mt-3 divide-y divide-slate-900/8">
            {productsQuery.data.filter((product) => !inv?.items.some((item) => item.product_id === product.id)).map((product) => (
              <li key={product.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{product.name}</p>
                  <p className="text-xs text-slate-500">{product.sku} · {product.kind === 'service' ? 'Service' : 'Untracked goods'}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => openProductEditor(product)} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#0d7480] hover:bg-emerald-500/10" aria-label={`Edit ${product.name}`}><RecordActionIcon name="edit" />Edit</button>
                  <button type="button" onClick={() => { setProductFeedback(''); setDeletingProduct(product); deleteProductMutation.reset() }} className="cp-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-500/10" aria-label={`Delete ${product.name}`}><RecordActionIcon name="delete" />Delete</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editingProduct && editProductForm && <>
        <ContentAreaBackdrop onMouseDown={closeProductEditor} />
        {createPortal(<div className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4">
          <section className="glass-panel pointer-events-auto my-auto max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-3xl p-6" role="dialog" aria-modal="true" aria-labelledby="edit-product-title">
            <h2 id="edit-product-title" className="text-lg font-semibold text-slate-900">Edit product</h2>
            <p className="mt-1 text-xs text-slate-500">Update this product record. Existing sales and stock movements are preserved.</p>
            <form className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2" onInput={() => editProductMutation.reset()} onSubmit={(event) => { event.preventDefault(); if (editProductForm) editProductMutation.mutate({ productId: editingProduct.id, payload: { ...editProductForm, name: normalizeText(editProductForm.name), sku: normalizeText(editProductForm.sku), unit: normalizeText(editProductForm.unit) } }) }}>
              <label className="block text-xs sm:col-span-2"><span className="font-medium text-slate-700">Product name</span><input required pattern={REQUIRED_TEXT_PATTERN} title={REQUIRED_TEXT_TITLE} value={editProductForm.name} onChange={(event) => setEditProductForm({ ...editProductForm, name: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">SKU / product code</span><input required pattern={REQUIRED_TEXT_PATTERN} title={REQUIRED_TEXT_TITLE} value={editProductForm.sku} onChange={(event) => setEditProductForm({ ...editProductForm, sku: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Category</span><select value={editProductForm.kind} onChange={(event) => setEditProductForm({ ...editProductForm, kind: event.target.value as 'goods' | 'service', track_inventory: event.target.value === 'goods' })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm"><option value="goods">Goods</option><option value="service">Service</option></select></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Unit</span><input required pattern={REQUIRED_TEXT_PATTERN} title={REQUIRED_TEXT_TITLE} value={editProductForm.unit} onChange={(event) => setEditProductForm({ ...editProductForm, unit: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Reorder level</span><input type="number" required min="0" step="1" value={editProductForm.reorder_level} onChange={(event) => setEditProductForm({ ...editProductForm, reorder_level: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Sale price</span><input type="number" required min="0" step="0.01" value={editProductForm.sale_price} onChange={(event) => setEditProductForm({ ...editProductForm, sale_price: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Cost price</span><input type="number" required min="0" step="0.01" value={editProductForm.avg_cost} onChange={(event) => setEditProductForm({ ...editProductForm, avg_cost: event.target.value })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm tabular-nums" /></label>
              <label className="block text-xs"><span className="font-medium text-slate-700">Expiry date (optional)</span><input type="date" value={editProductForm.expiry_date ?? ''} onChange={(event) => setEditProductForm({ ...editProductForm, expiry_date: event.target.value || null })} className="cp-input mt-1 w-full rounded-xl px-3 py-2 text-sm" /></label>
              {editProductForm.kind === 'goods' && <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 sm:col-span-2"><input type="checkbox" checked={editProductForm.track_inventory} onChange={(event) => setEditProductForm({ ...editProductForm, track_inventory: event.target.checked })} /> Track inventory</label>}
              {editProductMutation.isError && <p role="alert" className="text-xs text-red-700 sm:col-span-2">{editProductMutation.error.message}</p>}
              <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={closeProductEditor} className="cp-btn rounded-xl px-4 py-2 text-sm text-slate-600">Cancel</button><button type="submit" disabled={editProductMutation.isPending} className="cp-btn rounded-xl bg-[#0d7480] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{editProductMutation.isPending ? 'Saving…' : 'Save product'}</button></div>
            </form>
          </section>
        </div>, document.body)}
      </>}

      {deletingProduct && <>
        <ContentAreaBackdrop onMouseDown={() => { if (!deleteProductMutation.isPending) setDeletingProduct(null) }} />
        {createPortal(<div className="cp-app-shell pointer-events-none fixed inset-0 z-[2000] flex min-h-screen min-h-[100dvh] items-center justify-center overflow-y-auto p-4">
          <section className="glass-panel pointer-events-auto w-full max-w-md rounded-3xl p-6" role="alertdialog" aria-modal="true" aria-labelledby="delete-product-title" aria-describedby="delete-product-description">
            <h2 id="delete-product-title" className="text-lg font-semibold text-slate-900">Delete product?</h2>
            <p id="delete-product-description" className="mt-2 text-sm text-slate-600">Delete <strong>{deletingProduct.name}</strong>? Products with sales, purchases, or stock movement history cannot be deleted.</p>
            {deleteProductMutation.isError && <p role="alert" className="mt-3 text-xs text-red-700">{deleteProductMutation.error.message}</p>}
            <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={deleteProductMutation.isPending} onClick={() => setDeletingProduct(null)} className="cp-btn rounded-xl px-4 py-2 text-sm text-slate-600">Cancel</button><button type="button" disabled={deleteProductMutation.isPending} onClick={() => deleteProductMutation.mutate(deletingProduct)} className="cp-btn rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{deleteProductMutation.isPending ? 'Deleting…' : 'Delete product'}</button></div>
          </section>
        </div>, document.body)}
      </>}
    </div>
  )
}
