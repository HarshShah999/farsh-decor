/**
 * Enquiries inbox: messages sent from the website's forms (see supabase/setup.sql,
 * table `enquiries`). Only admins can read or change them.
 */
import { create } from 'zustand';
import { friendlyError, supabase } from './supabase';
import { siteConfig } from '../config/site';

export type EnquiryStatus = 'new' | 'contacted' | 'closed';
export type EnquiryKind = 'contact' | 'quotation' | 'design' | 'product' | 'visit';

export interface Enquiry {
  id: string;
  kind: EnquiryKind;
  channel: 'form' | 'whatsapp' | 'email';
  name: string;
  phone: string;
  email: string;
  city: string;
  subject: string;
  message: string;
  materials: string[];
  meta: Record<string, string>;
  page: string;
  status: EnquiryStatus;
  admin_note: string;
  created_at: string;
  updated_at: string;
}

export const KIND_LABEL: Record<EnquiryKind, string> = {
  contact: 'General enquiry',
  quotation: 'Quotation request',
  design: 'Design enquiry',
  product: 'Product enquiry',
  visit: 'Showroom visit',
};

export const STATUS_LABEL: Record<EnquiryStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  closed: 'Closed',
};

export const CHANNEL_LABEL: Record<Enquiry['channel'], string> = {
  form: 'Website form',
  whatsapp: 'Form + WhatsApp',
  email: 'Form + email',
};

/** How many of the most recent enquiries the panel loads. */
const LIMIT = 1000;

interface EnquiriesState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  items: Enquiry[];
  loadedAt: number;
  /** resolves to false if the server could not be reached */
  load: () => Promise<boolean>;
  update: (id: string, patch: Partial<Pick<Enquiry, 'status' | 'admin_note'>>) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
}

export const useEnquiries = create<EnquiriesState>((set, get) => ({
  status: 'idle',
  error: null,
  items: [],
  loadedAt: 0,

  load: async () => {
    // keep showing the current list while refreshing
    if (get().status !== 'ready') set({ status: 'loading', error: null });
    const { data, error } = await supabase
      .from('enquiries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(LIMIT);
    if (error) {
      const msg = friendlyError(error);
      // keep an already loaded list on a failed background refresh
      if (get().status !== 'ready') set({ status: 'error', error: msg });
      return false;
    }
    set({ status: 'ready', error: null, items: (data ?? []) as Enquiry[], loadedAt: Date.now() });
    return true;
  },

  update: async (id, patch) => {
    const { data, error } = await supabase.from('enquiries').update(patch).eq('id', id).select().single();
    if (error) throw new Error(friendlyError(error));
    set({ items: get().items.map((e) => (e.id === id ? (data as Enquiry) : e)) });
  },

  remove: async (ids) => {
    const { error } = await supabase.from('enquiries').delete().in('id', ids);
    if (error) throw new Error(friendlyError(error));
    set({ items: get().items.filter((e) => !ids.includes(e.id)) });
  },
}));

export const newCount = (items: Enquiry[]) => items.filter((e) => e.status === 'new').length;

/* --------------------------------- helpers --------------------------------- */

/** Customer phone in international digits, for tel: and WhatsApp links. */
export function internationalDigits(phone: string) {
  let d = phone.replace(/\D/g, '');
  if (phone.trim().startsWith('+')) return d;
  d = d.replace(/^0+/, '');
  // a local number without country code: assume the showroom's own country
  return d.length <= 10 ? `${siteConfig.defaultCountryCode}${d}` : d;
}

export const telUrl = (phone: string) => `tel:+${internationalDigits(phone)}`;

export function customerWhatsAppUrl(e: Enquiry) {
  const first = e.name.trim().split(/\s+/)[0] || 'there';
  const text = `Hello ${first}, thank you for your enquiry with ${siteConfig.fullName}.`;
  return `https://wa.me/${internationalDigits(e.phone)}?text=${encodeURIComponent(text)}`;
}

export function customerMailUrl(e: Enquiry) {
  const subject = `Your enquiry with ${siteConfig.fullName}`;
  return `mailto:${e.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`Hello ${e.name.trim()},\n\n`)}`;
}

export const fullDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "5 min ago", "Yesterday", "3 Dec" */
export function relativeDate(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime();
  const mins = Math.round((now - t) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24 && new Date(t).getDate() === new Date(now).getDate()) return `${hours} h ago`;
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 1) return 'Yesterday';
  const sameYear = new Date(t).getFullYear() === new Date(now).getFullYear();
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** Download the given enquiries as a spreadsheet-friendly CSV file. */
export function downloadCsv(items: Enquiry[]) {
  const cols: [string, (e: Enquiry) => string][] = [
    ['Received', (e) => new Date(e.created_at).toLocaleString()],
    ['Status', (e) => STATUS_LABEL[e.status]],
    ['Type', (e) => KIND_LABEL[e.kind]],
    ['Name', (e) => e.name],
    ['Phone', (e) => e.phone],
    ['Email', (e) => e.email],
    ['City', (e) => e.city],
    ['About', (e) => e.subject],
    ['Message', (e) => e.message],
    ['Materials', (e) => e.materials.join('; ')],
    ['Details', (e) => Object.entries(e.meta).map(([k, v]) => `${k}: ${v}`).join('; ')],
    ['Follow-up', (e) => CHANNEL_LABEL[e.channel]],
    ['Internal note', (e) => e.admin_note],
  ];
  const cell = (v: string) => {
    // stop spreadsheet apps from running customer text as a formula
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [cols.map(([h]) => cell(h)).join(','), ...items.map((e) => cols.map(([, f]) => cell(f(e) ?? '')).join(','))].join('\r\n');
  // BOM so Excel opens accented names and ₹ correctly
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `farsh-enquiries-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Enquiry fields are written by website visitors, so never trust them as links:
 * only plain http(s) addresses are returned (blocks `javascript:` and similar).
 */
export function safeWebUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
