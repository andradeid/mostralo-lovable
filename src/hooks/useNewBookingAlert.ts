import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

/**
 * App Mostralo (Pedidos e Agenda): com a tela aberta, avisa na hora de agendamento novo e de cancelamento
 * (toque + vibração + aviso na tela). Com o app fechado quem avisa é o serviço do celular (app_device_new_bookings).
 * `professionalId`: só os da agenda dele (login de profissional).
 */
const POLL_MS = 20_000;

interface Row {
  id: string; customer_name: string | null; booking_date: string; start_time: string;
  status: string; created_at: string; cancelled_at: string | null;
}

const when = (r: Row) => {
  const [, m, d] = r.booking_date.split('-');
  return `${d}/${m} às ${r.start_time.slice(0, 5)}`;
};

function ring() {
  try { const a = new Audio('/sounds/bell-2.mp3'); a.volume = 1; void a.play(); } catch { /* sem som */ }
  try { navigator.vibrate?.([0, 400, 200, 400]); } catch { /* sem vibração */ }
}

export function useNewBookingAlert({ storeId, professionalId, enabled }: { storeId: string | null | undefined; professionalId?: string | null; enabled: boolean }) {
  const since = useRef<string>(new Date().toISOString());
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled || !storeId) return;
    since.current = new Date().toISOString();
    seen.current = new Set();
    let stop = false;

    const check = async () => {
      if (stop || document.hidden) return;
      const from = since.current;
      let q = supabase.from('bookings')
        .select('id, customer_name, booking_date, start_time, status, created_at, cancelled_at')
        .eq('store_id', storeId)
        .or(`created_at.gt.${from},cancelled_at.gt.${from}`)
        .order('created_at', { ascending: true })
        .limit(20);
      if (professionalId) q = q.eq('professional_id', professionalId);
      const { data, error } = await q;
      if (error || !data?.length) return;
      let latest = from;
      let rang = false;
      for (const r of data as Row[]) {
        const cancelled = r.status === 'cancelled' && !!r.cancelled_at && r.cancelled_at > from;
        const key = `${r.id}:${cancelled ? 'c' : 'n'}`;
        if (r.created_at > latest) latest = r.created_at;
        if (r.cancelled_at && r.cancelled_at > latest) latest = r.cancelled_at;
        if (seen.current.has(key)) continue;
        seen.current.add(key);
        if (cancelled) {
          toast(`Cancelado: ${r.customer_name ?? 'cliente'}`, { description: `${when(r)}. O horário voltou a ficar livre.`, duration: 15_000 });
        } else if (r.created_at > from) {
          toast.success(`Novo agendamento: ${r.customer_name ?? 'cliente'}`, { description: when(r), duration: 20_000 });
        } else continue;
        if (!rang) { ring(); rang = true; }
      }
      since.current = new Date(latest).toISOString();
    };

    const id = window.setInterval(() => { void check(); }, POLL_MS);
    const onVis = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { stop = true; window.clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [storeId, professionalId, enabled]);
}
