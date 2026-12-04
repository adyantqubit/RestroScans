"""Read-only tenant-scoped waiter tracking for owners and authorized staff."""
from django.db.models import Q
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from admin_app.authentication import ROLE_OWNER, staff_identity_for_tenant
from admin_app.middlewares import bearer_token
from tenant_app.models import Order, StaffEmployee, Waiter
from tenant_app.views.workforce import logged_employee, staff_permissions, normalized_phone


class WaiterTrackingAPI(APIView):
    def get(self, request):
        identity = staff_identity_for_tenant(bearer_token(request), request.tenant.schema_name)
        if not identity:
            return Response({'error': 'Authentication required.'}, status=403)
        if identity.role != ROLE_OWNER:
            employee = logged_employee(request)
            if not employee or 'waiter_tracking' not in staff_permissions(employee, request):
                return Response({'error': 'Waiter tracking permission required.'}, status=403)
        today = timezone.localdate()
        active_employees = list(StaffEmployee.objects.filter(is_active=True).values('id', 'name', 'phone', 'role'))
        employees_by_phone = {normalized_phone(e['phone']): e for e in active_employees if normalized_phone(e['phone'])}
        waiters = list(Waiter.objects.filter(is_active=True).values('id', 'name', 'contact_number'))
        rows = {}
        for w in waiters:
            employee = employees_by_phone.get(normalized_phone(w['contact_number']))
            rows[normalized_phone(w['contact_number'])] = {'id': w['id'], 'name': employee['name'] if employee else w['name'], 'role': employee['role'] if employee else 'Waiter', 'tables': set(), 'active_orders': 0, 'completed_today': 0}
        # Count only orders explicitly attributed to a waiter. Customer QR orders without
        # waiter identity are unassigned; do not guess an employee from a table number.
        active = Order.objects.exclude(Q(order_status__in=['Cancelled', 'Completed', 'Delivered']) | Q(payment_status__in=['Paid', 'Completed']))
        for order in active.values('waiter_contact_number', 'table_number'):
            phone = normalized_phone(order['waiter_contact_number'])
            if phone in rows:
                rows[phone]['active_orders'] += 1
                if order['table_number']:
                    rows[phone]['tables'].add(str(order['table_number']))
        completed = Order.objects.filter(date__date=today).filter(Q(payment_status__in=['Paid', 'Completed']) | Q(order_status__in=['Completed', 'Delivered'])).exclude(order_status='Cancelled')
        for order in completed.values('waiter_contact_number'):
            phone = normalized_phone(order['waiter_contact_number'])
            if phone in rows:
                rows[phone]['completed_today'] += 1
        results = [{**row, 'tables': sorted(row['tables'])} for row in rows.values()]
        results.sort(key=lambda row: (-row['active_orders'], row['name'].lower()))
        return Response({'waiters': results, 'total_waiters': len(results), 'engaged_waiters': sum(bool(w['active_orders']) for w in results), 'available_waiters': sum(not w['active_orders'] for w in results), 'active_orders': sum(w['active_orders'] for w in results)})
