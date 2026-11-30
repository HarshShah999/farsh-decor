import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Badge, Card, ConfirmDialog, Spinner, useUnsavedWarning } from '../ui';
import { Button, buttonClass } from '../../components/ui/Button';
import { Icon, WhatsAppGlyph } from '../../components/ui/Icon';
import { toast } from '../../store/toastStore';
import {
  CHANNEL_LABEL,
  KIND_LABEL,
  STATUS_LABEL,
  customerMailUrl,
  customerWhatsAppUrl,
  fullDate,
  safeWebUrl,
  telUrl,
  useEnquiries,
  type Enquiry,
  type EnquiryStatus,
} from '../enquiries';
import { statusTone } from './EnquiriesPage';
import { ADMIN } from '../paths';

const STATUSES: { value: EnquiryStatus; hint: string }[] = [
  { value: 'new', hint: 'Not answered yet' },
  { value: 'contacted', hint: 'You have replied; follow-up open' },
  { value: 'closed', hint: 'Done: sold, visited or not going ahead' },
];

export default function EnquiryPage() {
  const { id } = useParams();
  const { items, status, error, load } = useEnquiries();
  const e = items.find((x) => x.id === id);

  if (status === 'error') return <Alert>{error}</Alert>;
  if (status !== 'ready') return <Spinner label="Loading enquiry…" />;
  if (!e)
    return (
      <div className="space-y-4">
        <BackLink />
        <Alert tone="info">This enquiry could not be found. It may have been deleted.</Alert>
        <Button variant="outline" iconLeft="reset" onClick={load}>
          Refresh
        </Button>
      </div>
    );
  // key: reset local note state when moving to another enquiry
  return <EnquiryDetail key={e.id} e={e} />;
}

function BackLink() {
  return (
    <Link to={`${ADMIN}/enquiries`} className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-charcoal">
      <Icon name="arrowLeft" size={16} /> All enquiries
    </Link>
  );
}

