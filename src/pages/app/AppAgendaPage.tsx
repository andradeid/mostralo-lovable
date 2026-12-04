import { lazy, Suspense } from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useProfessionalData } from '@/hooks/useProfessionalData';
import { useNewBookingAlert } from '@/hooks/useNewBookingAlert';
import { useAppBackgroundService } from '@/hooks/useAppBackgroundService';

const ProfessionalAgenda = lazy(() => import('@/pages/professional/ProfessionalAgenda'));

/** App Mostralo para o profissional (barbeiro, manicure…): só a agenda dele, com aviso de agendamento novo e cancelado. */
export default function AppAgendaPage() {
  const { signOut } = useAuth();
  const { data: pro } = useProfessionalData();
  useNewBookingAlert({ storeId: pro?.store_id, professionalId: pro?.id, enabled: !!pro?.id });
  // Com o app fechado o serviço do celular avisa (só a agenda deste profissional)
  useAppBackgroundService({ storeId: pro?.store_id, storeName: pro?.stores?.name, mode: pro?.id ? 'agenda' : null });

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-primary px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] text-primary-foreground">
        <div className="min-w-0">
          <p className="text-xs opacity-80">Mostralo · Minha agenda{pro?.stores?.name ? ` · ${pro.stores.name}` : ''}</p>
          <p className="truncate text-base font-bold">{pro?.name ?? 'Profissional'}</p>
        </div>
        <button type="button" onClick={() => signOut('/app/pedidos')} className="flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold" aria-label="Sair">
          <LogOut className="h-4 w-4" />Sair
        </button>
      </header>
      <div className="p-2 sm:p-4">
        <Suspense fallback={<div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>}>
          <ProfessionalAgenda />
        </Suspense>
      </div>
    </div>
  );
}
