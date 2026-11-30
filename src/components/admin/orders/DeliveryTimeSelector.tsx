import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Clock, CheckCircle, CalendarIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { RescheduleOrderDialog } from '../scheduled-orders/RescheduleOrderDialog';
import { scheduledLabel, scheduleRpc } from '@/lib/scheduledOrders';
import { useStoreTimezone } from '@/hooks/useStoreTimezone';
import { useStoreLeadDays } from '@/hooks/useStoreLeadDays';
import { businessDeadline, deadlineLabel, endOfLocalDay, estimateDeadline, isLongEstimate, leadTimeText, localDateInput, minutesUntilDeadline } from '@/lib/leadTime';
import { toast } from 'sonner';

interface DeliveryTimeSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (minutes?: number, scheduledAt?: string) => void | Promise<void>;
  orderId?: string;
  storeId?: string;
  isPickup: boolean;
  isLoading?: boolean;
  scheduledFor?: string | null;
  scheduledLocalLabel?: string;
  /** Criação do pedido (para gravar o prazo em dias úteis como minutos desde a criação) */
  createdAt?: string | null;
  /** Prazo atual do pedido (minutos desde a criação), para o lápis abrir na data já combinada */
  currentMinutes?: number | null;
}

const TIME_OPTIONS = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '1 hora' },
  { value: 90, label: '1h30' },
];

