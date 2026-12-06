import logging
from decimal import Decimal, InvalidOperation
from django.db import transaction
from django.db.models import Sum, Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from admin_app.authentication import ROLE_OWNER, staff_identity_for_tenant
from admin_app.middlewares import bearer_token
from admin_app.plan_catalog import codes_for_tenant
from tenant_app.models import CashHandover, CashExpenseLink, StaffEmployee, ExpenseCategory, RestaurantExpense
from tenant_app.views.workforce import logged_employee, staff_permissions
from tenant_app.views.expenses import validated_payload, expense_data
from tenant_app.services.sse_bus import publish_tenant_event

logger = logging.getLogger(__name__)

def queue_cash_event(request, action, handover=None, employee=None, expense=None):
    """Publish a tenant-wide invalidation only after the DB commit succeeds.
    No amounts, employee names or private transaction details travel over SSE.
    """
    schema = request.tenant.schema_name
    event = {"action": action}
    if handover is not None:
        event["handover_id"] = handover.pk
    if expense is not None:
        event["expense_id"] = expense.pk
    def publish():
        try:
            publish_tenant_event(schema, "CashHandoverChanged", **event)
        except Exception:
            logger.exception("Cash handover SSE publish failed for tenant %s", schema)
    transaction.on_commit(publish)



def actor(request):
    tenant = getattr(request, 'tenant', None)
    if not tenant or tenant.schema_name == 'public':
        return None, None, Response({'error': 'Restaurant required'}, status=403)
    identity = staff_identity_for_tenant(bearer_token(request), tenant.schema_name)
    if not identity:
        return None, None, Response({'error': 'Login required'}, status=403)
    if not {'cash_handover', 'expense', 'staff'}.issubset(codes_for_tenant(tenant)):
        return None, None, Response({'error': 'Cash handover requires Cash Handover, Expenses and Staff Management features'}, status=403)
    if identity.role == ROLE_OWNER:
        return True, None, None
    employee = logged_employee(request)
    if not employee:
        return None, None, Response({'error': 'Active employee required'}, status=403)
    if 'expenses' not in staff_permissions(employee, request):
        return None, None, Response({'error': 'Expenses & Cash Handover permission required'}, status=403)
    return False, employee, None


def cash_balance(employee):
    incoming = CashHandover.objects.filter(receiver=employee, status='Accepted').aggregate(s=Sum('amount'))['s'] or Decimal('0')
    outgoing = CashHandover.objects.filter(sender=employee, status__in=['Pending', 'Accepted']).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    expenses = CashExpenseLink.objects.filter(employee=employee).aggregate(s=Sum(Coalesce('deducted_amount', 'expense__amount')))['s'] or Decimal('0')
    return incoming - outgoing - expenses


def expense_totals_by_handover(handovers):
    """Attribute linked expenses to the latest accepted cash receipt at recording time.

    Existing CashExpenseLink rows remain valid; no schema migration or duplicate
    expense record is necessary. A new receipt begins a new accounting period.
    """
    from collections import defaultdict
    receipts = defaultdict(list)
    for h in CashHandover.objects.filter(status='Accepted').order_by('decided_at', 'pk'):
        receipts[h.receiver_id].append(h)
    totals = defaultdict(lambda: Decimal('0'))
    for link in CashExpenseLink.objects.select_related('expense').all():
        candidates = receipts.get(link.employee_id, [])
        eligible = [h for h in candidates if h.decided_at and h.decided_at <= link.created_at]
        if eligible:
            totals[eligible[-1].pk] += link.deducted_amount if link.deducted_amount is not None else link.expense.amount
    return totals


def serialize(h, expense_totals=None):
    return {'id': h.id, 'from': h.sender.name if h.sender_id else 'Admin', 'from_id': h.sender_id,
            'to': h.receiver.name, 'to_id': h.receiver_id, 'amount': str(h.amount), 'status': h.status,
            'note': h.note, 'expense_amount': str((expense_totals or {}).get(h.pk, Decimal('0'))), 'created_at': h.created_at.isoformat(), 'decided_at': h.decided_at.isoformat() if h.decided_at else None}


