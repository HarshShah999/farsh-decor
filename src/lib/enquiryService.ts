/**
 * Enquiry submission service.
 *
 * Where an enquiry goes, in order:
 *   1. `siteConfig.formEndpoint`, if set (Formspree, a serverless function, a CRM…).
 *   2. Otherwise the `enquiries` table in Supabase, read in the admin panel at
 *      /admin/enquiries. Visitors can only add rows; reading them needs an admin
 *      login (Row Level Security, see supabase/setup.sql).
 *   3. If neither can be reached, LOCAL MODE: the enquiry is kept in this
 *      browser so nothing is lost, and the UI offers WhatsApp / email instead.
 */
import { siteConfig } from '../config/site';

export interface EnquiryPayload {
  kind: 'contact' | 'quotation' | 'design' | 'product' | 'visit';
  /** how the customer is following up: the form only, or the form plus WhatsApp / email */
  channel?: 'form' | 'whatsapp' | 'email';
  name: string;
  phone: string;
  email?: string;
  city?: string;
  subject?: string;
  message: string;
  materials?: string[];
  /** extra labelled details, e.g. { 'Preferred date': '2026-12-04' } */
  meta?: Record<string, string>;
  /** spam trap: a hidden field real visitors never fill in */
  honeypot?: string;
}

export type EnquiryResult = { mode: 'remote' } | { mode: 'local' };

const clip = (v: string | undefined, max: number) => (v ?? '').trim().slice(0, max);

/** Shape the payload to the database columns and their limits. */
function toRow(p: EnquiryPayload) {
  const meta: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.meta ?? {})) if (v && v.trim()) meta[clip(k, 60)] = clip(v, 600);
  return {
    kind: p.kind,
    channel: p.channel ?? 'form',
    name: clip(p.name, 120),
    phone: clip(p.phone, 30),
    email: clip(p.email, 200),
    city: clip(p.city, 120),
    subject: clip(p.subject, 200),
    message: clip(p.message, 5000),
    materials: (p.materials ?? []).slice(0, 30).map((m) => clip(m, 200)),
    meta,
    page: window.location.href.slice(0, 500),
  };
}

class EnquiryRejected extends Error {}

async function sendToSupabase(row: ReturnType<typeof toRow>) {
  const res = await fetch(`${siteConfig.supabaseUrl}/rest/v1/enquiries`, {
    method: 'POST',
    headers: {
      apikey: siteConfig.supabasePublishableKey,
      'Content-Type': 'application/json',
      // visitors may add enquiries but not read them back
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  // our own rate-limit message is written for customers; show it as is
  if (body?.code === 'P0001' && body.message) throw new EnquiryRejected(body.message);
  throw new Error(`Enquiry not saved (status ${res.status})`);
}

function keepLocally(body: object) {
  try {
    const key = 'farsh:enquiries';
    const list = JSON.parse(localStorage.getItem(key) || '[]') as unknown[];
    list.push(body);
    localStorage.setItem(key, JSON.stringify(list.slice(-20)));
  } catch {
    /* ignore storage errors */
  }
}

export async function submitEnquiry(payload: EnquiryPayload): Promise<EnquiryResult> {
  // bots fill every field; quietly accept and drop
  if (payload.honeypot) return { mode: 'remote' };
  const row = toRow(payload);

  if (siteConfig.formEndpoint) {
    const res = await fetch(siteConfig.formEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...row, submittedAt: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error(`The enquiry could not be sent (status ${res.status}). Please try WhatsApp or call us.`);
    return { mode: 'remote' };
  }

  if (siteConfig.supabaseUrl && siteConfig.supabasePublishableKey) {
    try {
      await sendToSupabase(row);
      return { mode: 'remote' };
    } catch (err) {
      if (err instanceof EnquiryRejected) throw err;
      console.warn('[enquiry] Falling back to local mode:', err);
    }
  }

  keepLocally({ ...row, submittedAt: new Date().toISOString() });
  return { mode: 'local' };
}

export function mailtoUrl(subject: string, body: string) {
  return `mailto:${siteConfig.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export const isValidPhone = (v: string) => {
  const digits = v.replace(/\D/g, '').length;
  return /^[+()\-\s\d]{7,20}$/.test(v.trim()) && digits >= 7 && digits <= 15;
};
export const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Hidden spam-trap input. Real visitors never see or fill it. */
export const HONEYPOT_PROPS = {
  name: 'company_website',
  tabIndex: -1,
  autoComplete: 'off',
  'aria-hidden': true,
  className: 'sr-only',
} as const;
