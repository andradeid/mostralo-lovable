import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const ALLOWED_STATUSES = new Set([
  'aguardando_pagamento',
  'entrada',
  'confirmado',
  'em_preparo',
  'aguarda_retirada',
  'em_transito',
  'concluido',
  'cancelado',
]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return json({ success: false, error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return json({ success: false, error: 'Missing authorization header' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: { Authorization: authHeader },
    },
  });

  const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    console.error('[order-status-update] auth error', authError);
    return json({ success: false, error: 'Unauthorized' }, 401);
  }

  const body = await req.json().catch(() => null);
  const orderId = body?.orderId;
  const status = body?.status;
  const cancellationReason = body?.cancellationReason;
  const estimatedDeliveryMinutes = body?.estimatedDeliveryMinutes;
  const assignedDriverId = body?.assignedDriverId;
  const whatsappNotified = body?.whatsappNotified;
  const whatsappNotifiedAt = body?.whatsappNotifiedAt;
  const updateOnly = body?.updateOnly === true; // For field-only updates (no status change)

  if (!orderId) {
    return json({ success: false, error: 'orderId é obrigatório' }, 400);
  }

  if (!updateOnly && !status) {
    return json({ success: false, error: 'status é obrigatório' }, 400);
  }

  if (status && !ALLOWED_STATUSES.has(status)) {
    return json({ success: false, error: 'Status inválido' }, 400);
  }

  const { data: order, error: orderError } = await adminClient
    .from('orders')
    .select('id, status, store_id')
    .eq('id', orderId)
    .maybeSingle();

  if (orderError || !order) {
    console.error('[order-status-update] order lookup error', orderError);
    return json({ success: false, error: 'Pedido não encontrado' }, 404);
  }

  const [{ data: roles, error: rolesError }, { data: store, error: storeError }] = await Promise.all([
    adminClient
      .from('user_roles')
      .select('role, store_id')
      .eq('user_id', user.id),
    adminClient
      .from('stores')
      .select('owner_id')
      .eq('id', order.store_id)
      .maybeSingle(),
  ]);

  if (rolesError || storeError) {
    console.error('[order-status-update] permission lookup error', { rolesError, storeError });
    return json({ success: false, error: 'Erro ao validar permissões' }, 500);
  }

  const normalizedRoles = roles ?? [];
  const isMasterAdmin = normalizedRoles.some((role) => role.role === 'master_admin');
  const isStoreAdmin = normalizedRoles.some(
    (role) => role.role === 'store_admin' && role.store_id === order.store_id,
  );
  const isAttendant = normalizedRoles.some(
    (role) => role.role === 'attendant' && role.store_id === order.store_id,
  );
  const isOwner = store?.owner_id === user.id;

  let hasOrderPermission = false;
  if (isAttendant) {
    try {
      const { data: canManageOrders, error: permissionError } = await adminClient.rpc(
        'attendant_has_permission',
        {
          _user_id: user.id,
          _store_id: order.store_id,
          _permission_key: 'pedidos_delivery',
        },
      );

      if (!permissionError) {
        hasOrderPermission = !!canManageOrders;
      } else {
        console.warn('[order-status-update] attendant permission check failed, denying:', permissionError.message);
      }
    } catch (e) {
      console.warn('[order-status-update] attendant permission RPC unavailable');
    }
  }

  if (!(isMasterAdmin || isOwner || isStoreAdmin || hasOrderPermission)) {
    return json({ success: false, error: 'Sem permissão para atualizar este pedido' }, 403);
  }

  const now = new Date().toISOString();
  const updateData: Record<string, unknown> = {
    updated_at: now,
  };

  // updateOnly mode: just update fields without changing status
  if (updateOnly) {
    if (typeof estimatedDeliveryMinutes === 'number' && Number.isFinite(estimatedDeliveryMinutes)) {
      updateData.estimated_delivery_minutes = estimatedDeliveryMinutes;
    }
    if (typeof assignedDriverId === 'string' || assignedDriverId === null) {
      updateData.assigned_driver_id = assignedDriverId;
    }
    if (typeof whatsappNotified === 'boolean') {
      updateData.whatsapp_notified = whatsappNotified;
      updateData.whatsapp_notified_at = whatsappNotifiedAt || now;
    }

    const { data: updatedOrder, error: updateError } = await adminClient
      .from('orders')
      .update(updateData)
      .eq('id', orderId)
      .select('id, status, updated_at, estimated_delivery_minutes, assigned_driver_id')
      .single();

    if (updateError) {
      console.error('[order-status-update] update error', updateError);
      return json({ success: false, error: updateError.message }, 500);
    }

    return json({ success: true, order: updatedOrder });
  }

  // Status change mode
  // Cancelado não volta (o estoque já foi devolvido). Concluído pode ser reaberto para uma etapa
  // anterior (não direto para cancelado), limpando a data de conclusão.
  if (order.status === 'cancelado' && status !== 'cancelado') {
    return json({ success: false, error: 'Pedido cancelado não pode ser reaberto' }, 400);
  }
  if (order.status === 'concluido' && status === 'cancelado') {
    return json({ success: false, error: 'Pedido concluído não pode ser cancelado. Reabra antes, se precisar.' }, 400);
  }
  if (order.status === 'concluido' && status !== 'concluido') {
    updateData.completed_at = null;
  }

  updateData.status = status;

  if (typeof estimatedDeliveryMinutes === 'number' && Number.isFinite(estimatedDeliveryMinutes)) {
    updateData.estimated_delivery_minutes = estimatedDeliveryMinutes;
  }

  if (typeof assignedDriverId === 'string' || assignedDriverId === null) {
    updateData.assigned_driver_id = assignedDriverId;
  }

  if (status === 'cancelado') {
    updateData.cancelled_at = now;
    updateData.cancellation_reason = cancellationReason || 'Cancelado pelo operador';
  }

  if (status === 'concluido') {
    updateData.completed_at = now;
  }

  console.log('[order-status-update] updating order', orderId, 'to status', status, 'updateData keys:', Object.keys(updateData));

  const { data: updatedOrder, error: updateError } = await adminClient
    .from('orders')
    .update(updateData)
    .eq('id', orderId)
    .select('id, status, updated_at, cancelled_at, completed_at, estimated_delivery_minutes, cancellation_reason, assigned_driver_id')
    .single();

  if (updateError) {
    console.error('[order-status-update] update error', JSON.stringify(updateError));
    return json({ success: false, error: updateError.message }, 500);
  }

  console.log('[order-status-update] success', updatedOrder?.id);
  return json({ success: true, order: updatedOrder });
});