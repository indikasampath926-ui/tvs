'use client';

import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { deletePriceListImage, listPriceListImports } from '@/actions/price-lists';
import { Modal } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { priceListImageUrl, type PriceListImport } from '@/lib/price-list';

/** Every price list update (Spare Parts import), newest first (with any reference images saved earlier). */
export function PriceListHistoryModal({ open, onClose, isAdmin }: { open: boolean; onClose: () => void; isAdmin: boolean }) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title="Price list updates" size="max-w-4xl">
      <History isAdmin={isAdmin} />
    </Modal>
  );
}

const STATUS_CLS: Record<string, string> = {
  Done: 'bg-emerald-50 text-emerald-700',
  Incomplete: 'bg-amber-50 text-amber-700',
  'In progress': 'bg-slate-100 text-slate-600',
};

function History({ isAdmin }: { isAdmin: boolean }) {
  const [list, setList] = useState<PriceListImport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setList(await listPriceListImports());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the price list updates.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (imageId: number, name: string) => {
    if (!confirm(`Remove the reference image "${name}"? The price list update itself stays.`)) return;
    const res = await deletePriceListImage(imageId);
    if (res.ok) toast(res.message);
    else toast(res.error, 'error');
    void load();
  };

  if (error) return <p className="p-6 text-sm text-rose-700">{error}</p>;
  if (!list) return <p className="p-6 text-sm text-slate-500">Loading…</p>;
  if (!list.length)
    return <p className="p-6 text-sm text-slate-500">No price list updates yet. Each CSV / Excel import is listed here.</p>;

  return (
    <div className="max-h-[70vh] space-y-3 overflow-y-auto p-6">
      {list.map((r) => (
        <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-slate-800">
                #{r.id} · {r.fileName}{' '}
                <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_CLS[r.status] ?? STATUS_CLS['In progress']}`}>
                  {r.status === 'In progress' ? 'Not finished' : r.status}
                </span>
              </p>
              <p className="text-slate-500">
                {r.importedAt.slice(0, 16)} · by {r.importedBy} · {r.added.toLocaleString()} added, {r.updated.toLocaleString()} updated
                {r.columns ? ` · columns: ${r.columns}` : ''}
              </p>
              {r.note && <p className="mt-0.5 text-slate-700">{r.note}</p>}
            </div>
          </div>
          {r.images.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {r.images.map((g) => (
                <figure key={g.id} className="relative w-36 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                  <a href={priceListImageUrl(g.id)} target="_blank" rel="noreferrer" title="Open full size">
                    <img src={priceListImageUrl(g.id)} alt={g.fileName} loading="lazy" className="h-24 w-full object-cover object-top" />
                  </a>
                  <figcaption className="truncate px-1.5 py-0.5 text-[10px] text-slate-500" title={g.fileName}>
                    {g.fileName}
                  </figcaption>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void remove(g.id, g.fileName)}
                      className="absolute top-1 right-1 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:text-rose-600"
                      title="Remove image"
                      aria-label={`Remove ${g.fileName}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </figure>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