function EnquiryDetail({ e }: { e: Enquiry }) {
  const { update, remove } = useEnquiries();
  const navigate = useNavigate();
  const [note, setNote] = useState(e.admin_note);
  const [savingNote, setSavingNote] = useState(false);
  const [busyStatus, setBusyStatus] = useState<EnquiryStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const noteDirty = note !== e.admin_note;
  useUnsavedWarning(noteDirty);

  const setStatus = async (s: EnquiryStatus, quiet = false) => {
    if (s === e.status) return;
    setBusyStatus(s);
    try {
      await update(e.id, { status: s });
      toast(quiet ? 'Marked as contacted' : `Marked as ${STATUS_LABEL[s].toLowerCase()}`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update', 'error');
    } finally {
      setBusyStatus(null);
    }
  };

  /** Reaching out from here counts as contacting the customer. */
  const onReachOut = () => {
    if (e.status === 'new') setStatus('contacted', true);
  };

  const saveNote = async () => {
    setSavingNote(true);
    try {
      await update(e.id, { admin_note: note.trim() });
      setNote(note.trim());
      toast('Note saved', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save the note', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const doDelete = async () => {
    setDeleting(true);
    try {
      await remove([e.id]);
      toast(`Enquiry from ${e.name} deleted`, 'success');
      navigate(`${ADMIN}/enquiries`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete', 'error');
      setDeleting(false);
    }
  };

  const details = Object.entries(e.meta).filter(([, v]) => v);
  const designLink = safeWebUrl(e.meta['Design link']);
  const pageLink = safeWebUrl(e.page);

  return (
    <div>
      <div className="mb-6">
        <BackLink />
      </div>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(e.status)}>{STATUS_LABEL[e.status]}</Badge>
            <span className="text-xs font-semibold tracking-[0.16em] text-gold-dark uppercase">{KIND_LABEL[e.kind]}</span>
          </div>
          <h1 className="text-4xl leading-tight break-words sm:text-5xl">{e.name}</h1>
          <p className="mt-2 text-sm text-muted">Received {fullDate(e.created_at)}</p>
        </div>
      </header>

      {/* phones: customer + reply buttons first; desktop: message left, customer right */}
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[1.6fr_1fr] lg:items-start">
        <div className="order-2 space-y-8 lg:order-none">
          <Card title="Message">
            {e.subject && (
              <p className="text-sm">
                <span className="text-muted">About: </span>
                <span className="font-semibold">{e.subject}</span>
              </p>
            )}
            {e.message ? (
              <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink">{e.message}</p>
            ) : (
              <p className="text-sm text-muted italic">The customer did not write a message.</p>
            )}
            {e.materials.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-semibold">Materials</p>
                <ul className="divide-y divide-line border-y border-line text-sm">
                  {e.materials.map((m) => (
                    <li key={m} className="py-2">
                      {m}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {details.length > 0 && (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
                {details.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="min-w-0 break-words">
                      {k === 'Design link' && designLink ? (
                        <a href={designLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold-dark underline">
                          Open the customer's design
                        </a>
                      ) : (
                        v
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>

          <Card title="Internal note" description="Only visible to admins. For example: what you quoted, when they will visit, follow-up date.">
            <label htmlFor="enq-note" className="sr-only">
              Internal note
            </label>
            <textarea
              id="enq-note"
              rows={4}
              maxLength={5000}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              placeholder="Add a note…"
              className="w-full resize-y border border-line bg-white px-3.5 py-2.5 text-[15px] placeholder:text-taupe focus:border-gold focus:outline-none"
            />
            <div className="flex items-center gap-3">
              <Button onClick={saveNote} disabled={!noteDirty || savingNote} iconLeft="save">
                {savingNote ? 'Saving…' : 'Save note'}
              </Button>
              {noteDirty && <span className="text-xs text-muted">Unsaved changes</span>}
            </div>
          </Card>
        </div>

        <div className="contents lg:block lg:space-y-8">
          <Card title="Customer" className="order-1">
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted">Phone</dt>
                <dd className="text-[15px] font-medium">{e.phone}</dd>
              </div>
              {e.email && (
                <div>
                  <dt className="text-muted">Email</dt>
                  <dd className="text-[15px] font-medium break-all">{e.email}</dd>
                </div>
              )}
              {e.city && (
                <div>
                  <dt className="text-muted">City / area</dt>
                  <dd className="text-[15px] font-medium">{e.city}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted">Sent via</dt>
                <dd>{CHANNEL_LABEL[e.channel]}</dd>
              </div>
            </dl>
            <div className="grid gap-2">
              <a href={customerWhatsAppUrl(e)} target="_blank" rel="noopener noreferrer" onClick={onReachOut} className={buttonClass('whatsapp', 'md', 'w-full')}>
                <WhatsAppGlyph size={16} /> Reply on WhatsApp
              </a>
              <a href={telUrl(e.phone)} onClick={onReachOut} className={buttonClass('primary', 'md', 'w-full')}>
                <Icon name="phone" size={16} /> Call {e.phone}
              </a>
              {e.email && (
                <a href={customerMailUrl(e)} onClick={onReachOut} className={buttonClass('outline', 'md', 'w-full')}>
                  <Icon name="mail" size={16} /> Send email
                </a>
              )}
            </div>
            {e.status === 'new' && <p className="text-xs text-muted">Replying from here marks the enquiry as contacted.</p>}
          </Card>

          <Card title="Status" className="order-3">
            <div className="grid gap-2" role="radiogroup" aria-label="Status">
              {STATUSES.map((s) => {
                const active = e.status === s.value;
                return (
                  <button
                    key={s.value}
                    role="radio"
                    aria-checked={active}
                    disabled={busyStatus !== null}
                    onClick={() => setStatus(s.value)}
                    className={`flex items-center gap-3 border px-4 py-3 text-left transition-colors disabled:opacity-60 ${active ? 'border-charcoal bg-charcoal text-ivory' : 'border-line bg-white hover:border-charcoal/40'}`}
                  >
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${active ? 'border-ivory' : 'border-taupe'}`}>
                      {active && <span className="h-2 w-2 rounded-full bg-ivory" />}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">{STATUS_LABEL[s.value]}</span>
                      <span className={`block text-xs ${active ? 'text-ivory/70' : 'text-muted'}`}>{s.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="order-4 space-y-2 text-xs text-muted">
            {pageLink && (
              <p className="break-all">
                Sent from:{' '}
                <a href={pageLink} target="_blank" rel="noopener noreferrer" className="underline hover:text-charcoal">
                  {new URL(pageLink).pathname}
                </a>
              </p>
            )}
            {designLink && <p>The design link opens the customer's 3D room exactly as they left it.</p>}
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 pt-2 font-semibold text-red-700 hover:text-red-800">
              <Icon name="trash" size={14} /> Delete enquiry
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this enquiry?"
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={doDelete}
        onClose={() => setConfirmDelete(false)}
      >
        <p>
          The enquiry from <strong>{e.name}</strong> will be removed permanently. If you might need it later, mark it as closed instead.
        </p>
      </ConfirmDialog>
    </div>
  );
}
