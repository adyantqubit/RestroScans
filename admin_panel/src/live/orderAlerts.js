// What a live order event means for the floor and the kitchen. No browser APIs.

export function isPlacedOrder(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.event_type === 'OrderCreated') return true;
  return event.order_status === 'Placed' && /placed/i.test(String(event.summary || ''));
}

export function isAcceptedOrder(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.event_type === 'OrderConfirmed') return true;
  return event.order_status === 'Confirm' && /->\s*Confirm\b/.test(String(event.summary || ''));
}

export function floorNotice(event) {
  const table = String(event?.summary || '').match(/table\s+(.+)$/i);
  if (table) return `New order · table ${table[1]}`;
  return event?.order_id ? `New order ${event.order_id}` : 'New order';
}

export function kitchenNotice(event) {
  const order = event?.order_id ? `Order ${event.order_id}` : 'Order';
  return `${order} accepted. Tap Print KOT.`;
}