export function DeliveryTimeSelector({
  open,
  onOpenChange,
  onConfirm,
  isPickup,
  isLoading = false,
  scheduledFor, orderId, storeId, scheduledLocalLabel, createdAt, currentMinutes,
}: DeliveryTimeSelectorProps) {
  const { data: timezone } = useStoreTimezone(storeId);
  const { data: leadDays } = useStoreLeadDays(storeId);
  const [saving, setSaving] = useState(false);
  // Standard mode state
  const [selectedTime, setSelectedTime] = useState<number | null>(30);
  const [customTime, setCustomTime] = useState<string>('');

  const [changing, setChanging] = useState(false);
  const [currentScheduledAt, setCurrentScheduledAt] = useState(scheduledFor);
  const isScheduledMode = !!scheduledFor;
  // Loja sob encomenda: prazo em dias úteis no lugar dos minutos
  const isLeadMode = !isScheduledMode && !!leadDays;
  // Data da encomenda: abre na data já combinada (lápis) ou no prazo padrão da loja; a loja pode escolher outra
  const tz = timezone || undefined;
  const [leadDate, setLeadDate] = useState('');
  useEffect(() => {
    if (!open || !isLeadMode) return;
    const base = createdAt && isLongEstimate(currentMinutes)
      ? estimateDeadline(createdAt, currentMinutes!)
      : businessDeadline(new Date(), leadDays!, tz);
    setLeadDate(localDateInput(base, tz));
  }, [open, isLeadMode, createdAt, currentMinutes, leadDays, tz]);
  const leadDeadline = isLeadMode ? endOfLocalDay(leadDate, tz) : null;
  const todayInput = localDateInput(new Date(), tz);
  useEffect(() => { if (open) { setCurrentScheduledAt(scheduledFor); setChanging(false); } }, [open, scheduledFor]);

  const handleCustomTimeChange = (value: string) => {
    setCustomTime(value);
    const numValue = parseInt(value, 10);
    if (!isNaN(numValue) && numValue > 0) {
      setSelectedTime(numValue);
    }
  };

  const handleSelectPreset = (minutes: number) => {
    setSelectedTime(minutes);
    setCustomTime('');
  };

  const handleConfirm = async () => {
    if (saving || isLoading) return;
    setSaving(true);
    try {
      if (isScheduledMode) {
        if (orderId && currentScheduledAt && currentScheduledAt !== scheduledFor) {
          await scheduleRpc('reschedule_scheduled_order', { p_order_id: orderId, p_new_at: currentScheduledAt, p_notify: false });
        }
        await onConfirm(undefined, currentScheduledAt || scheduledFor || undefined);
      } else if (isLeadMode) {
        if (!leadDeadline) throw new Error('Escolha a data da encomenda');
        await onConfirm(minutesUntilDeadline(createdAt || new Date(), leadDeadline));
      } else if (selectedTime && selectedTime > 0) {
        await onConfirm(selectedTime);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível confirmar a encomenda');
    } finally { setSaving(false); }
  };

  const isConfirmDisabled = saving || isLoading || (isLeadMode && (!leadDeadline || leadDate < todayInput)) || (!isScheduledMode && !isLeadMode && (!selectedTime || selectedTime <= 0));

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className={cn("p-2 rounded-full", isScheduledMode ? "bg-orange-100" : "bg-primary/10")}>
              {isScheduledMode ? (
                <CalendarIcon className="h-5 w-5 text-orange-600" />
              ) : (
                <Clock className="h-5 w-5 text-primary" />
              )}
            </div>
            <DialogTitle>
              {isScheduledMode || isLeadMode ? 'Confirmar encomenda' : 'Tempo Estimado'}
            </DialogTitle>
          </div>
          <DialogDescription>
            {isScheduledMode
              ? (currentScheduledAt && currentScheduledAt !== scheduledFor
                  ? 'Novo horário'
                  : 'Data e horário escolhidos pelo cliente')
              : isLeadMode
                ? `Prazo da loja: ${leadTimeText(leadDays!)} (sábado e domingo não contam)`
                : `Informe o tempo estimado para ${isPickup ? 'retirada' : 'entrega'} do pedido`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {isScheduledMode ? (
            <div className="space-y-3 text-center">
              <p className="font-semibold text-info">{currentScheduledAt && (currentScheduledAt === scheduledFor && scheduledLocalLabel ? scheduledLocalLabel : scheduledLabel(currentScheduledAt, timezone))}</p>
              {orderId && storeId && <Button variant="outline" onClick={() => setChanging(true)} disabled={isLoading || saving}>Mudar data/horário</Button>}
            </div>
          ) : isLeadMode ? (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 space-y-3">
              <div className="text-center space-y-1">
                <p className="text-sm text-muted-foreground">{isPickup ? 'Pronto para retirada até' : 'Entrega até'}</p>
                <p className="text-2xl font-bold text-primary capitalize">
                  {leadDeadline ? deadlineLabel(leadDeadline, tz) : '—'}
                </p>
              </div>
              <div className="space-y-1">
                <label htmlFor="lead-date" className="text-xs font-medium text-muted-foreground">Mudar a data</label>
                <Input
                  id="lead-date"
                  type="date"
                  min={todayInput}
                  value={leadDate}
                  onChange={(e) => setLeadDate(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground text-center">O cliente vê essa data no acompanhamento do pedido.</p>
            </div>
          ) : (
            <>
              {/* Opções rápidas */}
              <div className="grid grid-cols-3 gap-2">
                {TIME_OPTIONS.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    variant={selectedTime === option.value && !customTime ? 'default' : 'outline'}
                    className={cn(
                      'h-12 text-base font-medium transition-all',
                      selectedTime === option.value && !customTime && 'ring-2 ring-primary ring-offset-2'
                    )}
                    onClick={() => handleSelectPreset(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>

              {/* Tempo customizado */}
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <Input
                    type="number"
                    placeholder="Outro tempo (min)"
                    value={customTime}
                    onChange={(e) => handleCustomTimeChange(e.target.value)}
                    min={1}
                    max={999}
                    className="h-12 text-base"
                  />
                </div>
                <span className="text-sm text-muted-foreground">minutos</span>
              </div>

              {/* Preview do tempo selecionado */}
              {selectedTime && selectedTime > 0 && (
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 text-center">
                  <p className="text-sm text-muted-foreground">Tempo selecionado</p>
                  <p className="text-2xl font-bold text-primary">
                    {selectedTime >= 60
                      ? `${Math.floor(selectedTime / 60)}h${selectedTime % 60 > 0 ? ` ${selectedTime % 60}min` : ''}`
                      : `${selectedTime} minutos`}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading || saving}
            className="w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isConfirmDisabled}
            className="w-full sm:w-auto bg-gradient-to-r from-primary to-primary/80"
          >
            {isLoading || saving ? (
              <span className="flex items-center gap-2">
                <span className="animate-spin">⏳</span>
                Confirmando...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <CheckCircle className="h-4 w-4" />
                {isScheduledMode || isLeadMode ? 'Confirmar encomenda' : 'Confirmar e Aceitar'}
              </span>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {orderId && storeId && <RescheduleOrderDialog open={changing} onOpenChange={setChanging} order={{ id: orderId, store_id: storeId, delivery_type: isPickup ? 'pickup' : 'delivery' }} notify={false} selectionOnly onSuccess={setCurrentScheduledAt} />}
    </>
  );
}
