import { floorNotice, isAcceptedOrder, isPlacedOrder, kitchenNotice } from './orderAlerts';

test('a new placed order is the floor alert', () => {
  expect(isPlacedOrder({ event_type: 'OrderCreated', order_status: 'Placed', summary: 'Order A1 placed for table 4' })).toBe(true);
  expect(isPlacedOrder({ event_type: 'OrderStatusChanged', order_status: 'Served' })).toBe(false);
  expect(floorNotice({ order_id: 'A1', summary: 'Order A1 placed for table 4' })).toBe('New order · table 4');
});

test('accepting an order is the kitchen alert', () => {
  expect(isAcceptedOrder({ event_type: 'OrderConfirmed', order_status: 'Confirm' })).toBe(true);
  expect(isAcceptedOrder({ event_type: 'OrderStatusChanged', order_status: 'Cooked', summary: 'Order A1 status Confirm -> Cooked' })).toBe(false);
  expect(kitchenNotice({ order_id: 'A1' })).toBe('Order A1 accepted. Tap Print KOT.');
});