class CashHandoverAPI(APIView):
    def get(self, request):
        owner, employee, error = actor(request)
        if error is not None: return error
        staff = StaffEmployee.objects.filter(is_active=True).order_by('name')
        staff = [s for s in staff if 'expenses' in staff_permissions(s, request) or (employee and s.pk == employee.pk)]
        handovers = CashHandover.objects.select_related('sender', 'receiver')
        if not owner: handovers = handovers.filter(Q(sender=employee) | Q(receiver=employee))
        expenses = CashExpenseLink.objects.select_related('expense', 'employee').order_by('-created_at')
        if not owner: expenses = expenses.filter(employee=employee)
        expense_totals = expense_totals_by_handover(handovers)
        return Response({
            'staff': [{'id': s.id, 'name': s.name, 'balance': str(cash_balance(s)) if owner or s.id == employee.id else None} for s in staff],
            'balance': str(cash_balance(employee)) if employee else None,
            'handovers': [serialize(h, expense_totals) for h in handovers[:100]],
            'expenses': [{'id': e.expense_id, 'staff': e.employee.name, 'name': e.expense.name,
                          'amount': str(e.deducted_amount if e.deducted_amount is not None else e.expense.amount), 'date': e.expense.expense_date.isoformat()} for e in expenses[:100]],
            'categories': [{'id': c.id, 'name': c.name} for c in ExpenseCategory.objects.filter(is_active=True)]
        })

    def post(self, request):
        owner, employee, error = actor(request)
        if error is not None: return error
        action = str(request.data.get('action', ''))
        try:
            with transaction.atomic():
                if action == 'give':
                    if not owner and not employee.can_issue_cash:
                        return Response({'error': 'Opening cash permission required'}, status=403)
                    receiver = StaffEmployee.objects.select_for_update().get(pk=request.data.get('receiver_id'), is_active=True)
                    if 'expenses' not in staff_permissions(receiver, request):
                        raise ValueError('Receiver requires Expenses & Cash Handover permission')
                    amount = Decimal(str(request.data.get('amount', '0')))
                    if not amount.is_finite() or amount <= 0 or amount > Decimal('9999999999.99'):
                        raise ValueError('Enter a valid positive amount')
                    h = CashHandover.objects.create(receiver=receiver, amount=amount, note=str(request.data.get('note', ''))[:500])
                    queue_cash_event(request, "give", handover=h)
                    return Response(serialize(h), status=201)
                if action == 'transfer':
                    if owner: return Response({'error': 'Use Give Cash for admin allocations'}, status=400)
                    sender = StaffEmployee.objects.select_for_update().get(pk=employee.pk)
                    receiver = StaffEmployee.objects.select_for_update().get(pk=request.data.get('receiver_id'), is_active=True)
                    if 'expenses' not in staff_permissions(receiver, request):
                        raise ValueError('Receiver requires Expenses & Cash Handover permission')
                    if sender.pk == receiver.pk: raise ValueError('Choose another employee')
                    if CashHandover.objects.filter(sender=sender, status='Pending').exists():
                        raise ValueError('A transfer is already awaiting acceptance')
                    amount = cash_balance(sender)
                    if amount <= 0: raise ValueError('No cash available to transfer')
                    h = CashHandover.objects.create(sender=sender, receiver=receiver, amount=amount, note=str(request.data.get('note', ''))[:500])
                    queue_cash_event(request, "transfer", handover=h)
                    return Response(serialize(h), status=201)
                if action in ('accept', 'reject'):
                    if not owner:
                        StaffEmployee.objects.select_for_update().get(pk=employee.pk)
                    h = CashHandover.objects.select_for_update().get(pk=request.data.get('handover_id'))
                    if h.status != 'Pending': raise ValueError('Handover already decided')
                    if owner or h.receiver_id != employee.id:
                        return Response({'error': 'Only receiving staff can decide'}, status=403)
                    h.status = 'Accepted' if action == 'accept' else 'Rejected'
                    h.decided_at = timezone.now()
                    h.save(update_fields=['status', 'decided_at'])
                    queue_cash_event(request, action, handover=h)
                    return Response(serialize(h))
                if action == 'expense':
                    if owner: return Response({'error': 'Admin should use existing Expenses module'}, status=400)
                    locked = StaffEmployee.objects.select_for_update().get(pk=employee.pk)
                    payload = validated_payload({**request.data, 'paid_by': locked.name, 'payment_type': 'Cash'})
                    if cash_balance(locked) < payload['amount']:
                        raise ValueError('Insufficient cash balance')
                    obj = RestaurantExpense.objects.create(**payload, created_by=f'Staff: {locked.name}')
                    CashExpenseLink.objects.create(employee=locked, expense=obj, deducted_amount=payload['amount'])
                    queue_cash_event(request, "expense", expense=obj)
                    return Response(expense_data(obj, request), status=201)
                return Response({'error': 'Invalid action'}, status=400)
        except (ValueError, TypeError, InvalidOperation, StaffEmployee.DoesNotExist, CashHandover.DoesNotExist, ExpenseCategory.DoesNotExist) as exc:
            return Response({'error': str(exc)}, status=400)
