import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Card, PageHeader, Spinner } from '../ui';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { toast } from '../../store/toastStore';
import {
  KIND_LABEL,
  STATUS_LABEL,
  downloadCsv,
  newCount,
  relativeDate,
  useEnquiries,
  type Enquiry,
  type EnquiryKind,
  type EnquiryStatus,
} from '../enquiries';
import { ADMIN } from '../paths';

type Tab = EnquiryStatus | 'all';
const TABS: Tab[] = ['new', 'contacted', 'closed', 'all'];

export const statusTone = (s: EnquiryStatus) => (s === 'new' ? 'gold' : s === 'contacted' ? 'live' : 'hidden') as 'gold' | 'live' | 'hidden';

export default function EnquiriesPage() {
  const { items, status, error, load } = useEnquiries();
  const [params, setParams] = useSearchParams();
  const [refreshing, setRefreshing] = useState(false);
  const unread = newCount(items);
  // open on "New" when there is something to answer, otherwise show everything
  const tab = (params.get('status') ?? (unread ? 'new' : 'all')) as Tab;
  const kind = (params.get('type') ?? 'all') as EnquiryKind | 'all';
  const q = params.get('q') ?? '';

  const setParam = (k: string, v: string, empty?: string) => {
    const next = new URLSearchParams(params);
    if (v === empty) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { new: 0, contacted: 0, closed: 0, all: items.length };
    for (const e of items) c[e.status]++;
    return c;
  }, [items]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const sDigits = s.replace(/\D/g, '');
    return items.filter(
      (e) =>
        (tab === 'all' || e.status === tab) &&
        (kind === 'all' || e.kind === kind) &&
        (!s ||
          [e.name, e.email, e.city, e.subject, e.message, ...e.materials].join(' ').toLowerCase().includes(s) ||
          (sDigits.length >= 3 && e.phone.replace(/\D/g, '').includes(sDigits))),
    );
  }, [items, tab, kind, q]);

  const refresh = async () => {
    setRefreshing(true);
    const ok = await load();
    setRefreshing(false);
    if (ok) toast('Inbox is up to date', 'success');
    else toast('Could not reach the server. Check your internet connection and try again.', 'error');
  };

  const selectCls = 'border border-line bg-white px-3 py-2.5 text-sm focus:border-gold focus:outline-none';

  return (
    <div>
      <PageHeader
        title="Enquiries"
        subtitle="Messages, quotation requests and visit bookings sent from your website. New enquiries appear here automatically."
        actions={
          <>
            <Button variant="outline" iconLeft="reset" onClick={refresh} disabled={refreshing || status === 'loading'}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
            <Button
              variant="outline"
              iconLeft="download"
              onClick={() => downloadCsv(list)}
              disabled={list.length === 0}
              title="Download the enquiries shown below as a spreadsheet (CSV)"
            >
              Download CSV
            </Button>
          </>
        }
      />

      {status === 'error' ? (
        <div className="space-y-4">
          <Alert>{error}</Alert>
          <Button onClick={load} iconLeft="reset">
            Try again
          </Button>
        </div>
      ) : status !== 'ready' ? (
        <Spinner label="Loading enquiries…" />
      ) : items.length === 0 ? (
        <Card title="No enquiries yet">
          <p className="text-sm text-ink">
            When a customer sends the contact form, asks about a product, requests a quotation, books a showroom visit or sends a design
            from the visualizers, it will appear here with their name, phone number and what they are interested in.
          </p>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap border border-line bg-white" role="tablist" aria-label="Status">
              {TABS.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setParam('status', t)}
                  className={`flex items-center gap-2 px-4 py-2.5 text-sm transition-colors ${tab === t ? 'bg-charcoal text-ivory' : 'text-ink hover:bg-charcoal/5'}`}
                >
                  {t === 'all' ? 'All' : STATUS_LABEL[t]}
                  <span className={`text-xs ${tab === t ? 'text-ivory/70' : 'text-muted'}`}>{counts[t]}</span>
                </button>
              ))}
            </div>
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">Search enquiries</span>
              <Icon name="search" size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setParam('q', e.target.value, '')}
                placeholder="Search name, phone, city, product…"
                className={`${selectCls} w-full pl-9`}
              />
            </label>
            <label>
              <span className="sr-only">Type</span>
              <select value={kind} onChange={(e) => setParam('type', e.target.value, 'all')} className={selectCls}>
                <option value="all">All types</option>
                {(Object.keys(KIND_LABEL) as EnquiryKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {list.length === 0 ? (
            <div className="border border-line bg-white px-6 py-14 text-center text-sm text-muted">
              {tab === 'new' && !q && kind === 'all' ? (
                <>
                  <Icon name="check" size={22} className="mx-auto mb-3 text-gold-dark" />
                  You're all caught up. There are no new enquiries.
                </>
              ) : (
                'No enquiries match these filters.'
              )}
            </div>
          ) : (
            <ul className="divide-y divide-line border border-line bg-white">
              {list.map((e) => (
                <EnquiryRow key={e.id} e={e} />
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">
            Showing {list.length} of {items.length} enquiries.
          </p>
        </>
      )}
    </div>
  );
}

function EnquiryRow({ e }: { e: Enquiry }) {
  const isNew = e.status === 'new';
  const preview = e.message || e.materials.join(', ') || e.subject;
  return (
    <li>
      <Link to={`${ADMIN}/enquiries/${e.id}`} className="flex items-start gap-3 px-4 py-4 transition-colors hover:bg-ivory sm:gap-4 sm:px-5">
        <span
          className={`mt-2 h-2 w-2 shrink-0 rounded-full ${isNew ? 'bg-gold' : 'bg-transparent'}`}
          aria-label={isNew ? 'New' : undefined}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <p className={`truncate text-[15px] ${isNew ? 'font-semibold' : 'font-medium'}`}>{e.name}</p>
            <p className="text-xs text-muted">
              {KIND_LABEL[e.kind]}
              {e.city && ` · ${e.city}`}
            </p>
          </div>
          {e.subject && e.subject !== preview && <p className="mt-0.5 truncate text-sm text-ink">{e.subject}</p>}
          {preview && <p className="mt-0.5 line-clamp-1 text-sm text-muted">{preview}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <time dateTime={e.created_at} className="text-xs whitespace-nowrap text-muted" title={new Date(e.created_at).toLocaleString()}>
            {relativeDate(e.created_at)}
          </time>
          <Badge tone={statusTone(e.status)}>{STATUS_LABEL[e.status]}</Badge>
        </div>
      </Link>
    </li>
  );
}
