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

export function pinKitchenTicket(current, orderId) {
  const id = String(orderId || '');
  if (!id) return Array.isArray(current) ? current : [];
  return [id, ...(current || []).filter((item) => item !== id)].slice(0, 20);
}

export function kitchenTicketOrder(rows, pinned) {
  const rank = new Map((pinned || []).map((id, index) => [String(id), index]));
  return [...(rows || [])].sort((left, right) => {
    const leftRank = rank.has(String(left.order_id)) ? rank.get(String(left.order_id)) : 1000;
    const rightRank = rank.has(String(right.order_id)) ? rank.get(String(right.order_id)) : 1000;
    return leftRank - rightRank;
  });
}
