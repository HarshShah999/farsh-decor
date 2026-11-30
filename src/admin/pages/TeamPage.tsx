import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Card, PageHeader, Spinner } from '../ui';
import { Button } from '../../components/ui/Button';
import { friendlyError, supabase } from '../supabase';
import { useAuth } from '../auth';
import { toast } from '../../store/toastStore';
import { relativeDate } from '../enquiries';

interface StaffAccount {
  user_id: string;
  email: string | null;
  full_name: string;
  status: 'active' | 'inactive';
  created_at: string;
}

/**
 * Staff accounts. Anyone with the admin address can create an account, but it
 * stays inactive until an active admin (or the owner, in Supabase) approves it.
 */
export default function TeamPage() {
  const me = useAuth((s) => s.userId);
  const [rows, setRows] = useState<StaffAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('admins')
      .select('user_id, email, full_name, status, created_at')
      .order('created_at', { ascending: false });
    if (error) return setError(friendlyError(error));
    setError(null);
    setRows(data as StaffAccount[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (a: StaffAccount, status: StaffAccount['status']) => {
    setBusyId(a.user_id);
    const { error } = await supabase.from('admins').update({ status }).eq('user_id', a.user_id);
    setBusyId(null);
    if (error) return toast(friendlyError(error), 'error');
    setRows((r) => r?.map((x) => (x.user_id === a.user_id ? { ...x, status } : x)) ?? null);
    toast(status === 'active' ? `${a.full_name || a.email} can now use the dashboard` : `${a.full_name || a.email} no longer has access`, 'success');
  };

  const pending = rows?.filter((r) => r.status === 'inactive').length ?? 0;

  return (
    <div>
      <PageHeader
        title="Team"
        subtitle="People who created an account on the staff sign-in page. New accounts are inactive until you approve them."
      />
      {error ? (
        <Alert>{error}</Alert>
      ) : !rows ? (
        <Spinner label="Loading team…" />
      ) : (
        <div className="space-y-8">
          {pending > 0 && (
            <Alert tone="info">
              {pending === 1 ? '1 account is' : `${pending} accounts are`} waiting for approval. Only approve people you know: an active
              account can change products, read enquiries and approve others.
            </Alert>
          )}
          <ul className="divide-y divide-line border border-line bg-white">
            {rows.map((a) => {
              const isMe = a.user_id === me;
              return (
                <li key={a.user_id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">
                      {a.full_name || a.email}
                      {isMe && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {a.full_name && `${a.email} · `}joined {relativeDate(a.created_at)}
                    </p>
                  </div>
                  <Badge tone={a.status === 'active' ? 'live' : 'gold'}>{a.status === 'active' ? 'Active' : 'Waiting for approval'}</Badge>
                  {!isMe &&
                    (a.status === 'active' ? (
                      <Button size="sm" variant="outline" disabled={busyId === a.user_id} onClick={() => setStatus(a, 'inactive')}>
                        Deactivate
                      </Button>
                    ) : (
                      <Button size="sm" iconLeft="check" disabled={busyId === a.user_id} onClick={() => setStatus(a, 'active')}>
                        Approve
                      </Button>
                    ))}
                </li>
              );
            })}
          </ul>
          <Card title="Good to know">
            <ul className="list-disc space-y-2 pl-5 text-sm text-ink">
              <li>You can't deactivate your own account, so you can't lock yourself out by mistake.</li>
              <li>
                You can also change access in Supabase: <em>Table Editor → admins → status</em> (<code>active</code> or <code>inactive</code>).
              </li>
              <li>
                To remove someone completely, delete their user in Supabase under <em>Authentication → Users</em>.
              </li>
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
