import { createClient } from '@supabase/supabase-js';

type CorporateInquiryPayload = {
  companyName?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  fleetSize?: string;
  message?: string;
};

type VercelResponse = {
  status: (code: number) => VercelResponse;
  setHeader: (key: string, value: string) => void;
  json: (body: Record<string, unknown>) => void;
};

type VercelRequest = {
  method?: string;
  body?: CorporateInquiryPayload;
  headers?: Record<string, string | string[] | undefined>;
};

export default async function handler(request: VercelRequest, response: VercelResponse) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = request.body;
  if (!body || typeof body !== 'object') {
    return response.status(400).json({ error: 'Invalid corporate inquiry payload' });
  }

  const companyName = String(body.companyName ?? '').trim().slice(0, 120);
  const contactName = String(body.contactName ?? '').trim().slice(0, 120);
  const email = String(body.email ?? '').trim().slice(0, 180);
  const phone = String(body.phone ?? '').trim().slice(0, 30);
  const fleetSize = String(body.fleetSize ?? '').trim().slice(0, 40);
  const message = String(body.message ?? '').trim().slice(0, 2000);

  if (!companyName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return response.status(400).json({ error: 'Valid company name and email are required.' });
  }

  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  if (supabaseUrl && serviceRoleKey) {
    try {
      const admin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await admin.from('reports').insert({
        issue_type: 'corporate_inquiry',
        description: JSON.stringify({ companyName, contactName, email, phone, fleetSize, message }),
        status: 'open',
      });
    } catch {
      // Non-fatal fallback so accepted inquiry response stays reliable
    }
  }

  return response.status(201).json({
    ok: true,
    receivedAt: new Date().toISOString(),
    reference: `CORP-${Date.now().toString(36).toUpperCase()}`,
  });
}
