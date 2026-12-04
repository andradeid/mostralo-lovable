import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isNativeApp, nativePlugin } from '@/lib/thermal/nativeBridge';
import { remoteLog, syncPrinterToService } from '@/lib/thermal/nativePrinter';

/** O que o serviço do celular confere com o app fechado. */
export type AppServiceMode = 'orders' | 'agenda' | 'both';

/**
 * App Mostralo (Android): liga o serviço de segundo plano e registra este celular (uma chave por loja)
 * para ele avisar com o app fechado: pedidos (e imprimir), agendamentos, ou os dois.
 * Celular de profissional é marcado no banco e recebe só a agenda dele.
 */
export function useAppBackgroundService({ storeId, storeName, mode }: { storeId: string | null | undefined; storeName: string | null | undefined; mode: AppServiceMode | null }) {
  const native = isNativeApp();
  useEffect(() => {
    if (!native || !storeId || !mode) return;
    const svc = () => nativePlugin('PedidosService');
    // O Android só deixa ligar com o app na tela: tenta agora e de novo quando ele voltar a aparecer
    const startSvc = () => Promise.resolve().then(() => svc().start({ store: storeName ?? '' }))
      .then(() => remoteLog(`Segundo plano ligado · ${storeName ?? storeId} · ${mode}`, 'app'))
      .catch(e => remoteLog(`Segundo plano: ${e instanceof Error ? e.message : String(e)}`, 'app'));
    if (!document.hidden) void startSvc();
    const onVis = () => { if (!document.hidden) void startSvc(); };
    document.addEventListener('visibilitychange', onVis);
    (async () => {
      const k = `mostralo-app-device-key:${storeId}`;
      let key: string | null = null;
      try { key = localStorage.getItem(k); } catch { /* */ }
      if (!key) {
        const { data, error } = await supabase.rpc('app_register_device' as never, { p_store_id: storeId, p_label: navigator.userAgent.slice(0, 120) } as never);
        if (error || !data) { remoteLog(`Registro do celular falhou: ${error?.message ?? 'sem chave'}`, 'app'); return; }
        key = String(data);
        try { localStorage.setItem(k, key); } catch { /* */ }
        remoteLog('Celular registrado para receber com o app fechado', 'app');
      }
      const sb = supabase as unknown as { supabaseUrl?: string; supabaseKey?: string };
      await svc().configure({ url: sb.supabaseUrl, anonKey: sb.supabaseKey, deviceKey: key, store: storeName ?? '', mode });
      if (mode !== 'agenda') syncPrinterToService();
    })().catch(e => remoteLog(`Configurar app fechado: ${e instanceof Error ? e.message : String(e)}`, 'app'));
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [native, storeId, storeName, mode]);
}
